import assert from "node:assert/strict";
import { describe, it } from "node:test";

type Row = Record<string, any>;

function matches(row: Row, where: Row = {}): boolean {
    for (const [field, condition] of Object.entries(where)) {
        const actual = row[field];
        if (condition && typeof condition === "object" && !(condition instanceof Date)) {
            const range = condition as Row;
            if (range.in !== undefined && !(range.in as unknown[]).includes(actual)) {
                return false;
            }
            if (range.not !== undefined && actual === range.not) return false;
            continue;
        }
        if (actual !== condition) return false;
    }
    return true;
}

function createState() {
    return {
        sources: new Map<string, Row>(),
        jobs: new Map<string, Row>(),
        ledger: [] as Row[],
        workspaces: new Map<string, Row>([
            ["w1", { id: "w1", userId: "u1" }],
        ]),
    };
}

type State = ReturnType<typeof createState>;

function makeDb(state: State) {
    const durableJob = {
        createMany: async ({
            data,
            skipDuplicates,
        }: {
            data: Row[];
            skipDuplicates?: boolean;
        }) => {
            let count = 0;
            for (const row of data) {
                const key = String(row.key);
                if (state.jobs.has(key)) {
                    if (skipDuplicates) continue;
                    throw Object.assign(new Error("duplicate key"), { code: "P2002" });
                }
                state.jobs.set(key, {
                    deliveredAt: null,
                    lastError: null,
                    leaseToken: null,
                    leaseExpiresAt: null,
                    heartbeatAt: null,
                    updatedAt: new Date(),
                    ...row,
                });
                count += 1;
            }
            return { count };
        },
        findUnique: async ({ where }: { where: { key: string } }) =>
            state.jobs.get(where.key) ?? null,
        updateMany: async ({
            where,
            data,
        }: {
            where: Row;
            data: Row;
        }) => {
            let count = 0;
            for (const job of state.jobs.values()) {
                if (!matches(job, where)) continue;
                Object.assign(job, data, { updatedAt: new Date() });
                count += 1;
            }
            return { count };
        },
    };

    const source = {
        findFirst: async ({ where }: { where: Row }) =>
            [...state.sources.values()].find((row) => matches(row, where)) ?? null,
        findUnique: async ({ where }: { where: { id: string } }) =>
            state.sources.get(where.id) ?? null,
        findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
            const found = state.sources.get(where.id);
            if (!found) throw new Error("source missing");
            return found;
        },
        updateMany: async ({ where, data }: { where: Row; data: Row }) => {
            let count = 0;
            for (const row of state.sources.values()) {
                if (!matches(row, where)) continue;
                Object.assign(row, data);
                count += 1;
            }
            return { count };
        },
    };

    const creditTransaction = {
        findUnique: async ({
            where,
        }: {
            where: { idempotencyKey?: string };
        }) =>
            state.ledger.find(
                (row) => row.idempotencyKey === where.idempotencyKey,
            ) ?? null,
        findMany: async ({
            where,
        }: {
            where?: { idempotencyKey?: { in?: string[] } };
        }) => {
            const keys = where?.idempotencyKey?.in;
            return state.ledger.filter(
                (row) => !keys || keys.includes(row.idempotencyKey),
            );
        },
        create: async ({ data }: { data: Row }) => {
            if (
                state.ledger.some(
                    (row) => row.idempotencyKey === data.idempotencyKey,
                )
            ) {
                throw Object.assign(new Error("duplicate ledger key"), {
                    code: "P2002",
                });
            }
            state.ledger.push({ ...data, id: `ledger-${state.ledger.length + 1}` });
            return data;
        },
    };

    const creditUser = () => ({
        id: "u1",
        credits: 10,
        dailyCredits: 10,
        dailyCreditDay: new Date().toISOString().slice(0, 10),
    });
    const user = {
        findUnique: async () => creditUser(),
        findUniqueOrThrow: async () => creditUser(),
        updateMany: async () => ({ count: 1 }),
        update: async () => ({}),
    };

    const db = {
        durableJob,
        source,
        creditTransaction,
        user,
        workspace: {
            findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
                state.workspaces.get(where.id) ?? null,
            findUnique: async () => ({ userId: "u1" }),
        },
        $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
    };
    return db;
}

const state = createState();
const db = makeDb(state);
Object.assign(globalThis, { prisma: db });

const { setOutboxStoreForTests } = await import("../lib/outbox.js");
setOutboxStoreForTests(db as any);
const {
    describeEmbeddingFailure,
    markSourceFailed,
} = await import("./source-processing.services.js");
const {
    applySourceRetryState,
    getSourceForWorkspace,
    reimportWebsiteSourceForWorkspace,
    reprocessSourceForWorkspace,
} = await import("./source.services.js");

