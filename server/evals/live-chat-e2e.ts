/**
 * Live Groq + Ollama + Pinecone chat certification.
 *
 * This drives the REAL Express application (`createApp`) over HTTP, with the
 * real Better Auth session flow, the real source-scope resolver, the real
 * Ollama embeddings, a real Pinecone namespace and the real Groq streaming
 * API. It is not a parallel pipeline.
 *
 * Isolation guarantees:
 * - `DATABASE_URL` is forced to a disposable database (name must contain
 *   "test"); the user/workspace/source rows are synthetic and deleted at the
 *   end (cascades remove conversations, messages and ledger rows).
 * - Pinecone writes go to the workspace id namespace in `PINECONE_INDEX`
 *   (`kairos-local-768`), never the legacy `kairos-local` index. Only that
 *   synthetic namespace is deleted afterwards.
 * - Credits are the isolated test database's ledger only.
 *
 * Failure tests replace `globalThis.fetch` ONLY for `api.groq.com`, to return
 * 429/5xx/timeout/truncated streams. Everything else (auth, retrieval, DB,
 * Pinecone) still goes through its real implementation.
 *
 * Usage (from `server/`):
 *   npm run eval:live-chat
 * Requires: Postgres on TEST_DATABASE_URL, Ollama with nomic-embed-text,
 * a Groq key and a Pinecone key in `server/.env`.
 */

import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

const DEFAULT_TEST_DATABASE_URL =
    "postgresql://postgres:postgres@localhost:5435/kairos_source_scope_test";

function resolveTestDatabaseUrl(): string {
    const url = process.env.TEST_DATABASE_URL?.trim() || DEFAULT_TEST_DATABASE_URL;
    let databaseName: string;
    try {
        databaseName = new URL(url).pathname.replace(/^\//, "");
    } catch {
        throw new Error("TEST_DATABASE_URL is not a valid URL");
    }
    if (!/test/i.test(databaseName)) {
        throw new Error(
            `Refusing to run live chat tests against "${databaseName}": the database name must contain "test".`,
        );
    }
    return url;
}

type StreamChunk = Record<string, unknown> & { type?: string };

type ChatEvidence = {
    label: string;
    requestId: string;
    sourceId: string;
    conversationId: string | null;
    httpStatus: number;
    reasoningMode: string | null;
    model: string | null;
    retrievedChunkCount: number | null;
    citationSourceIds: string[];
    streamEventCount: number;
    textDeltaCount: number;
    reasoningDeltaCount: number;
    text: string;
    errorText: string | null;
    completed: boolean;
    persistedAssistantMessages: number;
};

type ChatRun = {
    status: number;
    headers: Headers;
    chunks: StreamChunk[];
    text: string;
    errorText: string | null;
    aborted: boolean;
};

type FixtureSource = {
    id: string;
    title: string;
    type: "TEXT";
};

function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Chat models often emit Unicode hyphens (U+2011, en/em dashes) inside IDs.
 * Assertions compare on a normalized form so a real answer is not rejected
 * for a cosmetic typographic choice; the raw stream text is still recorded.
 */
function normalizeHyphens(value: string) {
    return value.replace(/[\u2010-\u2015\u2212]/g, "-");
}

/** Minimal cookie jar + origin-aware client, like a real browser. */
class HttpClient {
    private cookies = new Map<string, string>();
    constructor(readonly label: string) {}

    private capture(res: Response): Response {
        const getSetCookie = (res.headers as unknown as {
            getSetCookie?: () => string[];
        }).getSetCookie;
        const values =
            typeof getSetCookie === "function" ? getSetCookie.call(res.headers) : [];
        for (const raw of values) {
            const pair = raw.split(";")[0] ?? "";
            const idx = pair.indexOf("=");
            if (idx > 0) this.cookies.set(pair.slice(0, idx), pair.slice(idx + 1));
        }
        return res;
    }

    cookieHeader(): string {
        return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    }

    async request(
        base: string,
        path: string,
        opts: {
            method?: string;
            body?: unknown;
            origin: string;
            signal?: AbortSignal;
        },
    ): Promise<Response> {
        const headers: Record<string, string> = {
            origin: opts.origin,
            cookie: this.cookieHeader(),
        };
        if (opts.body !== undefined) headers["content-type"] = "application/json";
        const res = await fetch(`${base}${path}`, {
            method: opts.method ?? "GET",
            headers,
            body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
            redirect: "manual",
            signal: opts.signal,
        });
        return this.capture(res);
    }
}

async function readUiMessageStream(res: Response, abortAfterFirstDelta?: AbortController) {
    const chunks: StreamChunk[] = [];
    let text = "";
    let errorText: string | null = null;
    let aborted = false;

    if (!res.body) return { chunks, text, errorText };

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let sawDelta = false;

    const consumeLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) return;
        const payload = line.slice("data:".length).trim();
        if (!payload || payload === "[DONE]") return;
        let chunk: StreamChunk;
        try {
            chunk = JSON.parse(payload) as StreamChunk;
        } catch {
            errorText = errorText ?? "malformed stream frame";
            return;
        }
        chunks.push(chunk);
        if (chunk.type === "text-delta") {
            text += typeof chunk.delta === "string" ? chunk.delta : "";
            if (!sawDelta && abortAfterFirstDelta) {
                sawDelta = true;
                abortAfterFirstDelta.abort();
            }
        } else if (chunk.type === "error") {
            errorText = String(chunk.errorText ?? "stream error");
        }
    };

    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let newline = buffer.indexOf("\n");
            while (newline >= 0) {
                consumeLine(buffer.slice(0, newline));
                buffer = buffer.slice(newline + 1);
                newline = buffer.indexOf("\n");
            }
        }
        if (buffer.trim()) consumeLine(buffer);
    } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
            aborted = true;
            try {
                await reader.cancel();
            } catch {
                /* already cancelled */
            }
        } else {
            throw error;
        }
    }

    return { chunks, text, errorText, aborted };
}

