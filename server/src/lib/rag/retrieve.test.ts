import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

const WORKSPACE_ID = "workspace-1";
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
    status: "READY" | "FAILED" | "PROCESSING";
};

type ChunkRow = {
    id: string;
    workspaceId: string;
    sourceId: string;
    index: number;
    content: string;
    metadata: Record<string, unknown>;
    source: {
        id: string;
        title: string;
        type: string;
        status: SourceRow["status"];
    };
};

const sourceRows: SourceRow[] = [
    {
        id: SOURCE_A,
        workspaceId: WORKSPACE_ID,
        title: "Marks card",
        type: "PDF",
        content: "Anubhav scored 91 in Mathematics.",
        status: "READY",
    },
    {
        id: SOURCE_B,
        workspaceId: WORKSPACE_ID,
        title: "Resume",
        type: "PDF",
        content: "Built Kairos using TypeScript and Prisma.",
        status: "READY",
    },
];

const chunkRows: ChunkRow[] = [
    {
        id: "chunk-a",
        workspaceId: WORKSPACE_ID,
        sourceId: SOURCE_A,
        index: 0,
        content: "Anubhav scored 91 in Mathematics.",
        metadata: { page: 1 },
        source: { id: SOURCE_A, title: "Marks card", type: "PDF", status: "READY" },
    },
    {
        id: "chunk-b",
        workspaceId: WORKSPACE_ID,
        sourceId: SOURCE_B,
        index: 0,
        content: "Built Kairos using TypeScript and Prisma.",
        metadata: { page: 2 },
        source: { id: SOURCE_B, title: "Resume", type: "PDF", status: "READY" },
    },
];

const sourceFindManyCalls: any[] = [];
const chunkFindManyCalls: any[] = [];
const sourceFindFirstCalls: any[] = [];

Object.assign(globalThis, {
    prisma: {
        queryEmbeddingCache: {
            findUnique: async () => null,
            upsert: async () => ({}),
            delete: async () => ({}),
        },
        sourceChunk: {
            findMany: async (args: any) => {
                chunkFindManyCalls.push(args);
                const sourceWhere = args.where?.source ?? {};
                return chunkRows.filter((chunk) => {
                    if (args.where?.sourceId && chunk.sourceId !== args.where.sourceId) return false;
                    if (sourceWhere.workspaceId && chunk.workspaceId !== sourceWhere.workspaceId) return false;
                    if (sourceWhere.status && chunk.source.status !== sourceWhere.status) return false;
                    const filters = args.where?.OR;
                    if (Array.isArray(filters) && filters.length > 0) {
                        return filters.some((f: any) =>
                            typeof f?.content?.contains === "string"
                                ? chunk.content.toLowerCase().includes(f.content.contains.toLowerCase())
                                : false,
                        );
                    }
                    return true;
                });
            },
        },
        source: {
            findFirst: async (args: any) => {
                sourceFindFirstCalls.push(args);
                return (
                    sourceRows.find(
                        (s) =>
                            s.id === args.where?.id &&
                            s.workspaceId === args.where?.workspaceId,
                    ) ?? null
                );
            },
            findMany: async (args: any) => {
                sourceFindManyCalls.push(args);
                const where = args.where ?? {};
                return sourceRows.filter((source) => {
                    if (where.workspaceId && source.workspaceId !== where.workspaceId) return false;
                    if (where.status && source.status !== where.status) return false;
                    if (where.id?.in && !where.id.in.includes(source.id)) return false;
                    return true;
                });
            },
        },
    },
});

const { reconcileRetrievedChunksWithSources, reconcileWorkspaceCitations } =
    await import("./reconcile.js");
const { retrieveWorkspaceCandidates } = await import("./retrieve.js");

after(() => {
    if (originalOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalOpenAiKey;
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
});

describe("single-source retrieval", () => {
    it("returns only the selected source from database fallback", async () => {
        chunkFindManyCalls.length = 0;
        sourceFindManyCalls.length = 0;
        sourceFindFirstCalls.length = 0;

        const chunks = await retrieveWorkspaceCandidates(
            WORKSPACE_ID,
            SOURCE_A,
            "mathematics score",
        );

        assert.deepEqual([...new Set(chunks.map((c) => c.sourceId))], [SOURCE_A]);
        assert.ok(chunks.every((c) => c.sourceId !== SOURCE_B));
        assert.ok(
            chunkFindManyCalls.every((call) => call.where?.sourceId === SOURCE_A),
            "every chunk query must be scoped to the selected source",
        );
    });

    it("drops stale chunks/citations that belong to another source", async () => {
        const chunks = await reconcileRetrievedChunksWithSources(
            WORKSPACE_ID,
            [
                {
                    sourceId: SOURCE_A,
                    sourceTitle: "Marks card",
                    sourceType: "PDF",
                    chunkId: "a",
                    chunkIndex: 0,
                    text: "ok",
                    score: 0.9,
                },
                {
                    sourceId: SOURCE_B,
                    sourceTitle: "Resume",
                    sourceType: "PDF",
                    chunkId: "b",
                    chunkIndex: 0,
                    text: "leak",
                    score: 0.99,
                },
            ],
            SOURCE_A,
        );
        assert.deepEqual(chunks.map((c) => c.sourceId), [SOURCE_A]);

        const citations = await reconcileWorkspaceCitations(
            WORKSPACE_ID,
            [
                { sourceId: SOURCE_A, sourceTitle: "Marks card", sourceType: "PDF" },
                { sourceId: SOURCE_B, sourceTitle: "Resume", sourceType: "PDF" },
                { sourceId: "web-1", sourceTitle: "Web", sourceType: "WEB", url: "https://example.com" },
            ],
            SOURCE_A,
        );
        assert.deepEqual(
            citations.map((c: any) => c.sourceId),
            [SOURCE_A, "web-1"],
        );

        const unselectedOnly = await reconcileWorkspaceCitations(
            WORKSPACE_ID,
            [
                { sourceId: SOURCE_B, sourceTitle: "Resume", sourceType: "PDF" },
                { sourceTitle: "Unknown document", sourceType: "PDF" },
            ],
            SOURCE_A,
        );
        assert.deepEqual(unselectedOnly, []);
    });

    it("returns empty when selected source has no relevant indexed content", async () => {
        const emptyWorkspace = "workspace-empty";
        const emptySource = "source-empty";
        sourceRows.push({
            id: emptySource,
            workspaceId: emptyWorkspace,
            title: "Empty",
            type: "TEXT",
            content: "   ",
            status: "READY",
        });
        try {
            const chunks = await retrieveWorkspaceCandidates(
                emptyWorkspace,
                emptySource,
                "anything",
            );
            assert.deepEqual(chunks, []);
        } finally {
            sourceRows.pop();
        }
    });
});
