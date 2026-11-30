import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

type Row = Record<string, any>;

const ACTIVE_LEASE = {
    jobKey: "source.process:s1",
    leaseToken: "live-token",
};

let sourceRow: Row;
let updates: Array<{ where: Row; data: Row }>;

function matches(row: Row, where: Row): boolean {
    for (const [field, condition] of Object.entries(where)) {
        const actual = row[field];
        if (condition && typeof condition === "object" && !(condition instanceof Date)) {
            const range = condition as Row;
            if (range.in && !range.in.includes(actual)) return false;
            if (range.not !== undefined && actual === range.not) return false;
            continue;
        }
        if (actual !== condition) return false;
    }
    return true;
}

const prismaMock = {
    durableJob: {
        findUnique: async () => ({
            key: ACTIVE_LEASE.jobKey,
            status: "PROCESSING",
            leaseToken: ACTIVE_LEASE.leaseToken,
            leaseExpiresAt: new Date(Date.now() + 60_000),
        }),
    },
    source: {
        findUnique: async () => sourceRow,
        findUniqueOrThrow: async () => sourceRow,
        updateMany: async ({ where, data }: { where: Row; data: Row }) => {
            updates.push({ where, data });
            if (!matches(sourceRow, where)) return { count: 0 };
            Object.assign(sourceRow, data);
            return { count: 1 };
        },
        update: async ({ data }: { data: Row }) => {
            Object.assign(sourceRow, data);
            return sourceRow;
        },
    },
    workspace: {
        findUnique: async () => ({ userId: "u1" }),
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(prismaMock),
};

Object.assign(globalThis, { prisma: prismaMock });

const {
    markSourceFailed,
    markSourceProcessing,
    markSourceProcessingStage,
} = await import("./source-processing.services.js");

describe("worker-reported source processing stages", () => {
    beforeEach(() => {
        updates = [];
        sourceRow = {
            id: "s1",
            workspaceId: "w1",
            type: "WEBSITE",
            title: "Stage test",
            content: "Body",
            url: null,
            status: "PENDING",
            metadata: {
                websiteIdentity: "https://example.com",
                processingStage: "indexing",
                processingError: "stale failure",
            },
            createdAt: new Date(),
            updatedAt: new Date(),
        };
    });

    it("resets a reclaimed source to queued without dropping its identity", async () => {
        await markSourceProcessing(sourceRow.id, ACTIVE_LEASE);

        assert.equal(sourceRow.status, "PROCESSING");
        assert.equal(sourceRow.metadata.processingStage, "queued");
        assert.equal(sourceRow.metadata.processingError, undefined);
        assert.equal(
            sourceRow.metadata.websiteIdentity,
            "https://example.com",
        );
        assert.deepEqual(updates[0]?.where.status, { in: ["PENDING", "FAILED"] });
    });

    it("reports real stage transitions only while the source is processing", async () => {
        sourceRow.status = "PROCESSING";
        sourceRow.metadata.processingStage = "queued";

        assert.ok(
            await markSourceProcessingStage(
                sourceRow.id,
                "extracting",
                ACTIVE_LEASE,
            ),
        );
        assert.ok(
            await markSourceProcessingStage(
                sourceRow.id,
                "chunking",
                ACTIVE_LEASE,
            ),
        );

        const extractingMetadata = updates[0]?.data.metadata as Row;
        const chunkingMetadata = updates[1]?.data.metadata as Row;
        assert.equal(extractingMetadata.processingStage, "extracting");
        assert.equal(chunkingMetadata.processingStage, "chunking");
        assert.equal(
            chunkingMetadata.websiteIdentity,
            "https://example.com",
        );
        assert.equal(updates.length, 2);
        assert.ok(
            updates.every(
                (update) => update.where.status === "PROCESSING",
            ),
        );
    });

    it("refuses to move a recovered or completed source backwards", async () => {
        sourceRow.status = "READY";
        sourceRow.metadata.processingStage = "ready";

        const result = await markSourceProcessingStage(
            sourceRow.id,
            "extracting",
            ACTIVE_LEASE,
        );

        assert.equal(result, null);
        assert.equal(updates.length, 0);
        assert.equal(sourceRow.metadata.processingStage, "ready");
    });

    it("marks terminal failures with a failed stage and a sanitized error", async () => {
        sourceRow.status = "PROCESSING";

        await markSourceFailed(
            sourceRow.id,
            new Error("extractor failed"),
            sourceRow.metadata,
            ACTIVE_LEASE,
        );

        assert.equal(sourceRow.status, "FAILED");
        assert.equal(sourceRow.metadata.processingStage, "failed");
        assert.match(sourceRow.metadata.processingError, /processing stopped/i);
        assert.equal(sourceRow.metadata.processingError.includes("extractor failed"), false);
    });
});
