import "dotenv/config";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Pinecone } from "@pinecone-database/pinecone";
import {
    GROQ_CHAT_MODEL,
    getEmbeddingMetadata,
} from "../src/lib/ai-config.js";
import { embedTextsWithUsage } from "../src/lib/embeddings.js";
import prisma from "../src/lib/db.js";
import {
    getPineconeIndexName,
    queryWorkspaceVectors,
    setPineconeClientForTests,
    upsertSourceVectors,
} from "../src/lib/pinecone.js";
import {
    buildDryRunReport,
    classifySources,
    runReindex,
    validateDestinationIndex,
    type NamespaceStats,
    type ReindexDeps,
    type ReindexProgress,
} from "../src/lib/reindex.js";

const TARGET_INDEX = "kairos-local-768";
const LEGACY_INDEX = "kairos-local";
const BASELINE = {
    source: 3,
    sourceChunk: 1091,
    durableJob: 16,
    creditTransaction: 52,
    legacyDimension: 512,
    legacyMetric: "cosine",
    legacyNamespaces: 3,
    legacyVectors: 0,
};

type Mode = "dry-run" | "execute" | "verify";

type CliArgs = {
    mode: Mode;
    progressFile: string;
    reportFile: string;
};

function parseArgs(argv: string[]): CliArgs {
    const known = new Set(["--dry-run", "--execute", "--verify", "--progress", "--report", "--help"]);
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i]!;
        if (arg.startsWith("--") && !known.has(arg)) {
            throw new Error(`Unknown argument: ${arg}`);
        }
        if ((arg === "--progress" || arg === "--report") && !argv[i + 1]) {
            throw new Error(`${arg} requires a file path`);
        }
    }
    if (argv.includes("--help")) {
        console.log(
            "Usage: reindex-pinecone [--dry-run|--execute|--verify] [--progress <file>] [--report <file>]",
        );
        process.exit(0);
    }
    if (argv.includes("--execute") && argv.includes("--verify")) {
        throw new Error("Choose either --execute or --verify, not both");
    }
    if (argv.includes("--execute") && argv.includes("--dry-run")) {
        throw new Error("Choose either --execute or --dry-run, not both");
    }
    const mode: Mode = argv.includes("--execute")
        ? "execute"
        : argv.includes("--verify")
          ? "verify"
          : "dry-run";
    const valueOf = (flag: string) => {
        const index = argv.indexOf(flag);
        return index >= 0 ? argv[index + 1] : undefined;
    };
    return {
        mode,
        progressFile: path.resolve(
            valueOf("--progress") ?? path.resolve(process.cwd(), ".pinecone-reindex-progress.json"),
        ),
        reportFile: path.resolve(
            valueOf("--report") ??
                path.join(os.tmpdir(), `kairos-pinecone-${mode}-report.json`),
        ),
    };
}

function emptyProgress(): ReindexProgress {
    return { completedChunkKeys: {}, sources: {} };
}

function loadProgress(file: string): ReindexProgress {
    if (!fs.existsSync(file)) return emptyProgress();
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<ReindexProgress>;
    return {
        completedChunkKeys: parsed.completedChunkKeys ?? {},
        sources: parsed.sources ?? {},
    };
}

