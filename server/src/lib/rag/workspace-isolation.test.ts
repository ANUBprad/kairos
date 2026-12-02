import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

const WORKSPACE_A = "workspace-a";
const SOURCE_A = "source-a";
const SOURCE_B = "source-b";

const originalOpenAiKey = process.env.OPENAI_API_KEY;
const originalGeminiKey = process.env.GEMINI_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.GEMINI_API_KEY;

type SourceRow = {
    id: string;
    workspaceId: string;
    title: string;
    type: string;
    content: string | null;
    status: "READY" | "FAILED";
};

type ChunkRow = {
    id: string;
    workspaceId: string;
    sourceId: string;
    index: number;
    content: string;
    metadata: Record<string, unknown>;
    source: { id: string; title: string; type: string; status: SourceRow["status"] };
};

const sourceRows: SourceRow[] = [
    { id: SOURCE_A, workspaceId: WORKSPACE_A, title: "A", type: "TEXT", content: "alpha", status: "READY" },
    { id: SOURCE_B, workspaceId: WORKSPACE_A, title: "B", type: "TEXT", content: "beta", status: "READY" },
];

const chunkRows: ChunkRow[] = [
    { id: "ca", workspaceId: WORKSPACE_A, sourceId: SOURCE_A, index: 0, content: "alpha", metadata: {}, source: { id: SOURCE_A, title: "A", type: "TEXT", status: "READY" } },
    { id: "cb", workspaceId: WORKSPACE_A, sourceId: SOURCE_B, index: 0, content: "beta", metadata: {}, source: { id: SOURCE_B, title: "B", type: "TEXT", status: "READY" } },
];

const chunkCalls: any[] = [];

Object.assign(globalThis, {
    prisma: {
        queryEmbeddingCache: { findUnique: async () => null, upsert: async () => ({}), delete: async () => ({}) },
        sourceChunk: {
            findMany: async (args: any) => {
                chunkCalls.push(args);
                const sw = args.where?.source ?? {};
                return chunkRows.filter((c) => {
                    if (args.where?.sourceId && c.sourceId !== args.where.sourceId) return false;
                    if (sw.workspaceId && c.workspaceId !== sw.workspaceId) return false;
                    if (sw.status && c.source.status !== sw.status) return false;
                    return true;
                });
            },
        },
        source: {
            findFirst: async (args: any) =>
                sourceRows.find((s) => s.id === args.where?.id && s.workspaceId === args.where?.workspaceId) ?? null,
            findMany: async (args: any) => {
                const where = args.where ?? {};
                return sourceRows.filter((s) => {
                    if (where.workspaceId && s.workspaceId !== where.workspaceId) return false;
                    if (where.status && s.status !== where.status) return false;
                    if (where.id?.in && !where.id.in.includes(s.id)) return false;
                    return true;
                });
            },
        },
    },
});

const { retrieveWorkspaceContext } = await import("./retrieve.js");
const { reconcileWorkspaceCitations } = await import("./reconcile.js");

after(() => {
    if (originalOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalOpenAiKey;
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
});

describe("selected-source isolation", () => {
    it("never returns chunks from an unselected same-workspace source", async () => {
        chunkCalls.length = 0;
        const chunks = await retrieveWorkspaceContext(WORKSPACE_A, SOURCE_A, "alpha beta");
        assert.deepEqual([...new Set(chunks.map((c) => c.sourceId))], [SOURCE_A]);
        assert.ok(chunkCalls.every((c) => c.where?.sourceId === SOURCE_A));
    });

    it("drops citations from unselected sources even when present", async () => {
        const citations = await reconcileWorkspaceCitations(
            WORKSPACE_A,
            [
                { sourceId: SOURCE_B, sourceTitle: "B", sourceType: "TEXT" },
                { sourceId: SOURCE_A, sourceTitle: "A", sourceType: "TEXT" },
            ],
            SOURCE_A,
        );
        assert.deepEqual(citations.map((c: any) => c.sourceId), [SOURCE_A]);
    });
});