function firstCitationChunk(chunks: StreamChunk[]): unknown[] {
    for (const chunk of chunks) {
        if (chunk.type === "data-rag-citations" && Array.isArray(chunk.data)) {
            return chunk.data;
        }
    }
    return [];
}

function citationSourceIds(chunks: StreamChunk[]): string[] {
    const ids = new Set<string>();
    for (const citation of firstCitationChunk(chunks)) {
        if (
            citation &&
            typeof citation === "object" &&
            typeof (citation as { sourceId?: unknown }).sourceId === "string"
        ) {
            ids.add((citation as { sourceId: string }).sourceId);
        }
    }
    return [...ids];
}

async function main() {
    const testUrl = resolveTestDatabaseUrl();
    process.env.NODE_ENV = "test";
    process.env.DEPLOYMENT_ENV = process.env.DEPLOYMENT_ENV?.trim() || "local";
    process.env.DATABASE_URL = testUrl;
    process.env.TEST_DATABASE_URL = testUrl;
    process.env.CLIENT_URL = process.env.CLIENT_URL?.trim() || "http://localhost:3000";
    process.env.BETTER_AUTH_URL =
        process.env.BETTER_AUTH_URL?.trim() || "http://localhost:8081";

    if (!process.env.GROQ_API_KEY?.trim()) throw new Error("GROQ_API_KEY is not set");
    if (!process.env.PINECONE_API_KEY?.trim()) {
        throw new Error("PINECONE_API_KEY is not set");
    }
    if ((process.env.EMBEDDING_PROVIDER ?? "ollama").trim() !== "ollama") {
        throw new Error("Live chat certification requires EMBEDDING_PROVIDER=ollama");
    }
    if ((process.env.CHAT_PROVIDER ?? "groq").trim() !== "groq") {
        throw new Error("Live chat certification requires CHAT_PROVIDER=groq");
    }

    const pool = new Pool({ connectionString: testUrl });
    const db = new PrismaClient({ adapter: new PrismaPg(pool) });

    // Import the real app and real RAG modules only after env redirection.
    const [
        { createApp },
        { embedTexts },
        { upsertSourceVectors, deleteWorkspaceVectors },
        aiConfig,
        { logger },
        creditService,
    ] = await Promise.all([
        import("../src/app.js"),
        import("../src/lib/embeddings.js"),
        import("../src/lib/pinecone.js"),
        import("../src/lib/ai-config.js"),
        import("../src/lib/logger.js"),
        import("../src/services/credit.services.js"),
    ]);

    const origin = process.env.CLIENT_URL!;
    const evidence: ChatEvidence[] = [];
    const createdUserIds: string[] = [];
    const workspacesToClean: string[] = [];

    // Capture structured scope evidence from the real service logs.
    const logEvents: Array<Record<string, unknown>> = [];
    const originalInfo = logger.info;
    logger.info = (message: string, meta?: Record<string, unknown>) => {
        logEvents.push({ message, ...(meta ?? {}) });
        originalInfo(message, meta);
    };

    let app: ReturnType<typeof createApp> | undefined;
    let server: Server | undefined;
    let base = "";

    const chat = async (
        client: HttpClient,
        workspaceId: string,
        body: Record<string, unknown>,
        options: { abortAfterFirstDelta?: boolean; timeoutMs?: number } = {},
    ): Promise<ChatRun & { abortController?: AbortController }> => {
        const abortController =
            options.abortAfterFirstDelta || options.timeoutMs
                ? new AbortController()
                : undefined;
        if (options.timeoutMs && abortController) {
            setTimeout(() => abortController.abort(), options.timeoutMs).unref?.();
        }
        const res = await client.request(
            base,
            `/api/workspaces/${workspaceId}/chat`,
            {
                method: "POST",
                origin,
                body,
                signal: abortController?.signal,
            },
        );
        const streamed = await readUiMessageStream(
            res,
            options.abortAfterFirstDelta ? abortController : undefined,
        );
        return { status: res.status, headers: res.headers, ...streamed, abortController };
    };

    const record = async (
        label: string,
        source: FixtureSource,
        run: ChatRun,
        conversationId: string | null,
    ) => {
        const scopeLog = [...logEvents]
            .reverse()
            .find((event) => event.message === "document_scope_retrieval");
        const citationIds = citationSourceIds(run.chunks);
        const assistantCount = conversationId
            ? await db.message.count({
                  where: { conversationId, role: "ASSISTANT" },
              })
            : 0;
        const entry: ChatEvidence = {
            label,
            requestId: run.headers.get("x-request-id") ?? "",
            sourceId: source.id,
            conversationId,
            httpStatus: run.status,
            reasoningMode:
                typeof scopeLog?.reasoningMode === "string"
                    ? (scopeLog.reasoningMode as string)
                    : null,
            model:
                typeof scopeLog?.model === "string" ? (scopeLog.model as string) : null,
            retrievedChunkCount:
                typeof scopeLog?.retrievedChunkCount === "number"
                    ? (scopeLog.retrievedChunkCount as number)
                    : null,
            citationSourceIds: citationIds,
            streamEventCount: run.chunks.length,
            textDeltaCount: run.chunks.filter((c) => c.type === "text-delta").length,
            reasoningDeltaCount: run.chunks.filter(
                (c) => c.type === "reasoning-delta",
            ).length,
            text: run.text,
            errorText: run.errorText,
            completed: run.chunks.some((c) => c.type === "finish") && !run.aborted,
            persistedAssistantMessages: assistantCount,
        };
        evidence.push(entry);
        return entry;
    };

    const seedSource = async (
        workspaceId: string,
        input: {
            title: string;
            type: "TEXT";
            chunks: Array<{ content: string; metadata?: Record<string, unknown> }>;
        },
    ): Promise<{ source: FixtureSource; chunkIds: string[] }> => {
        const source = await db.source.create({
            data: {
                workspaceId,
                type: input.type,
                title: input.title,
                content: input.chunks.map((chunk) => chunk.content).join("\n\n"),
                status: "READY",
            },
            select: { id: true, title: true, type: true },
        });
        const created = [];
        for (let index = 0; index < input.chunks.length; index += 1) {
            const chunk = input.chunks[index]!;
            const row = await db.sourceChunk.create({
                data: {
                    sourceId: source.id,
                    index,
                    content: chunk.content,
                    metadata: (chunk.metadata ?? {}) as never,
                },
                select: { id: true, index: true },
            });
            created.push(row);
        }
        const embeddings = await embedTexts(
            input.chunks.map((chunk) => chunk.content),
        );
        const identity = aiConfig.getEmbeddingMetadata();
        await upsertSourceVectors(
            workspaceId,
            created.map((row, index) => ({
                id: row.id,
                values: embeddings[index]!,
                metadata: {
                    workspaceId,
                    sourceId: source.id,
                    chunkId: row.id,
                    chunkIndex: index,
                    sourceTitle: source.title,
                    sourceType: source.type,
                    text: input.chunks[index]!.content,
                    ...identity,
                },
            })),
        );
        return {
            source: { id: source.id, title: source.title, type: "TEXT" },
            chunkIds: created.map((row) => row.id),
        };
    };

    const userCredits = async (userId: string) =>
        (await creditService.getCreditSnapshot(userId)).credits;

    const ledgerCount = async (userId: string, type: string) =>
        db.creditTransaction.count({ where: { userId, type: type as never } });

    const originalFetch = globalThis.fetch;
    let groqOverride: ((init?: RequestInit) => Promise<Response>) | null = null;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
            typeof input === "string"
                ? input
                : input instanceof URL
                  ? input.href
                  : input.url;
        if (groqOverride && url.startsWith("https://api.groq.com/")) {
            return groqOverride(init);
        }
        return originalFetch(input, init);
    }) as typeof fetch;

    try {
        app = createApp();
        server = await new Promise<Server>((resolve) => {
            const listening = app!.listen(0, "127.0.0.1", () => resolve(listening));
        });
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

        const password = "LiveChatCert!Passw0rd-2026";
        const email = `live-chat-${randomUUID()}@example.test`;
        const client = new HttpClient("live-chat");
        const signup = await client.request(base, "/api/auth/sign-up/email", {
            method: "POST",
            origin,
            body: { email, password, name: "Live Chat Cert" },
        });
        assert.equal(signup.status, 200, `signup failed: ${await signup.text()}`);
        const user = await db.user.findUniqueOrThrow({ where: { email } });
        createdUserIds.push(user.id);
        // This certification exercises streaming/billing correctness, not FREE
        // plan message ceilings. Failed attempts keep their user message (so the
        // user can retry), so the 10-message FREE quota would otherwise mask the
        // scenarios under test after the first ten reservations.
        await db.user.update({
            where: { id: user.id },
            data: { plan: "PRO" },
        });

        const workspaceRes = await client.request(base, "/api/workspaces", {
            method: "POST",
            origin,
            body: { title: "Live chat certification" },
        });
        const workspaceBody = await workspaceRes.text();
        assert.equal(
            workspaceRes.status,
            201,
            `workspace create failed: ${workspaceBody}`,
        );
        const workspace = JSON.parse(workspaceBody) as { id: string };
        workspacesToClean.push(workspace.id);

        // --- Fixtures: a marks card and a resume, both READY and indexed. ---
        const marks = await seedSource(workspace.id, {
            title: "Semester 4 Marks Card",
            type: "TEXT",
            chunks: [
                {
                    content:
                        "Kairos Institute of Technology. Semester 4 marks card. Student: Ananya Sharma. Roll number: 2024-CS-0178. Registration number: REG-4471.",
                    metadata: { page: 1 },
                },
                {
                    content:
                        "Subjects and grades: Data Structures A (92), Operating Systems A- (88), Database Systems A (90), Computer Networks B+ (84), Discrete Mathematics A (94). Semester GPA: 9.1.",
                    metadata: { page: 1 },
                },
                {
                    content:
                        "Attendance: 94 percent. No backlogs. Mentor remark: consistent laboratory performance and clear written communication.",
                    metadata: { page: 2 },
                },
            ],
        });
        const resume = await seedSource(workspace.id, {
            title: "Ananya Sharma Resume",
            type: "TEXT",
            chunks: [
                {
                    content:
                        "Ananya Sharma. Software engineer. Experience: built a real-time collaboration platform called SyncSpace used by 4,000 students, and an open-source log analyser with 1,200 GitHub stars.",
                    metadata: {},
                },
                {
                    content:
                        "Skills: TypeScript, Go, PostgreSQL, distributed systems. Led a team of five to ship a payments reconciliation service that reduced manual work by 60 percent.",
                    metadata: {},
                },
            ],
        });

        // Give the index a moment to make the freshly upserted vectors queryable.
        await sleep(2500);

        // Materialize the six-hour free window before snapshotting so the
        // success/failure balance delta is measured against a stable total.
        const creditsBefore = await userCredits(user.id);

        // ---------------------------------------------------- Test A: System 1
        {
            const run = await chat(client, workspace.id, {
                sourceId: marks.source.id,
                messages: [
                    {
                        id: randomUUID(),
                        role: "user",
                        parts: [{ type: "text", text: "What is the roll number?" }],
                    },
                ],
            });
            const convo = run.headers.get("x-conversation-id");
            const entry = await record("A-system-1", marks.source, run, convo);
            const answer = normalizeHyphens(run.text);
            assert.equal(run.status, 200, "Test A HTTP status");
            assert.ok(answer.length > 0, "Test A must stream an answer");
            assert.match(answer, /2024-CS-0178/, "Test A answer contains roll number");
            assert.equal(entry.reasoningMode, "SYSTEM_1", "Test A reasoning mode");
            assert.equal(entry.model, aiConfig.FAST_CHAT_MODEL, "Test A fast model");
            assert.ok(entry.textDeltaCount > 1, "Test A multi-chunk stream");
            assert.ok(entry.completed, "Test A completed stream");
            assert.deepEqual(entry.citationSourceIds, [marks.source.id], "Test A citations");
            assert.equal(entry.persistedAssistantMessages, 1, "Test A persisted once");
        }

        // ---------------------------------------------------- Test B: System 2
        {
            const run = await chat(client, workspace.id, {
                sourceId: marks.source.id,
                messages: [
                    {
                        id: randomUUID(),
                        role: "user",
                        parts: [
                            {
                                type: "text",
                                text: "What are the five most important takeaways from this document? Explain each clearly.",
                            },
                        ],
                    },
                ],
            });
            const convo = run.headers.get("x-conversation-id");
            const entry = await record("B-system-2", marks.source, run, convo);
            assert.equal(run.status, 200, "Test B HTTP status");
            assert.ok(run.text.length > 200, "Test B should be a detailed answer");
            assert.equal(entry.reasoningMode, "SYSTEM_2", "Test B reasoning mode");
            assert.equal(entry.model, aiConfig.DEEP_CHAT_MODEL, "Test B deep model");
            assert.ok(entry.completed, "Test B completed stream");
            assert.deepEqual(entry.citationSourceIds, [marks.source.id], "Test B citations");
            assert.ok(
                !/SyncSpace|GitHub stars|payments reconciliation/i.test(run.text),
                "Test B must not include resume facts",
            );
        }

        // ---------------------------------------------- Test C: unsupported ask
        {
            const run = await chat(client, workspace.id, {
                sourceId: marks.source.id,
                messages: [
                    {
                        id: randomUUID(),
                        role: "user",
                        parts: [
                            {
                                type: "text",
                                text: "What are the strongest software projects mentioned in this marks card?",
                            },
                        ],
                    },
                ],
            });
            const convo = run.headers.get("x-conversation-id");
            const entry = await record("C-unsupported", marks.source, run, convo);
            assert.equal(run.status, 200, "Test C HTTP status");
            assert.ok(entry.completed, "Test C completed stream");
            assert.ok(
                !/SyncSpace|open-source log analyser|payments reconciliation/i.test(
                    run.text,
                ),
                "Test C must not leak resume facts",
            );
            // Any explicit negation/absence phrasing is acceptable as long as
            // the resume facts did not leak (asserted above). Avoid matching
            // one exact sentence so a valid paraphrase cannot fail the run.
            assert.ok(
                /\b(?:no|not|none|never|without|cannot|can't|doesn't|don't|isn't|aren't|unable|insufficient|absent|missing)\b/i.test(
                    run.text,
                ),
                `Test C must state the information is absent: ${run.text.slice(0, 300)}`,
            );
            assert.deepEqual(entry.citationSourceIds, [marks.source.id], "Test C citations");
        }

        // --------------------------------------------------- Test D: switch source
        {
            const run = await chat(client, workspace.id, {
                sourceId: resume.source.id,
                messages: [
                    {
                        id: randomUUID(),
                        role: "user",
                        parts: [
                            {
                                type: "text",
                                text: "Which collaboration project did Ananya build, and how many users did it reach?",
                            },
                        ],
                    },
                ],
            });
            const convo = run.headers.get("x-conversation-id");
            const entry = await record("D-source-switch", resume.source, run, convo);
            const answer = normalizeHyphens(run.text);
            assert.equal(run.status, 200, "Test D HTTP status");
            assert.ok(entry.completed, "Test D completed stream");
            assert.match(answer, /SyncSpace/, "Test D answer is resume-grounded");
            assert.ok(
                !/2024-CS-0178|Semester 4|mentor remark/i.test(answer),
                "Test D must not reuse marks-card context",
            );
            assert.deepEqual(entry.citationSourceIds, [resume.source.id], "Test D citations");

            const convoRow = await db.conversation.findUniqueOrThrow({
                where: { id: convo! },
                select: { sourceId: true },
            });
            assert.equal(convoRow.sourceId, resume.source.id, "Test D binding");
        }

        // ------------------------------------------- Test E: streaming failures
        //
        // Groq is reached through the OpenAI *Responses* API, so a fake provider
        // stream must speak the same protocol the real endpoint uses
        // (`response.output_item.added` / `response.output_text.delta` /
        // `response.completed`). Emitting the AI SDK's UI chunk format instead
        // would never reach the real response parser and would not prove that
        // truncated or malformed provider frames are rejected.
        const sseEncoder = new TextEncoder();
        const sseFrame = (event: unknown) =>
            `data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`;
        const messageStart = {
            type: "response.output_item.added",
            output_index: 0,
            item: { type: "message", id: "msg_live_failure" },
        };
        const textDelta = (delta: string) => ({
            type: "response.output_text.delta",
            item_id: "msg_live_failure",
            output_index: 0,
            delta,
        });
        const completed = (outputTokens: number) => ({
            type: "response.completed",
            response: {
                incomplete_details: null,
                usage: { input_tokens: 64, output_tokens: outputTokens },
            },
        });
        const sseResponse = (frames: string[]) =>
            new Response(
                new ReadableStream<Uint8Array>({
                    start(controller) {
                        for (const frame of frames) {
                            controller.enqueue(sseEncoder.encode(frame));
                        }
                        controller.close();
                    },
                }),
                {
                    status: 200,
                    headers: { "content-type": "text/event-stream" },
                },
            );

        const failureScenarios: Array<{
            label: string;
            install: () => void;
            expectAbort?: boolean;
        }> = [
            {
                label: "E-429",
                install: () => {
                    groqOverride = async () =>
                        new Response(
                            JSON.stringify({ error: { message: "rate limit exceeded" } }),
                            {
                                status: 429,
                                headers: {
                                    "content-type": "application/json",
                                    "retry-after": "0",
                                },
                            },
                        );
                },
            },
            {
                label: "E-503",
                install: () => {
                    groqOverride = async () =>
                        new Response(
                            JSON.stringify({ error: { message: "upstream unavailable" } }),
                            {
                                status: 503,
                                headers: { "content-type": "application/json" },
                            },
                        );
                },
            },
            {
                label: "E-timeout",
                install: () => {
                    groqOverride = async () => {
                        await sleep(75);
                        const error = new Error("The operation was aborted due to timeout");
                        error.name = "TimeoutError";
                        throw error;
                    };
                },
            },
            {
                label: "E-midstream-error",
                install: () => {
                    groqOverride = async () =>
                        sseResponse([
                            sseFrame(messageStart),
                            sseFrame(textDelta("Partial answer")),
                            sseFrame({
                                type: "response.failed",
                                sequence_number: 3,
                                response: {
                                    error: {
                                        code: "server_error",
                                        message: "socket hang up",
                                    },
                                },
                            }),
                        ]);
                },
            },
            {
                label: "E-truncated",
                install: () => {
                    // A clean TCP close without a terminal event: the SDK keeps
                    // the partial text and flushes finishReason "other".
                    groqOverride = async () =>
                        sseResponse([
                            sseFrame(messageStart),
                            sseFrame(textDelta("Truncated partial answer")),
                        ]);
                },
            },
            {
                label: "E-malformed",
                install: () => {
                    // `delta` is missing, so the real Responses chunk schema
                    // rejects the frame and the provider emits an error part.
                    groqOverride = async () =>
                        sseResponse([
                            sseFrame(messageStart),
                            sseFrame({
                                type: "response.output_text.delta",
                                item_id: "msg_live_failure",
                                output_index: 0,
                            }),
                        ]);
                },
            },
            {
                label: "E-incomplete",
                install: () => {
                    // A terminal `response.incomplete` frame is a provider-level
                    // truncation even though the HTTP stream ended cleanly.
                    groqOverride = async () =>
                        sseResponse([
                            sseFrame(messageStart),
                            sseFrame(textDelta("Incomplete partial answer")),
                            sseFrame({
                                type: "response.incomplete",
                                response: {
                                    incomplete_details: { reason: "max_output_tokens" },
                                    usage: { input_tokens: 64, output_tokens: 8 },
                                },
                            }),
                        ]);
                },
            },
            {
                label: "E-client-disconnect",
                install: () => {
                    groqOverride = async (init) => {
                        let timer: ReturnType<typeof setTimeout> | undefined;
                        const body = new ReadableStream<Uint8Array>({
                            start(controller) {
                                controller.enqueue(sseEncoder.encode(sseFrame(messageStart)));
                                controller.enqueue(
                                    sseEncoder.encode(
                                        sseFrame(
                                            textDelta(
                                                "Streaming answer that will be aborted",
                                            ),
                                        ),
                                    ),
                                );
                                // Real provider fetches tear down their socket when
                                // the request abort signal fires. Mirror that so the
                                // server-side cancellation is observable quickly.
                                const onAbort = () => {
                                    if (timer) clearTimeout(timer);
                                    try {
                                        controller.error(
                                            new DOMException("aborted", "AbortError"),
                                        );
                                    } catch {
                                        /* already closed */
                                    }
                                };
                                init?.signal?.addEventListener("abort", onAbort, {
                                    once: true,
                                });
                                // Keep the stream open; the client aborts mid-flight.
                                timer = setTimeout(() => {
                                    init?.signal?.removeEventListener(
                                        "abort",
                                        onAbort,
                                    );
                                    try {
                                        controller.enqueue(
                                            sseEncoder.encode(sseFrame(completed(5))),
                                        );
                                        controller.close();
                                    } catch {
                                        /* stream already cancelled */
                                    }
                                }, 5_000);
                            },
                            cancel() {
                                if (timer) clearTimeout(timer);
                            },
                        });
                        return new Response(body, {
                            status: 200,
                            headers: { "content-type": "text/event-stream" },
                        });
                    };
                },
                expectAbort: true,
            },
        ];

        for (const scenario of failureScenarios) {
            groqOverride = null;
            scenario.install();
            const creditsBeforeFailure = await userCredits(user.id);
            const chatsBefore = await ledgerCount(user.id, "CHAT_MESSAGE");
            const requestKey = `live-failure-${scenario.label}-${randomUUID()}`;
            const run = await chat(
                client,
                workspace.id,
                {
                    sourceId: marks.source.id,
                    requestKey,
                    messages: [
                        {
                            id: randomUUID(),
                            role: "user",
                            parts: [
                                {
                                    type: "text",
                                    text: "What is the roll number?",
                                },
                            ],
                        },
                    ],
                },
                {
                    abortAfterFirstDelta: scenario.expectAbort === true,
                    timeoutMs: scenario.expectAbort ? 10_000 : undefined,
                },
            );
            // Keep the failure installed for the retry: retrying the same
            // requestKey must reuse the reservation and refund, not fall
            // through to a real (free) Groq answer.
            const convo = run.headers.get("x-conversation-id");
            const entry = await record(`failure-${scenario.label}`, marks.source, run, convo);

            assert.equal(run.status, 200, `${scenario.label} keeps a 200 stream`);
            assert.ok(
                !entry.completed || run.aborted || run.errorText !== null,
                `${scenario.label} must not report a normal completion`,
            );

            // Give the async refund path a moment to settle before reading the ledger.
            await sleep(300);
            const creditsAfter = await userCredits(user.id);
            const chatsAfter = await ledgerCount(user.id, "CHAT_MESSAGE");
            assert.equal(
                chatsAfter - chatsBefore,
                1,
                `${scenario.label} charges exactly once`,
            );
            assert.equal(
                creditsAfter,
                creditsBeforeFailure,
                `${scenario.label} refunds the single charge`,
            );

            const userMessages = convo
                ? await db.message.count({
                      where: { conversationId: convo, role: "USER" },
                  })
                : 0;
            assert.equal(
                entry.persistedAssistantMessages,
                0,
                `${scenario.label} must not persist a complete assistant message`,
            );
            assert.ok(
                userMessages <= 1,
                `${scenario.label} must not duplicate the user message`,
            );

            // Retrying the same requestKey while the provider is still failing
            // must not leave an extra active charge or duplicate the reserved
            // user message. The refunded first attempt earns a fresh attempt
            // key, so the retry is charged and then refunded again: net-neutral.
            const retry = await chat(
                client,
                workspace.id,
                {
                    sourceId: marks.source.id,
                    requestKey,
                    messages: [
                        {
                            id: randomUUID(),
                            role: "user",
                            parts: [{ type: "text", text: "What is the roll number?" }],
                        },
                    ],
                },
                {
                    abortAfterFirstDelta: scenario.expectAbort === true,
                    timeoutMs: scenario.expectAbort ? 10_000 : undefined,
                },
            );
            await sleep(300);
            const creditsAfterRetry = await userCredits(user.id);
            const chatsAfterRetry = await ledgerCount(user.id, "CHAT_MESSAGE");
            assert.equal(
                creditsAfterRetry,
                creditsBeforeFailure,
                `${scenario.label} retry must end net-neutral`,
            );
            assert.ok(
                chatsAfterRetry >= chatsAfter,
                `${scenario.label} retry cannot lose the original charge row`,
            );
            assert.ok(
                chatsAfterRetry - chatsBefore <= 2,
                `${scenario.label} retry must add at most one new attempt`,
            );
            assert.equal(
                retry.status,
                200,
                `${scenario.label} retry still returns a stream response`,
            );
            assert.ok(
                (await db.message.count({
                    where: { requestKey },
                })) <= 1,
                `${scenario.label} retry must not duplicate the user message`,
            );
        }

        const creditsAfter = await userCredits(user.id);
        assert.equal(
            creditsAfter,
            creditsBefore - 4,
            "Exactly four successful chats are charged in the isolated ledger",
        );

        // ------------------------------------------------------------- Report
        console.log("\n=== LIVE CHAT CERTIFICATION EVIDENCE ===");
        console.log(
            JSON.stringify(
                {
                    database: new URL(testUrl).pathname.replace(/^\//, ""),
                    pineconeIndex: process.env.PINECONE_INDEX,
                    fastModel: aiConfig.FAST_CHAT_MODEL,
                    deepModel: aiConfig.DEEP_CHAT_MODEL,
                    embedding: aiConfig.getEmbeddingMetadata(),
                    evidence,
                },
                null,
                2,
            ),
        );
        console.log("=== LIVE CHAT CERTIFICATION PASSED ===\n");
    } finally {
        globalThis.fetch = originalFetch;
        logger.info = originalInfo;
        if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
        for (const workspaceId of workspacesToClean) {
            try {
                await deleteWorkspaceVectors(workspaceId);
            } catch (error) {
                console.error(
                    `[cleanup] failed to delete Pinecone namespace ${workspaceId}:`,
                    error instanceof Error ? error.message : error,
                );
            }
        }
        if (createdUserIds.length) {
            await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
        }
        await db.$disconnect();
        await pool.end();
    }
}

main().catch((error) => {
    console.error("LIVE CHAT CERTIFICATION FAILED");
    console.error(error);
    process.exitCode = 1;
});