function seed(options: {
    status?: string;
    jobStatus?: string;
    refunded?: boolean;
    type?: string;
    charged?: boolean;
    url?: string;
    metadata?: Row;
} = {}) {
    state.sources.clear();
    state.jobs.clear();
    state.ledger.length = 0;

    state.sources.set("s1", {
        id: "s1",
        workspaceId: "w1",
        type: options.type ?? "YOUTUBE",
        title: "Test source",
        content: "source text",
        url: options.url ?? "https://example.com/article",
        status: options.status ?? "FAILED",
        metadata: {
            processingError: "429 You have no credits remaining",
            ...(options.metadata ?? {}),
        },
        createdAt: new Date(),
        updatedAt: new Date(),
    });
    if (options.charged || options.refunded) {
        state.ledger.push({
            id: "charge-s1",
            idempotencyKey: "source-charge:s1",
            userId: "u1",
            amount: -1,
            type: "SOURCE_UPLOAD",
            bucket: "DAILY",
            dailyAmount: 1,
            paidAmount: 0,
            metadata: { dailyCreditDay: new Date().toISOString().slice(0, 10) },
        });
    }
    state.jobs.set("source.process:s1", {
        key: "source.process:s1",
        type: "source.process",
        payload: {
            sourceId: "s1",
            workspaceId: "w1",
            chargeIdempotencyKey: "source-charge:s1",
            refundIdempotencyKey: "source-refund:s1",
        },
        status: options.jobStatus ?? "DEAD",
        attempts: 5,
        maxAttempts: 5,
        availableAt: new Date(),
    });
    if (options.refunded) {
        state.ledger.push({
            id: "refund-1",
            idempotencyKey: "source-refund:s1",
            userId: "u1",
            amount: 1,
            type: "REFUND",
            bucket: "DAILY",
            dailyAmount: 1,
            paidAmount: 0,
            metadata: { originalChargeId: "charge-s1" },
        });
    }
}

describe("source retry lifecycle", () => {
    it("derives refund state from the credit ledger", async () => {
        seed({ refunded: true });

        const source = await getSourceForWorkspace("w1", "s1", "u1");
        assert.equal(source.refunded, true);
        assert.equal(source.canReprocess, false);
    });

    it("marks an unrefunded failed source as retryable", async () => {
        seed();

        const source = await getSourceForWorkspace("w1", "s1", "u1");
        assert.equal(source.refunded, false);
        assert.equal(source.canReprocess, true);
    });

    it("applies retry state in batches without mutating source rows", () => {
        const sources = [
            {
                id: "s1",
                status: "FAILED" as const,
                metadata: { processingStage: "indexing" },
            },
            {
                id: "s2",
                status: "FAILED" as const,
                metadata: { processingStage: "made-up-stage" },
            },
        ] as any[];
        const result = applySourceRetryState(sources, new Set(["s2"]));

        assert.equal(result[0]?.refunded, false);
        assert.equal(result[0]?.canReprocess, true);
        assert.equal(result[0]?.processingStage, "indexing");
        assert.equal(result[1]?.refunded, true);
        assert.equal(result[1]?.canReprocess, false);
        assert.equal(result[1]?.processingStage, null);
        assert.equal(sources[0]?.refunded, undefined);
    });

    it("rejects a refunded terminal source without dispatching work", async () => {
        seed({ refunded: true });
        let dispatchCalls = 0;

        await assert.rejects(
            () =>
                reprocessSourceForWorkspace("w1", "s1", "u1", async () => {
                    dispatchCalls += 1;
                    return true;
                }),
            /refunded after a terminal failure/,
        );

        assert.equal(dispatchCalls, 0);
        assert.equal(state.sources.get("s1")?.status, "FAILED");
    });

    it("does not rewind a failed source when its job cannot be requeued", async () => {
        seed({ jobStatus: "DELIVERED" });
        let dispatchCalls = 0;

        await assert.rejects(
            () =>
                reprocessSourceForWorkspace("w1", "s1", "u1", async () => {
                    dispatchCalls += 1;
                    return true;
                }),
            /live or already completed processing job/,
        );

        assert.equal(state.sources.get("s1")?.status, "FAILED");
        assert.equal(state.sources.get("s1")?.metadata.processingError, "429 You have no credits remaining");
        assert.equal(dispatchCalls, 0);
    });

    it("requeues then rewinds a failed source exactly once per accepted retry", async () => {
        seed();
        const dispatched: string[] = [];

        const result = await reprocessSourceForWorkspace(
            "w1",
            "s1",
            "u1",
            async (key) => {
                dispatched.push(key);
                return true;
            },
        );

        assert.deepEqual(result, { reprocessed: true });
        assert.deepEqual(dispatched, ["source.process:s1"]);
        assert.equal(state.jobs.size, 1);
        assert.equal(state.jobs.get("source.process:s1")?.status, "PENDING");
        assert.equal(state.jobs.get("source.process:s1")?.attempts, 0);
        assert.equal(state.sources.get("s1")?.status, "PENDING");
        assert.equal(
            state.sources.get("s1")?.metadata.processingError,
            undefined,
        );
        assert.ok(state.sources.get("s1")?.metadata.retriedAt);
        assert.equal(
            state.sources.get("s1")?.metadata.processingStage,
            "queued",
        );
    });

    it("refunds a terminal website/PDF failure exactly once", async () => {
        seed({ type: "WEBSITE", charged: true });
        state.sources.set("s1", {
            ...state.sources.get("s1")!,
            status: "PROCESSING",
        });

        await markSourceFailed("s1", new Error("provider failed"), {});
        await markSourceFailed("s1", new Error("duplicate report"), {});

        const refunds = state.ledger.filter(
            (row) => row.idempotencyKey === "source-refund:s1",
        );
        assert.equal(refunds.length, 1);
        assert.equal(refunds[0]?.type, "REFUND");
        assert.equal(state.ledger.filter((row) => row.amount < 0).length, 1);
        assert.equal(state.sources.get("s1")?.status, "FAILED");
    });

    it("retries a failed PDF without a second charge", async () => {
        seed({ type: "PDF", jobStatus: "PENDING", charged: true });
        const chargeCount = () =>
            state.ledger.filter((row) => row.idempotencyKey === "source-charge:s1")
                .length;
        assert.equal(chargeCount(), 1);

        // A retryable worker failure keeps the charge; only a later explicit
        // retry rewinds the existing job.
        await markSourceFailed(
            "s1",
            new Error("temporary extraction failure"),
            {},
        );
        assert.equal(chargeCount(), 1);
        assert.equal(
            state.ledger.some((row) => row.idempotencyKey === "source-refund:s1"),
            false,
        );

        const dispatched: string[] = [];
        const result = await reprocessSourceForWorkspace(
            "w1",
            "s1",
            "u1",
            async (key) => {
                dispatched.push(key);
                return true;
            },
        );

        assert.deepEqual(result, { reprocessed: true });
        assert.deepEqual(dispatched, ["source.process:s1"]);
        assert.equal(chargeCount(), 1);
        assert.equal(state.sources.get("s1")?.status, "PENDING");
        assert.equal(state.sources.get("s1")?.metadata.processingStage, "queued");
    });
});

