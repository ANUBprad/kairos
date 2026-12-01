import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

process.env.PINECONE_INDEX = "kairos-local-768";
process.env.EMBEDDING_PROVIDER = "ollama";
process.env.OLLAMA_EMBEDDING_MODEL = "nomic-embed-text";
process.env.EMBEDDING_DIMENSIONS = "768";

type ReindexModule = typeof import("./reindex.js");
type ReindexDeps = import("./reindex.js").ReindexDeps;
type ReindexChunk = import("./reindex.js").ReindexChunk;
type ReindexProgress = import("./reindex.js").ReindexProgress;
type ReindexSource = import("./reindex.js").ReindexSource;

const reindex: ReindexModule = await import("./reindex.js");
const { getEmbeddingMetadata } = await import("./ai-config.js");

const vector = () => new Array(768).fill(0.01);

function source(overrides: Partial<ReindexSource> = {}): ReindexSource {
    return {
        id: "source-a",
        workspaceId: "workspace-a",
        type: "PDF",
        status: "READY",
        title: "Migration doc A",
        metadata: {},
        ...overrides,
    };
}

function chunk(
    id: string,
    index: number,
    sourceId = "source-a",
    overrides: Partial<ReindexChunk> = {},
): ReindexChunk {
    return {
        id,
        sourceId,
        index,
        content: `content ${index}`,
        metadata: {},
        ...overrides,
    };
}

type DepsState = {
    upserts: Array<{ namespace: string; records: Parameters<ReindexDeps["upsert"]>[1] }>;
    sleeps: number[];
    embeddedBatches: string[][];
};

function makeDeps(overrides: Partial<ReindexDeps> = {}): { deps: ReindexDeps; state: DepsState } {
    const state: DepsState = { upserts: [], sleeps: [], embeddedBatches: [] };
    const deps: ReindexDeps = {
        listSources: async () => [source()],
        listChunks: async () => [chunk("chunk-0", 0)],
        listTerminalJobSourceIds: async () => new Set(),
        describeIndex: async () => ({ dimension: 768, metric: "cosine", ready: true }),
        describeStats: async () => ({ namespaces: {}, totalVectorCount: 0 }),
        embedTexts: async (texts) => texts.map(() => vector()),
        upsert: async (namespace, records) => {
            state.upserts.push({ namespace, records });
        },
        sleep: async (ms) => {
            state.sleeps.push(ms);
        },
        log: () => undefined,
        ...overrides,
    };
    return { deps, state };
}

function emptyProgress(): ReindexProgress {
    return { completedChunkKeys: {}, sources: {} };
}

afterEach(() => {
    process.env.PINECONE_INDEX = "kairos-local-768";
});

