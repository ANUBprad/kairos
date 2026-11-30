import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

const WORKSPACE_A = "workspace-a";
const WORKSPACE_B = "workspace-b";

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
    source: {
        id: string;
        title: string;
        type: string;
    };
};

type SourceFindManyArgs = {
    where?: {
        workspaceId?: string;
        status?: string;
        id?: { in?: string[] };
    };
};

type ChunkFindManyArgs = {
    where?: {
        source?: {
            workspaceId?: string;
            status?: string;
        };
        OR?: Array<{ content?: { contains?: string } }>;
    };
};

const sourceRows: SourceRow[] = [
    {
        id: "source-a",
        workspaceId: WORKSPACE_A,
        title: "Workspace A note",
        type: "TEXT",
        content: "alpha isolation marker",
        status: "READY",
    },
    {
        id: "source-b",
        workspaceId: WORKSPACE_B,
        title: "Workspace B note",
        type: "TEXT",
        content: "beta isolation marker",
        status: "READY",
    },
];

function chunkFor(source: SourceRow, content: string): ChunkRow {
    return {
        id: `chunk-${source.id}`,
        workspaceId: source.workspaceId,
        sourceId: source.id,
        index: 0,
        content,
        metadata: {},
        source: {
            id: source.id,
            title: source.title,
            type: source.type,
        },
    };
}

const chunkRows: ChunkRow[] = [
    chunkFor(sourceRows[0]!, "alpha isolation marker"),
    chunkFor(sourceRows[1]!, "beta isolation marker"),
];

const sourceFindManyCalls: SourceFindManyArgs[] = [];
const chunkFindManyCalls: ChunkFindManyArgs[] = [];

/** Minimal in-memory stand-in for the Prisma filters used by retrieval. */
Object.assign(globalThis, {
    prisma: {
        queryEmbeddingCache: {
            findUnique: async () => null,
            upsert: async () => ({}),
        },
        sourceChunk: {
            findMany: async (args: ChunkFindManyArgs) => {
                chunkFindManyCalls.push(args);
                const sourceWhere = args.where?.source ?? {};
                return chunkRows
                    .filter((chunk) => {
                        if (
                            sourceWhere.workspaceId &&
                            chunk.workspaceId !== sourceWhere.workspaceId
                        ) {
                            return false;
                        }
                        return (
                            !sourceWhere.status ||
                            chunkRows.some(
                                (row) =>
                                    row.sourceId === chunk.sourceId &&
                                    sourceRows.some(
                                        (source) =>
                                            source.id === row.sourceId &&
                                            source.status === sourceWhere.status,
                                    ),
                            )
                        );
                    })
                    .map((chunk) => ({
                        ...chunk,
                        source: chunk.source,
                    }));
            },
        },
        source: {
            findMany: async (args: SourceFindManyArgs) => {
                sourceFindManyCalls.push(args);
                const where = args.where ?? {};
                return sourceRows.filter((source) => {
                    if (
                        where.workspaceId &&
                        source.workspaceId !== where.workspaceId
                    ) {
                        return false;
                    }
                    if (where.status && source.status !== where.status) {
                        return false;
                    }
                    return !where.id?.in || where.id.in.includes(source.id);
                });
            },
        },
    },
});

const { retrieveWorkspaceContext } = await import("./retrieve.js");
const {
    reconcileRetrievedChunksWithSources,
    reconcileWorkspaceCitations,
} = await import("./reconcile.js");

after(() => {
    if (originalOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalOpenAiKey;
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
});

describe("cross-workspace retrieval isolation", () => {
    it("keeps database-fallback retrieval scoped to the requesting workspace", async () => {
        sourceFindManyCalls.length = 0;
        chunkFindManyCalls.length = 0;

        const aChunks = await retrieveWorkspaceContext(
            WORKSPACE_A,
            "isolation marker",
        );
        const bChunks = await retrieveWorkspaceContext(
            WORKSPACE_B,
            "isolation marker",
        );

        assert.deepEqual(
            aChunks.map((chunk) => chunk.sourceId),
            ["source-a"],
        );
        assert.deepEqual(
            bChunks.map((chunk) => chunk.sourceId),
            ["source-b"],
        );
        assert.ok(
            chunkFindManyCalls.every(
                (call) => call.where?.source?.status === "READY",
            ),
        );
        assert.ok(
            chunkFindManyCalls.some(
                (call) => call.where?.source?.workspaceId === WORKSPACE_A,
            ),
        );
        assert.ok(
            chunkFindManyCalls.some(
                (call) => call.where?.source?.workspaceId === WORKSPACE_B,
            ),
        );
        assert.ok(
            sourceFindManyCalls.some(
                (call) => call.where?.workspaceId === WORKSPACE_A,
            ),
        );
        assert.ok(
            sourceFindManyCalls.some(
                (call) => call.where?.workspaceId === WORKSPACE_B,
            ),
        );
    });

    it("drops foreign-workspace chunks during reconciliation", async () => {
        sourceFindManyCalls.length = 0;
        const foreign = {
            sourceId: "source-b",
            sourceTitle: "Workspace B note",
            sourceType: "TEXT",
            chunkId: "chunk-source-b",
            chunkIndex: 0,
            text: "beta isolation marker",
            score: 0.9,
        };
        const owned = {
            sourceId: "source-a",
            sourceTitle: "Workspace A note",
            sourceType: "TEXT",
            chunkId: "chunk-source-a",
            chunkIndex: 0,
            text: "alpha isolation marker",
            score: 0.8,
        };

        const reconciled = await reconcileRetrievedChunksWithSources(
            WORKSPACE_A,
            [foreign, owned],
        );

        assert.deepEqual(
            reconciled.map((chunk) => chunk.sourceId),
            ["source-a"],
        );
        assert.ok(
            sourceFindManyCalls.every(
                (call) => call.where?.workspaceId === WORKSPACE_A,
            ),
        );
    });

    it("drops foreign-workspace citations but keeps web citations", async () => {
        sourceFindManyCalls.length = 0;
        const reconciled = await reconcileWorkspaceCitations(WORKSPACE_A, [
            {
                sourceId: "source-b",
                sourceTitle: "Workspace B note",
                sourceType: "TEXT",
            },
            {
                sourceId: "source-a",
                sourceTitle: "Workspace A note",
                sourceType: "TEXT",
            },
            {
                sourceId: "web-1",
                sourceTitle: "Web result",
                sourceType: "WEB",
            },
        ]);

        assert.deepEqual(
            reconciled.map((citation) => citation.sourceId),
            ["source-a", "web-1"],
        );
        assert.ok(
            sourceFindManyCalls.every(
                (call) => call.where?.workspaceId === WORKSPACE_A,
            ),
        );
    });
});
