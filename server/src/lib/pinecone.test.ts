import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { Pinecone } from "@pinecone-database/pinecone";

process.env.PINECONE_API_KEY = "test-key";
process.env.PINECONE_INDEX = "kairos-local-768";
process.env.EMBEDDING_PROVIDER = "ollama";
process.env.OLLAMA_EMBEDDING_MODEL = "nomic-embed-text";
process.env.EMBEDDING_DIMENSIONS = "768";

const pinecone = await import("./pinecone.js");

type Description = {
    dimension: number;
    metric: string;
    ready: boolean;
};

type State = {
    description: Description;
    described: string[];
    upserts: unknown[][];
    deletes: unknown[];
    deleteAlls: number;
};

function makeClient(state: State): Pinecone {
    const namespace = {
        upsert: async ({ records }: { records: unknown[] }) => {
            state.upserts.push(records);
        },
        deleteMany: async (options: unknown) => {
            state.deletes.push(options);
        },
        deleteAll: async () => {
            state.deleteAlls += 1;
        },
        query: async () => ({ matches: [] }),
    };
    return {
        describeIndex: async (name: string) => {
            state.described.push(name);
            return {
                name,
                ...state.description,
                status: { ready: state.description.ready, state: "Ready" },
                spec: { serverless: { cloud: "aws", region: "us-east-1" } },
            };
        },
        index: () => ({ namespace: () => namespace }),
    } as unknown as Pinecone;
}

function newState(description: Partial<Description> = {}): State {
    return {
        description: {
            dimension: 768,
            metric: "cosine",
            ready: true,
            ...description,
        },
        described: [],
        upserts: [],
        deletes: [],
        deleteAlls: 0,
    };
}

function sampleRecords() {
    return [
        {
            id: "chunk-1",
            values: new Array(768).fill(0),
            metadata: {},
        },
    ] as unknown as Parameters<typeof pinecone.upsertSourceVectors>[1];
}

afterEach(() => {
    pinecone.setPineconeClientForTests(null);
    process.env.PINECONE_INDEX = "kairos-local-768";
});

describe("Pinecone index configuration", () => {
    it("resolves the index name at call time and validates the configured index", async () => {
        const state = newState();
        pinecone.setPineconeClientForTests(makeClient(state));

        assert.equal(pinecone.getPineconeIndexName(), "kairos-local-768");
        assert.equal(await pinecone.ensurePineconeIndex(), "kairos-local-768");
        assert.deepEqual(state.described, ["kairos-local-768"]);
    });

    it("fails closed when the configured index has the legacy 512 dimensions", async () => {
        const state = newState({ dimension: 512 });
        pinecone.setPineconeClientForTests(makeClient(state));

        await assert.rejects(
            () => pinecone.ensurePineconeIndex(),
            /512 dimensions.*requires 768/,
        );
    });

    it("fails closed when the configured index has a non-cosine metric", async () => {
        const state = newState({ metric: "euclidean" });
        pinecone.setPineconeClientForTests(makeClient(state));

        await assert.rejects(
            () => pinecone.ensurePineconeIndex(),
            /metric "euclidean"; expected "cosine"/,
        );
    });

    it("fails closed when the configured index is not ready", async () => {
        const state = newState({ ready: false });
        pinecone.setPineconeClientForTests(makeClient(state));

        await assert.rejects(
            () => pinecone.ensurePineconeIndex(),
            /is not ready/,
        );
    });

    it("does not implicitly create or fall back to another index", async () => {
        const state = newState({ dimension: 512 });
        pinecone.setPineconeClientForTests(makeClient(state));

        await assert.rejects(() => pinecone.getPineconeIndex());
        assert.deepEqual(state.described, ["kairos-local-768"]);
    });
});

describe("Legacy rollback write protection", () => {
    it("allows selecting the legacy index for rollback but refuses writes to it", async () => {
        process.env.PINECONE_INDEX = "kairos-local";
        const state = newState();
        pinecone.setPineconeClientForTests(makeClient(state));

        assert.equal(pinecone.getPineconeIndexName(), "kairos-local");
        assert.throws(
            () => pinecone.assertWritableIndexName("kairos-local"),
            /Refusing to write to rollback index/,
        );
        await assert.rejects(
            () => pinecone.upsertSourceVectors("workspace-1", sampleRecords()),
            /Refusing to write to rollback index/,
        );
        assert.equal(state.upserts.length, 0);
        assert.deepEqual(state.described, []);
    });

    it("blocks source and workspace deletes against the legacy index", async () => {
        process.env.PINECONE_INDEX = "kairos-local";
        const state = newState();
        pinecone.setPineconeClientForTests(makeClient(state));

        await assert.rejects(
            () => pinecone.deleteSourceVectors("workspace-1", "source-1"),
            /Refusing to write to rollback index/,
        );
        await assert.rejects(
            () => pinecone.deleteWorkspaceVectors("workspace-1"),
            /Refusing to write to rollback index/,
        );
        assert.equal(state.deletes.length, 0);
        assert.equal(state.deleteAlls, 0);
    });

    it("writes to the configured 768-dimensional index after validation", async () => {
        const state = newState();
        pinecone.setPineconeClientForTests(makeClient(state));
        const records = sampleRecords();

        await pinecone.upsertSourceVectors("workspace-1", records);
        assert.equal(state.upserts.length, 1);
        assert.equal(state.upserts[0]?.length, 1);
        assert.deepEqual(state.described, ["kairos-local-768"]);
    });
});