describe("Migration classification and planning", () => {
    it("classifies only eligible READY sources and explains exclusions", () => {
        const sources = [
            source({ id: "ready-pdf", type: "PDF" }),
            source({ id: "failed-website", type: "WEBSITE", status: "FAILED" }),
            source({ id: "terminal", type: "WEBSITE" }),
            source({ id: "unsupported", type: "UNKNOWN" }),
            source({ id: "no-chunks", type: "TEXT" }),
            source({ id: "empty", type: "TEXT" }),
        ];
        const chunks = [
            chunk("c1", 0, "ready-pdf"),
            chunk("c2", 0, "failed-website"),
            chunk("c3", 0, "terminal"),
            chunk("c4", 0, "empty", { content: "   " }),
        ];
        const outcomes = reindex.classifySources(
            sources,
            chunks,
            new Set(["terminal"]),
        );
        const eligible = outcomes.filter((outcome) => outcome.kind === "eligible");
        const reasons = outcomes
            .filter((outcome) => outcome.kind === "excluded")
            .map((outcome) => outcome.reason);

        assert.deepEqual(
            eligible.map((outcome) => (outcome.kind === "eligible" ? outcome.source.id : "")),
            ["ready-pdf"],
        );
        assert.ok(reasons.includes("status:FAILED"));
        assert.ok(reasons.includes("terminal_durable_job"));
        assert.ok(reasons.includes("unsupported_type:UNKNOWN"));
        assert.ok(reasons.includes("no_chunks"));
        assert.ok(reasons.includes("empty_chunk_content"));
    });

    it("plans stable, ordered batches and skips completed chunk IDs on resume", () => {
        const chunks = Array.from({ length: 5 }, (_, index) =>
            chunk(`chunk-${index}`, index),
        );
        const progress = emptyProgress();
        progress.completedChunkKeys[reindex.chunkKey("source-a", "chunk-1")] = true;

        const batches = reindex.planBatches("source-a", chunks, progress, 2);
        assert.deepEqual(
            batches.map((batch) => batch.map((item) => item.id)),
            [["chunk-0", "chunk-2"], ["chunk-3", "chunk-4"]],
        );
    });

    it("preserves embedding identity, chunk IDs, ordering and optional metadata", () => {
        const records = reindex.buildRecords(
            source({ id: "src", workspaceId: "ws", title: "Doc", type: "PDF" }),
            [
                chunk("c2", 1, "src", {
                    content: "x".repeat(40000),
                    metadata: { page: 7, contentType: "application/pdf" },
                }),
                chunk("c1", 0, "src", { content: "first" }),
            ],
            [vector(), vector()],
        );
        const identity = getEmbeddingMetadata();

        assert.deepEqual(
            records.map((record) => record.id),
            ["c2", "c1"],
        );
        assert.deepEqual(
            records.map((record) => record.metadata?.chunkIndex),
            [1, 0],
        );
        assert.equal(records[0]?.values?.length, 768);
        assert.equal(records[0]?.metadata?.embeddingProvider, identity.embeddingProvider);
        assert.equal(records[0]?.metadata?.embeddingModel, identity.embeddingModel);
        assert.equal(records[0]?.metadata?.embeddingDimensions, identity.embeddingDimensions);
        assert.equal(records[0]?.metadata?.workspaceId, "ws");
        assert.equal(records[0]?.metadata?.sourceId, "src");
        assert.equal(records[0]?.metadata?.chunkId, "c2");
        assert.equal(records[0]?.metadata?.page, 7);
        assert.equal(records[0]?.metadata?.contentType, "application/pdf");
        assert.equal(records[0]?.metadata?.text.length, 35000);
    });

    it("rejects wrong-dimensional embeddings before any upsert", () => {
        assert.throws(
            () =>
                reindex.buildRecords(
                    source(),
                    [chunk("c0", 0)],
                    [new Array(512).fill(0)],
                ),
            /Embedding dimension does not match/,
        );
    });
});

describe("Retry and fail-closed validation", () => {
    it("retries transient failures with bounded exponential backoff", async () => {
        const { deps, state } = makeDeps();
        let attempts = 0;
        const result = await reindex.retryTransient(async () => {
            attempts += 1;
            if (attempts === 1) throw Object.assign(new Error("rate limited"), { status: 429 });
            return "ok";
        }, deps);

        assert.equal(result, "ok");
        assert.equal(attempts, 2);
        assert.deepEqual(state.sleeps, [500]);
    });

    it("does not retry non-transient failures", async () => {
        const { deps, state } = makeDeps();
        let attempts = 0;
        await assert.rejects(
            () =>
                reindex.retryTransient(async () => {
                    attempts += 1;
                    throw new Error("CONFIGURATION failed");
                }, deps),
            /CONFIGURATION/,
        );
        assert.equal(attempts, 1);
        assert.deepEqual(state.sleeps, []);
    });

    it("refuses to validate the legacy rollback index before describing it", async () => {
        process.env.PINECONE_INDEX = "kairos-local";
        let described = false;
        const { deps } = makeDeps({
            describeIndex: async () => {
                described = true;
                return { dimension: 512, metric: "cosine", ready: true };
            },
        });

        await assert.rejects(
            () => reindex.validateDestinationIndex(deps),
            /Refusing to write to rollback index/,
        );
        assert.equal(described, false);
    });

    it("refuses a configured index with the wrong dimension", async () => {
        const { deps } = makeDeps({
            describeIndex: async () => ({ dimension: 512, metric: "cosine", ready: true }),
        });
        await assert.rejects(
            () => reindex.validateDestinationIndex(deps),
            /has 512 dimensions; migration requires 768/,
        );
    });
});