function saveProgress(file: string, progress: ReindexProgress): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(progress, null, 2)}\n`);
}

function writeReport(file: string, report: unknown): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
}

function assertTargetIndex(): void {
    const configured = getPineconeIndexName();
    if (configured !== TARGET_INDEX) {
        throw new Error(
            `Refusing migration: PINECONE_INDEX is "${configured}", expected "${TARGET_INDEX}". Restore the target index selection before continuing.`,
        );
    }
}

function payloadSourceId(payload: unknown, key: string): string | undefined {
    if (payload && typeof payload === "object") {
        const sourceId = (payload as Record<string, unknown>).sourceId;
        if (typeof sourceId === "string" && sourceId) return sourceId;
    }
    const match = key.match(/^source\.process:(.+)$/);
    return match?.[1];
}

function metadataRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

function createClient(): Pinecone {
    const apiKey = process.env.PINECONE_API_KEY;
    if (!apiKey) throw new Error("PINECONE_API_KEY is not configured");
    const client = new Pinecone({ apiKey });
    setPineconeClientForTests(client);
    return client;
}

async function buildDeps(
    client: Pinecone,
    onProgress?: ReindexDeps["onProgress"],
): Promise<ReindexDeps> {
    return {
        listSources: async () => {
            const rows = await prisma.source.findMany({
                orderBy: { id: "asc" },
                select: {
                    id: true,
                    workspaceId: true,
                    type: true,
                    status: true,
                    title: true,
                    metadata: true,
                },
            });
            return rows.map((row) => ({
                id: row.id,
                workspaceId: row.workspaceId,
                type: String(row.type),
                status: String(row.status),
                title: row.title,
                metadata: row.metadata,
            }));
        },
        listChunks: async (sourceIds) => {
            const rows = await prisma.sourceChunk.findMany({
                where: { sourceId: { in: sourceIds } },
                orderBy: [{ sourceId: "asc" }, { index: "asc" }],
                select: {
                    id: true,
                    sourceId: true,
                    index: true,
                    content: true,
                    metadata: true,
                },
            });
            return rows.map((row) => ({
                id: row.id,
                sourceId: row.sourceId,
                index: row.index,
                content: row.content,
                metadata: row.metadata,
            }));
        },
        listTerminalJobSourceIds: async () => {
            const rows = await prisma.durableJob.findMany({
                where: { type: "source.process", status: "DEAD" },
                select: { key: true, payload: true },
            });
            const ids = new Set<string>();
            for (const row of rows) {
                const sourceId = payloadSourceId(row.payload, row.key);
                if (sourceId) ids.add(sourceId);
            }
            return ids;
        },
        describeIndex: async (name) => {
            const description = await client.describeIndex(name);
            return {
                dimension: description.dimension,
                metric: String(description.metric),
                ready: Boolean(description.status?.ready),
            };
        },
        describeStats: async (name) => {
            const stats = await client.index(name).describeIndexStats();
            return {
                namespaces: (stats.namespaces ?? {}) as NamespaceStats,
                totalVectorCount: stats.totalVectorCount ?? 0,
            };
        },
        embedTexts: async (texts) => (await embedTextsWithUsage(texts)).embeddings,
        upsert: async (namespace, records) => upsertSourceVectors(namespace, records),
        sleep: async (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        log: (message) => console.log(message),
        onProgress,
    };
}

async function runDryRun(client: Pinecone, args: CliArgs): Promise<void> {
    const deps = await buildDeps(client);
    const progress = loadProgress(args.progressFile);
    const report = await buildDryRunReport(deps, progress);
    writeReport(args.reportFile, report);

    if (report.duplicateChunkIds > 0) {
        throw new Error(
            `Dry run found ${report.duplicateChunkIds} duplicate eligible chunk IDs; refusing to migrate.`,
        );
    }
    console.log(
        `dryRun index=${report.indexName} sources=${report.totalSources} eligible=${report.eligibleSources} chunks=${report.expectedChunks} batches=${report.batches}`,
    );
    console.log(
        `destination namespaces=${report.destinationNamespaces} vectors=${report.destinationVectors} resumedChunks=${report.existingChunkIds}`,
    );
    for (const excluded of report.excludedSources) {
        console.log(
            `excluded source=${excluded.sourceId.slice(0, 8)} type=${excluded.type} status=${excluded.status} reason=${excluded.reason}`,
        );
    }
    console.log(`report=${args.reportFile}`);
}

async function runExecute(client: Pinecone, args: CliArgs): Promise<void> {
    const deps = await buildDeps(client, (current) =>
        saveProgress(args.progressFile, current),
    );
    const progress = loadProgress(args.progressFile);
    const dryRun = await buildDryRunReport(deps, progress);
    if (dryRun.duplicateChunkIds > 0) {
        throw new Error("Duplicate eligible chunk IDs found; refusing to migrate");
    }
    if (dryRun.destinationVectors > 0 && dryRun.existingChunkIds === 0) {
        throw new Error(
            "Destination already contains vectors but no resume progress exists. Refusing blind reindex; restore the progress file or verify first.",
        );
    }
    saveProgress(args.progressFile, progress);
    console.log(
        `execute index=${dryRun.indexName} sources=${dryRun.eligibleSources} chunks=${dryRun.expectedChunks} pendingBatches=${dryRun.batches}`,
    );
    const report = await runReindex(deps, progress);
    writeReport(args.reportFile, {
        dryRun,
        migration: report,
        progressFile: args.progressFile,
    });
    console.log(
        `migration sourcesCompleted=${report.sourcesCompleted}/${report.sourcesEligible} failed=${report.sourcesFailed} vectorsUpserted=${report.vectorsUpserted}`,
    );
    if (report.sourcesFailed > 0) {
        throw new Error("Migration incomplete: one or more eligible sources failed");
    }
}

type FetchRecord = {
    id: string;
    values?: number[];
    metadata?: Record<string, unknown>;
};

function optionalMetadataMatches(
    chunkMetadata: Record<string, unknown>,
    vectorMetadata: Record<string, unknown>,
): boolean {
    const stringKeys = ["contentType", "videoId", "timestamp", "url"] as const;
    const numberKeys = ["page", "startSeconds", "endSeconds"] as const;
    for (const key of stringKeys) {
        const expected = chunkMetadata[key];
        if (typeof expected === "string" && vectorMetadata[key] !== expected) return false;
    }
    for (const key of numberKeys) {
        const expected = chunkMetadata[key];
        if (typeof expected === "number" && vectorMetadata[key] !== expected) return false;
    }
    return true;
}

/** Serverless stats can lag immediate upserts; list IDs for authoritative counts. */
async function listNamespaceIds(client: Pinecone, namespace: string): Promise<string[]> {
    const ids: string[] = [];
    let paginationToken: string | undefined;
    do {
        const response = await client.index(TARGET_INDEX).listPaginated({
            namespace,
            limit: 100,
            ...(paginationToken ? { paginationToken } : {}),
        });
        for (const item of response.vectors ?? []) {
            if (item.id) ids.push(item.id);
        }
        paginationToken = response.pagination?.next;
    } while (paginationToken);
    return ids;
}

async function groundedChatCheck(
    contextText: string,
    sourceTitle: string,
): Promise<Record<string, unknown>> {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey || apiKey.startsWith("your_")) {
        return { performed: false, reason: "GROQ_API_KEY not configured" };
    }
    try {
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                model: GROQ_CHAT_MODEL,
                temperature: 0,
                max_completion_tokens: 1024,
                messages: [
                    {
                        role: "system",
                        content:
                            "Answer only from the provided context. Reply in exactly this format: Source: <exact source title> — <one-sentence answer>. Do not invent facts.",
                    },
                    {
                        role: "user",
                        content: `Title: ${sourceTitle}\nContext:\n${contextText}\n\nQuestion: What is this source about?`,
                    },
                ],
            }),
        });
        if (!response.ok) {
            return { performed: true, ok: false, status: response.status };
        }
        const body = (await response.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
        };
        const answer = body.choices?.[0]?.message?.content?.trim() ?? "";
        return {
            performed: true,
            ok: answer.length > 0,
            citesExpectedSource: answer.includes(sourceTitle),
            answerChars: answer.length,
        };
    } catch (error) {
        return { performed: true, ok: false, error: error instanceof Error ? error.name : "UnknownError" };
    }
}

async function runVerification(client: Pinecone, args: CliArgs): Promise<void> {
    assertTargetIndex();
    const deps = await buildDeps(client);
    await validateDestinationIndex(deps);
    const identity = getEmbeddingMetadata();
    const sources = await deps.listSources();
    const chunks = await deps.listChunks(sources.map((source) => source.id));
    const terminal = await deps.listTerminalJobSourceIds();
    const eligible = classifySources(sources, chunks, terminal).filter(
        (outcome): outcome is Extract<ReturnType<typeof classifySources>[number], { kind: "eligible" }> =>
            outcome.kind === "eligible",
    );
    const failures: string[] = [];

    const expectedByNamespace = new Map<string, number>();
    const expectedIdsByNamespace = new Map<string, string[]>();
    const expectedById = new Map<string, { source: (typeof eligible)[number]["source"]; chunk: (typeof eligible)[number]["chunks"][number] }>();
    for (const outcome of eligible) {
        expectedByNamespace.set(
            outcome.source.workspaceId,
            (expectedByNamespace.get(outcome.source.workspaceId) ?? 0) + outcome.chunks.length,
        );
        const ids = expectedIdsByNamespace.get(outcome.source.workspaceId) ?? [];
        for (const chunk of outcome.chunks) {
            ids.push(chunk.id);
            expectedById.set(chunk.id, { source: outcome.source, chunk });
        }
        expectedIdsByNamespace.set(outcome.source.workspaceId, ids);
    }

    const stats = await deps.describeStats(TARGET_INDEX);
    const listedIdsByNamespace = new Map<string, string[]>();
    const namespaceNames = new Set([
        ...expectedByNamespace.keys(),
        ...Object.keys(stats.namespaces),
    ]);
    for (const namespace of namespaceNames) {
        listedIdsByNamespace.set(namespace, await listNamespaceIds(client, namespace));
    }
    const actualNamespaces = [...listedIdsByNamespace.entries()]
        .filter(([, ids]) => ids.length > 0)
        .map(([name, ids]) => ({ name, vectorCount: ids.length }));
    const namespaceChecks = [...expectedByNamespace.entries()].map(([name, expected]) => {
        const ids = listedIdsByNamespace.get(name) ?? [];
        return {
            namespaceHash: name.slice(0, 8),
            expected,
            actual: ids.length,
            unexpectedIds: ids.filter((id) => !expectedIdsByNamespace.get(name)?.includes(id)).length,
        };
    });
    for (const check of namespaceChecks) {
        if (check.expected !== check.actual) {
            failures.push(`namespace ${check.namespaceHash} expected ${check.expected} vectors, found ${check.actual}`);
        }
        if (check.unexpectedIds > 0) {
            failures.push(`namespace ${check.namespaceHash} contains ${check.unexpectedIds} unexpected vector IDs`);
        }
    }
    for (const actual of actualNamespaces) {
        if (!expectedByNamespace.has(actual.name)) {
            failures.push(`unexpected namespace ${actual.name.slice(0, 8)} with ${actual.vectorCount} vectors`);
        }
    }
    const listedTotalVectors = actualNamespaces.reduce((total, item) => total + item.vectorCount, 0);

    let fetchedVectors = 0;
    let dimensionMismatches = 0;
    let identityMismatches = 0;
    let metadataMismatches = 0;
    let missingVectors = 0;
    for (const [namespace, ids] of expectedIdsByNamespace) {
        const indexNamespace = client.index(TARGET_INDEX).namespace(namespace);
        for (let i = 0; i < ids.length; i += 100) {
            const batchIds = ids.slice(i, i + 100);
            const response = (await indexNamespace.fetch({ ids: batchIds })) as unknown as {
                records: Record<string, FetchRecord>;
            };
            for (const id of batchIds) {
                const record = response.records[id];
                const expected = expectedById.get(id);
                if (!record || !expected) {
                    missingVectors += 1;
                    continue;
                }
                fetchedVectors += 1;
                if ((record.values?.length ?? 0) !== 768) dimensionMismatches += 1;
                const meta = record.metadata ?? {};
                if (
                    meta.embeddingProvider !== identity.embeddingProvider ||
                    meta.embeddingModel !== identity.embeddingModel ||
                    meta.embeddingDimensions !== identity.embeddingDimensions
                ) {
                    identityMismatches += 1;
                }
                const chunkMeta = metadataRecord(expected.chunk.metadata);
                if (
                    meta.workspaceId !== expected.source.workspaceId ||
                    meta.sourceId !== expected.source.id ||
                    meta.chunkId !== expected.chunk.id ||
                    meta.chunkIndex !== expected.chunk.index ||
                    meta.sourceTitle !== expected.source.title ||
                    meta.sourceType !== expected.source.type ||
                    meta.text !== expected.chunk.content.slice(0, 35000) ||
                    !optionalMetadataMatches(chunkMeta, meta)
                ) {
                    metadataMismatches += 1;
                }
            }
        }
    }
    if (fetchedVectors !== expectedById.size) {
        failures.push(`fetched ${fetchedVectors} vectors, expected ${expectedById.size}`);
    }
    if (dimensionMismatches > 0) failures.push(`${dimensionMismatches} vectors have wrong dimensions`);
    if (identityMismatches > 0) failures.push(`${identityMismatches} vectors have wrong embedding identity`);
    if (metadataMismatches > 0) failures.push(`${metadataMismatches} vectors have mismatched source metadata`);
    if (missingVectors > 0) failures.push(`${missingVectors} expected vectors were missing`);

    const retrievalChecks: Array<Record<string, unknown>> = [];
    for (const outcome of eligible) {
        const sample = outcome.chunks[0];
        if (!sample) continue;
        const { embeddings } = await embedTextsWithUsage([sample.content], "RETRIEVAL_QUERY");
        const vector = embeddings[0];
        if (!vector) {
            failures.push("retrieval query embedding was empty");
            continue;
        }
        const matches = await queryWorkspaceVectors(outcome.source.workspaceId, vector, 5);
        const correctSource = matches.some(
            (match) => match.metadata?.sourceId === outcome.source.id,
        );
        const isolated = matches.every(
            (match) => match.metadata?.workspaceId === outcome.source.workspaceId,
        );
        retrievalChecks.push({
            sourceId: outcome.source.id,
            namespaceHash: outcome.source.workspaceId.slice(0, 8),
            matches: matches.length,
            retrievedCorrectSource: correctSource,
            workspaceIsolated: isolated,
        });
        if (!correctSource || !isolated) {
            failures.push(`retrieval check failed for source ${outcome.source.id.slice(0, 8)}`);
        }
    }

    let groundedChat: Record<string, unknown> = { performed: false, reason: "no eligible sample" };
    const firstEligible = eligible[0];
    if (firstEligible?.chunks[0]) {
        groundedChat = await groundedChatCheck(
            firstEligible.chunks[0].content.slice(0, 4000),
            firstEligible.source.title,
        );
        if (
            groundedChat.performed &&
            (groundedChat.ok !== true || groundedChat.citesExpectedSource !== true)
        ) {
            failures.push("grounded Groq chat response or source citation check failed");
        }
    }

    const legacyDescription = await client.describeIndex(LEGACY_INDEX);
    const legacyStats = await client.index(LEGACY_INDEX).describeIndexStats();
    const legacyNamespaceCounts = Object.values(legacyStats.namespaces ?? {}).map(
        (value) => value.vectorCount ?? 0,
    );
    const legacyUnchanged =
        legacyDescription.dimension === BASELINE.legacyDimension &&
        String(legacyDescription.metric) === BASELINE.legacyMetric &&
        Boolean(legacyDescription.status?.ready) &&
        legacyNamespaceCounts.length === BASELINE.legacyNamespaces &&
        legacyNamespaceCounts.every((count) => count === 0) &&
        (legacyStats.totalVectorCount ?? 0) === BASELINE.legacyVectors;
    if (!legacyUnchanged) failures.push("legacy index baseline changed");

    const [sourceCount, chunkCount, jobCount, transactionCount] = await Promise.all([
        prisma.source.count(),
        prisma.sourceChunk.count(),
        prisma.durableJob.count(),
        prisma.creditTransaction.count(),
    ]);
    const dbCounts = {
        source: sourceCount,
        sourceChunk: chunkCount,
        durableJob: jobCount,
        creditTransaction: transactionCount,
    };
    if (
        sourceCount !== BASELINE.source ||
        chunkCount !== BASELINE.sourceChunk ||
        jobCount !== BASELINE.durableJob ||
        transactionCount !== BASELINE.creditTransaction
    ) {
        failures.push("database/ledger baseline counts changed");
    }
    const sourceStatusCounts = sources.reduce<Record<string, number>>((acc, source) => {
        acc[source.status] = (acc[source.status] ?? 0) + 1;
        return acc;
    }, {});

    const report = {
        indexName: TARGET_INDEX,
        eligibleSources: eligible.length,
        expectedVectors: expectedById.size,
        statsTotalVectors: stats.totalVectorCount ?? 0,
        listedTotalVectors,
        namespaceChecks,
        actualNamespaces,
        fetchedVectors,
        dimensionMismatches,
        identityMismatches,
        metadataMismatches,
        missingVectors,
        retrievalChecks,
        groundedChat,
        legacy: {
            name: LEGACY_INDEX,
            dimension: legacyDescription.dimension,
            metric: String(legacyDescription.metric),
            ready: Boolean(legacyDescription.status?.ready),
            namespaces: legacyNamespaceCounts.length,
            totalVectorCount: legacyStats.totalVectorCount ?? 0,
            unchanged: legacyUnchanged,
        },
        dbCounts,
        sourceStatusCounts,
        failures,
        passed: failures.length === 0,
    };
    writeReport(args.reportFile, report);
    console.log(
        `verify index=${report.indexName} expected=${report.expectedVectors} fetched=${report.fetchedVectors} legacyUntouched=${report.legacy.unchanged} passed=${report.passed}`,
    );
    for (const failure of failures) console.log(`verifyFailure=${failure}`);
    console.log(`report=${args.reportFile}`);
    if (failures.length > 0) process.exitCode = 1;
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    assertTargetIndex();
    const client = createClient();
    if (args.mode === "dry-run") await runDryRun(client, args);
    if (args.mode === "execute") await runExecute(client, args);
    if (args.mode === "verify") await runVerification(client, args);
}

main()
    .catch((error: unknown) => {
        console.error(
            `reindex-pinecone failed: ${error instanceof Error ? error.message : "unknown error"}`,
        );
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
