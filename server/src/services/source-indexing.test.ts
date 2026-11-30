import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PineconeRecord } from "@pinecone-database/pinecone";
import type { VectorMetadata } from "../lib/pinecone.js";
import type { SourceChunkRecord } from "../repository/source-chunk.repository.js";
import type { SourceRecord } from "../repository/source.repository.js";
import {
    embedAndIndexSource,
    type SourceIndexingDeps,
} from "./source-processing.services.js";

const source = {
    id: "source-1",
    workspaceId: "workspace-1",
    type: "WEBSITE",
    title: "Long article",
    content: "x".repeat(125_000),
    url: "https://example.com/long-article",
    status: "PROCESSING",
    metadata: { websiteIdentity: "https://example.com/long-article" },
    createdAt: new Date(),
    updatedAt: new Date(),
} as unknown as SourceRecord;

function makeChunks(count: number): SourceChunkRecord[] {
    return Array.from({ length: count }, (_, index) => ({
        id: `chunk-${index}`,
        sourceId: source.id,
        index,
        content: `chunk ${index} `.repeat(20),
        tokenCount: null,
        metadata: null,
        createdAt: new Date(),
    })) as SourceChunkRecord[];
}

function vector(texts: string[]): number[][] {
    return texts.map(() => [1, 0, 0]);
}

describe("long-source indexing", () => {
    it("indexes a very long page in bounded batches before marking it READY", async () => {
        const events: string[] = [];
        const embedSizes: number[] = [];
        const upsertSizes: number[] = [];
        const indexedIds: string[] = [];
        const ready = { metadata: null as Record<string, unknown> | null };

        const deps: SourceIndexingDeps = {
            markProcessingStage: async (_sourceId, stage) => {
                events.push(`stage:${stage}`);
            },
            deleteSourceVectors: async () => {
                events.push("delete");
            },
            embedTexts: async (texts) => {
                embedSizes.push(texts.length);
                events.push(`embed:${texts.length}`);
                return vector(texts);
            },
            upsertSourceVectors: async (
                _workspaceId: string,
                records: PineconeRecord<VectorMetadata>[],
            ) => {
                upsertSizes.push(records.length);
                indexedIds.push(...records.map((record) => record.id));
                events.push(`upsert:${records.length}`);
            },
            markSourceReadyIfProcessing: async (_sourceId, metadata) => {
                ready.metadata = metadata as Record<string, unknown>;
                events.push("ready");
                return { ...source, status: "READY" } as SourceRecord;
            },
        };

        const result = await embedAndIndexSource(
            source,
            makeChunks(125),
            undefined,
            deps,
        );

        assert.equal(result.status, "READY");
        assert.deepEqual(embedSizes, [50, 50, 25]);
        assert.deepEqual(upsertSizes, [50, 50, 25]);
        assert.equal(indexedIds.length, 125);
        assert.equal(new Set(indexedIds).size, 125);
        assert.ok(embedSizes.every((size) => size <= 50));
        assert.deepEqual(events.slice(0, 7), [
            "stage:indexing",
            "delete",
            "embed:50",
            "upsert:50",
            "embed:50",
            "upsert:50",
            "embed:25",
        ]);
        assert.equal(events.at(-1), "ready");
        assert.equal(ready.metadata?.chunkCount, 125);
        assert.equal(ready.metadata?.processingStage, "ready");
        assert.equal(typeof ready.metadata?.indexedAt, "string");
    });

    it("does not mark READY when a later embedding batch fails", async () => {
        let embedCalls = 0;
        let upsertCalls = 0;
        let readyCalls = 0;
        const deps: SourceIndexingDeps = {
            markProcessingStage: async () => {},
            deleteSourceVectors: async () => {},
            embedTexts: async (texts) => {
                embedCalls += 1;
                if (embedCalls === 2) throw new Error("provider failed on batch 2");
                return vector(texts);
            },
            upsertSourceVectors: async () => {
                upsertCalls += 1;
            },
            markSourceReadyIfProcessing: async () => {
                readyCalls += 1;
                return null;
            },
        };

        await assert.rejects(
            () => embedAndIndexSource(source, makeChunks(125), undefined, deps),
            (error: unknown) => {
                assert.match(
                    (error as Error).message,
                    /embedding provider|processing stopped/i,
                );
                assert.equal(
                    (error as Error).message.includes("provider failed on batch 2"),
                    false,
                );
                return true;
            },
        );
        assert.equal(embedCalls, 2);
        assert.equal(upsertCalls, 1);
        assert.equal(readyCalls, 0);
    });

    it("does not mark READY when a later vector upsert fails", async () => {
        let upsertCalls = 0;
        let readyCalls = 0;
        const deps: SourceIndexingDeps = {
            markProcessingStage: async () => {},
            deleteSourceVectors: async () => {},
            embedTexts: async (texts) => vector(texts),
            upsertSourceVectors: async () => {
                upsertCalls += 1;
                if (upsertCalls === 2) throw new Error("pinecone failed on batch 2");
            },
            markSourceReadyIfProcessing: async () => {
                readyCalls += 1;
                return null;
            },
        };

        await assert.rejects(
            () => embedAndIndexSource(source, makeChunks(125), undefined, deps),
            (error: unknown) => {
                assert.match((error as Error).message, /vector database/i);
                assert.equal(
                    (error as Error).message.includes("pinecone failed on batch 2"),
                    false,
                );
                return true;
            },
        );
        assert.equal(upsertCalls, 2);
        assert.equal(readyCalls, 0);
    });

    it("never upserts or completes a source with no chunks", async () => {
        let deleteCalls = 0;
        let upsertCalls = 0;
        let readyCalls = 0;
        const deps: SourceIndexingDeps = {
            markProcessingStage: async () => {},
            deleteSourceVectors: async () => {
                deleteCalls += 1;
            },
            embedTexts: async (texts) => vector(texts),
            upsertSourceVectors: async () => {
                upsertCalls += 1;
            },
            markSourceReadyIfProcessing: async () => {
                readyCalls += 1;
                return null;
            },
        };

        await assert.rejects(
            () => embedAndIndexSource(source, [], undefined, deps),
            /no extracted chunks/,
        );
        assert.equal(deleteCalls, 0);
        assert.equal(upsertCalls, 0);
        assert.equal(readyCalls, 0);
    });
});