describe("Migration execution safety", () => {
    it("drives the dry-run report without upserts, charges or source mutations", async () => {
        const { deps, state } = makeDeps({
            listSources: async () => [
                source({ id: "a" }),
                source({ id: "b", workspaceId: "workspace-b" }),
            ],
            listChunks: async () => [
                chunk("a-0", 0, "a"),
                chunk("b-0", 0, "b"),
                chunk("b-1", 1, "b"),
            ],
            describeStats: async () => ({
                namespaces: { "workspace-a": { vectorCount: 0 } },
                totalVectorCount: 0,
            }),
        });
        const report = await reindex.buildDryRunReport(deps, emptyProgress());

        assert.equal(report.indexName, "kairos-local-768");
        assert.equal(report.totalSources, 2);
        assert.equal(report.eligibleSources, 2);
        assert.equal(report.expectedChunks, 3);
        assert.equal(report.batches, 2);
        assert.equal(report.duplicateChunkIds, 0);
        assert.equal(report.destinationVectors, 0);
        assert.equal(state.upserts.length, 0);

        const forbidden = [
            "updateSource",
            "deleteSource",
            "createSource",
            "chargeCredits",
            "refundCredits",
            "markSourceReady",
        ];
        assert.equal(forbidden.some((key) => key in deps), false);
    });

    it("resumes after a partial batch failure without duplicate vectors or cross-workspace writes", async () => {
        const chunksA = Array.from({ length: 51 }, (_, index) =>
            chunk(`a-${index}`, index, "source-a"),
        );
        const chunksB = [chunk("b-0", 0, "source-b"), chunk("b-1", 1, "source-b")];
        const sources = [
            source({ id: "source-a", workspaceId: "workspace-a" }),
            source({ id: "source-b", workspaceId: "workspace-b", title: "Migration doc B" }),
        ];
        const progress = emptyProgress();
        let firstRunEmbeddingCalls = 0;
        const first = makeDeps({
            listSources: async () => sources,
            listChunks: async () => [...chunksA, ...chunksB],
            embedTexts: async (texts) => {
                firstRunEmbeddingCalls += 1;
                if (firstRunEmbeddingCalls === 2) {
                    throw new Error("CONFIGURATION failed");
                }
                return texts.map(() => vector());
            },
            onProgress: () => saveProgress(progress),
        });
        const firstReport = await reindex.runReindex(first.deps, progress);

        assert.equal(firstReport.sourcesEligible, 2);
        assert.equal(firstReport.sourcesCompleted, 1);
        assert.equal(firstReport.sourcesFailed, 1);
        assert.equal(progress.sources["source-a"]?.state, "failed");
        assert.equal(progress.sources["source-a"]?.upsertedVectors, 50);
        assert.equal(progress.sources["source-b"]?.state, "complete");
        assert.deepEqual(
            first.state.upserts.map((item) => item.namespace),
            ["workspace-a", "workspace-b"],
        );

        const second = makeDeps({
            listSources: async () => sources,
            listChunks: async () => [...chunksA, ...chunksB],
            onProgress: () => saveProgress(progress),
        });
        const secondReport = await reindex.runReindex(second.deps, progress);
        assert.equal(secondReport.sourcesCompleted, 2);
        assert.equal(secondReport.sourcesFailed, 0);
        assert.equal(progress.sources["source-a"]?.upsertedVectors, 51);
        assert.deepEqual(
            second.state.upserts.map((item) => item.namespace),
            ["workspace-a"],
        );
        assert.equal(second.state.upserts[0]?.records.length, 1);

        const allIds = [...first.state.upserts, ...second.state.upserts].flatMap((item) =>
            item.records.map((record) => record.id),
        );
        assert.equal(allIds.length, new Set(allIds).size);
        assert.equal(allIds.length, 53);
        assert.equal(
            first.state.upserts.some((item) =>
                item.records.some((record) => record.metadata?.workspaceId !== item.namespace),
            ),
            false,
        );
    });
});

function saveProgress(progress: ReindexProgress): void {
    // The injected callback models the CLI's durable write; keeping the same
    // object reference is sufficient for this deterministic unit test.
    void progress;
}