describe("source re-import lifecycle", () => {
    const websiteUrl = "https://en.wikipedia.org/wiki/Narendra_Modi";

    function reimportDeps(overrides: Row = {}) {
        return {
            getWorkspace: async () => ({}),
            scrape: async () => ({
                markdown: "Article text ".repeat(20),
                title: "Narendra Modi - Wikipedia",
                sourceUrl: websiteUrl,
            }),
            assertSafeUrl: async (url: string) => new URL(url),
            dispatch: async () => true,
            ...overrides,
        } as any;
    }

    it("reuses the source row and charges with fresh idempotency keys", async () => {
        seed({
            type: "WEBSITE",
            charged: true,
            refunded: true,
            url: websiteUrl,
            metadata: {
                websiteIdentity: websiteUrl,
                importedFrom: websiteUrl,
            },
        });
        const dispatched: string[] = [];
        const longMarkdown = "Long wikipedia text.".repeat(50_000);

        const result = await reimportWebsiteSourceForWorkspace(
            "w1",
            "s1",
            "u1",
            reimportDeps({
                scrape: async (url: string) => {
                    assert.equal(url, websiteUrl);
                    return {
                        markdown: longMarkdown,
                        title: "Narendra Modi - Wikipedia",
                        sourceUrl: websiteUrl,
                    };
                },
                dispatch: async (key: string) => {
                    dispatched.push(key);
                    return true;
                },
            }),
        );

        assert.deepEqual(result, { reprocessed: true, reimported: true });
        assert.equal(state.sources.size, 1);
        const source = state.sources.get("s1")!;
        assert.equal(source.status, "PENDING");
        assert.equal(source.content.length, longMarkdown.length);
        assert.match(
            source.metadata.chargeIdempotencyKey,
            /^source-charge:s1:reimport:/,
        );
        assert.match(
            source.metadata.refundIdempotencyKey,
            /^source-refund:s1:reimport:/,
        );
        assert.equal(source.metadata.processingError, undefined);
        assert.equal(source.metadata.refunded, undefined);
        assert.equal(state.jobs.get("source.process:s1")?.status, "PENDING");
        assert.equal(
            state.jobs.get("source.process:s1")?.payload.chargeIdempotencyKey,
            source.metadata.chargeIdempotencyKey,
        );
        assert.deepEqual(dispatched, ["source.process:s1"]);

        const charges = state.ledger.filter(
            (row) => row.type === "SOURCE_UPLOAD" && row.amount < 0,
        );
        assert.equal(charges.length, 2);
        assert.notEqual(charges[0]?.idempotencyKey, charges[1]?.idempotencyKey);
    });

    it("does not charge or scrape twice for a concurrent re-import", async () => {
        seed({
            type: "WEBSITE",
            charged: true,
            refunded: true,
            url: websiteUrl,
            metadata: { websiteIdentity: websiteUrl, importedFrom: websiteUrl },
        });
        let scrapeCalls = 0;
        let dispatchCalls = 0;
        const deps = reimportDeps({
            scrape: async () => {
                scrapeCalls += 1;
                return {
                    markdown: "Article text",
                    sourceUrl: websiteUrl,
                };
            },
            dispatch: async () => {
                dispatchCalls += 1;
                return true;
            },
        });

        await reimportWebsiteSourceForWorkspace("w1", "s1", "u1", deps);
        await assert.rejects(
            () => reimportWebsiteSourceForWorkspace("w1", "s1", "u1", deps),
            /already being processed/,
        );

        assert.equal(scrapeCalls, 1);
        assert.equal(dispatchCalls, 1);
        assert.equal(
            state.ledger.filter(
                (row) => row.type === "SOURCE_UPLOAD" && row.amount < 0,
            ).length,
            2,
        );
    });

    it("does not charge when the fresh scrape fails", async () => {
        seed({
            type: "WEBSITE",
            charged: true,
            refunded: true,
            url: websiteUrl,
            metadata: { websiteIdentity: websiteUrl, importedFrom: websiteUrl },
        });
        let dispatchCalls = 0;

        await assert.rejects(
            () =>
                reimportWebsiteSourceForWorkspace(
                    "w1",
                    "s1",
                    "u1",
                    reimportDeps({
                        scrape: async () => {
                            throw new Error("scrape provider failed");
                        },
                        dispatch: async () => {
                            dispatchCalls += 1;
                            return true;
                        },
                    }),
                ),
            /scrape provider failed/,
        );

        assert.equal(
            state.ledger.filter(
                (row) => row.type === "SOURCE_UPLOAD" && row.amount < 0,
            ).length,
            1,
        );
        assert.equal(dispatchCalls, 0);
        assert.equal(state.sources.get("s1")?.status, "FAILED");
    });

    it("refunds the fresh charge when the re-import cannot be queued", async () => {
        seed({
            type: "WEBSITE",
            charged: true,
            refunded: true,
            jobStatus: "DELIVERED",
            url: websiteUrl,
            metadata: { websiteIdentity: websiteUrl, importedFrom: websiteUrl },
        });
        let dispatchCalls = 0;

        await assert.rejects(
            () =>
                reimportWebsiteSourceForWorkspace(
                    "w1",
                    "s1",
                    "u1",
                    reimportDeps({
                        dispatch: async () => {
                            dispatchCalls += 1;
                            return true;
                        },
                    }),
                ),
            /could not be queued/,
        );

        const charges = state.ledger.filter(
            (row) => row.type === "SOURCE_UPLOAD" && row.amount < 0,
        );
        const refunds = state.ledger.filter((row) => row.type === "REFUND");
        assert.equal(charges.length, 2);
        assert.equal(refunds.length, 2);
        assert.equal(dispatchCalls, 0);
        assert.equal(state.sources.get("s1")?.status, "FAILED");
        assert.equal(
            state.sources.get("s1")?.metadata.processingErrorCode,
            "QUEUE_FAILED",
        );
    });

    it("blocks the ordinary retry for permanent provider failures", async () => {
        seed({
            metadata: {
                processingErrorCode: "AUTH",
                processingError: "Embedding credentials were rejected",
            },
        });
        let dispatchCalls = 0;
        const source = await getSourceForWorkspace("w1", "s1", "u1");
        assert.equal(source.canReprocess, false);

        await assert.rejects(
            () =>
                reprocessSourceForWorkspace("w1", "s1", "u1", async () => {
                    dispatchCalls += 1;
                    return true;
                }),
            /credentials/i,
        );
        assert.equal(dispatchCalls, 0);
    });
});

describe("embedding failure reporting", () => {
    it("never reflects provider billing detail", () => {
        const message = describeEmbeddingFailure(
            Object.assign(new Error("secret-billing-project-detail"), {
                code: "RATE_LIMIT",
                status: 429,
                retryAfterSeconds: 60,
            }),
        );

        assert.match(message, /rate limit/i);
        assert.equal(message.includes("secret-billing-project-detail"), false);
    });
});
