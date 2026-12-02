import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient } from "../generated/prisma/client.js";

/**
 * Real-PostgreSQL tests for explicit legacy recovery.
 *
 * Legacy conversations and artifacts stay viewable but are never silently
 * rebound. Recovery always creates a NEW record bound to exactly one READY
 * source, preserves the old row untouched, and is idempotent for repeated and
 * concurrent requests. These tests only run against a disposable
 * TEST_DATABASE_URL.
 */
describe("legacy recovery (integration)", () => {
    if (!process.env.TEST_DATABASE_URL) {
        it("requires TEST_DATABASE_URL", { skip: "TEST_DATABASE_URL not set" }, () => {});
        return;
    }

    const testUrl = process.env.TEST_DATABASE_URL;
    process.env.DATABASE_URL = testUrl;
    process.env.NODE_ENV = "test";
    // Never let a recovery dispatch reach Inngest or a live provider. The
    // fake store reports no queued job, so dispatch short-circuits before the
    // local artifact worker runs.
    for (const key of [
        "INNGEST_USE_CLOUD",
        "INNGEST_DEV",
        "INNGEST_EVENT_KEY",
        "INNGEST_SIGNING_KEY",
    ]) {
        delete process.env[key];
    }

    const pool = new Pool({ connectionString: testUrl });
    const db = new PrismaClient({ adapter: new PrismaPg(pool) });

    before(async () => {
        const outbox = await import("../lib/outbox.js");
        outbox.setOutboxStoreForTests({
            durableJob: {
                findUnique: async () => null,
            },
        } as never);
    });

    after(async () => {
        await db.$disconnect();
        await pool.end();
    });

    type Fixture = {
        userId: string;
        workspaceId: string;
        otherWorkspaceId: string;
        readySourceId: string;
        secondReadySourceId: string;
        processingSourceId: string;
        otherSourceId: string;
    };

    async function createFixture(): Promise<Fixture> {
        const fixture: Fixture = {
            userId: `lr-user-${randomUUID()}`,
            workspaceId: `lr-ws-${randomUUID()}`,
            otherWorkspaceId: `lr-other-ws-${randomUUID()}`,
            readySourceId: `lr-src-ready-${randomUUID()}`,
            secondReadySourceId: `lr-src-ready2-${randomUUID()}`,
            processingSourceId: `lr-src-processing-${randomUUID()}`,
            otherSourceId: `lr-src-other-${randomUUID()}`,
        };
        await db.user.create({
            data: {
                id: fixture.userId,
                name: "Legacy recovery test user",
                email: `${fixture.userId}@example.test`,
                credits: 100,
                plan: "PRO",
            },
        });
        await db.workspace.createMany({
            data: [
                {
                    id: fixture.workspaceId,
                    userId: fixture.userId,
                    title: "Legacy recovery workspace",
                },
                {
                    id: fixture.otherWorkspaceId,
                    userId: fixture.userId,
                    title: "Other recovery workspace",
                },
            ],
        });
        await db.source.createMany({
            data: [
                {
                    id: fixture.readySourceId,
                    workspaceId: fixture.workspaceId,
                    type: "TEXT",
                    title: "Ready source",
                    status: "READY",
                    content: "Grounding text used for recovery tests.",
                },
                {
                    id: fixture.secondReadySourceId,
                    workspaceId: fixture.workspaceId,
                    type: "TEXT",
                    title: "Second ready source",
                    status: "READY",
                    content: "A different grounding document.",
                },
                {
                    id: fixture.processingSourceId,
                    workspaceId: fixture.workspaceId,
                    type: "TEXT",
                    title: "Processing source",
                    status: "PROCESSING",
                },
                {
                    id: fixture.otherSourceId,
                    workspaceId: fixture.otherWorkspaceId,
                    type: "TEXT",
                    title: "Other workspace source",
                    status: "READY",
                    content: "A source from a different workspace.",
                },
            ],
        });
        return fixture;
    }

    async function cleanup(fixture: Fixture): Promise<void> {
        const artifacts = await db.learningArtifact.findMany({
            where: {
                workspaceId: {
                    in: [fixture.workspaceId, fixture.otherWorkspaceId],
                },
            },
            select: { id: true },
        });
        await db.durableJob.deleteMany({
            where: {
                key: {
                    in: artifacts.map(
                        (artifact) => `artifact-generate:${artifact.id}`,
                    ),
                },
            },
        });
        // User deletion cascades workspaces, sources, conversations, messages,
        // artifacts and credit transactions.
        await db.user.deleteMany({ where: { id: fixture.userId } });
    }

    async function createLegacyConversation(
        fixture: Fixture,
        input: { title?: string; questions?: string[] } = {},
    ): Promise<string> {
        const conversationId = `lr-conv-${randomUUID()}`;
        const questions = input.questions ?? ["What does the document say?"];
        await db.conversation.create({
            data: {
                id: conversationId,
                workspaceId: fixture.workspaceId,
                title: input.title ?? "Legacy conversation",
            },
        });
        for (const question of questions) {
            await db.message.create({
                data: {
                    conversationId,
                    role: "USER",
                    content: question,
                },
            });
            await db.message.create({
                data: {
                    conversationId,
                    role: "ASSISTANT",
                    content: `Answer to: ${question}`,
                    citations: [
                        {
                            sourceId: "legacy-source",
                            sourceTitle: "Legacy document",
                            sourceType: "TEXT",
                        },
                    ],
                },
            });
        }
        return conversationId;
    }

    async function createLegacyArtifact(
        fixture: Fixture,
        input: {
            title?: string;
            sourceIds?: string[];
            status?: "PENDING" | "READY" | "FAILED";
            content?: unknown;
            metadata?: unknown;
            refundedAt?: Date | null;
        } = {},
    ): Promise<string> {
        const artifactId = `lr-art-${randomUUID()}`;
        await db.learningArtifact.create({
            data: {
                id: artifactId,
                workspaceId: fixture.workspaceId,
                type: "SUMMARY",
                title: input.title ?? "Legacy artifact",
                sourceIds: input.sourceIds ?? [],
                status: input.status ?? "PENDING",
                content: (input.content ?? null) as never,
                metadata: (input.metadata ?? null) as never,
                refundedAt: input.refundedAt ?? null,
            },
        });
        return artifactId;
    }

    it("lists legacy conversations and serves their messages read-only", async () => {
        const chat = await import("../services/chat.services.js");
        const fixture = await createFixture();
        try {
            const legacyId = await createLegacyConversation(fixture, {
                title: "Visible legacy chat",
                questions: ["First question", "Second question"],
            });
            const boundId = `lr-bound-${randomUUID()}`;
            await db.conversation.create({
                data: {
                    id: boundId,
                    workspaceId: fixture.workspaceId,
                    sourceId: fixture.readySourceId,
                    title: "Bound chat",
                },
            });

            const legacy = await chat.listLegacyConversationsForWorkspace(
                fixture.workspaceId,
                fixture.userId,
            );
            assert.deepEqual(
                legacy.map((conversation) => conversation.id),
                [legacyId],
            );

            const messages =
                await chat.getLegacyConversationMessagesForWorkspace(
                    fixture.workspaceId,
                    legacyId,
                    fixture.userId,
                );
            assert.equal(messages.length, 4);
            assert.ok(
                messages.some(
                    (message) =>
                        message.role === "ASSISTANT" &&
                        Array.isArray(message.citations),
                ),
            );

            await assert.rejects(
                chat.getLegacyConversationMessagesForWorkspace(
                    fixture.workspaceId,
                    boundId,
                    fixture.userId,
                ),
                /Legacy conversation not found/,
            );
        } finally {
            await cleanup(fixture);
        }
    });

    it("recovers a legacy conversation into a new source-bound conversation without copying assistant evidence", async () => {
        const chat = await import("../services/chat.services.js");
        const fixture = await createFixture();
        try {
            const legacyId = await createLegacyConversation(fixture, {
                title: "Recover me",
                questions: ["Question one", "Question two"],
            });

            const recovered = await chat.recoverConversationForWorkspace(
                fixture.workspaceId,
                legacyId,
                fixture.userId,
                fixture.readySourceId,
                true,
            );

            assert.notEqual(recovered.id, legacyId);
            assert.equal(recovered.sourceId, fixture.readySourceId);
            assert.equal(recovered.recoveredFromConversationId, legacyId);
            assert.equal(recovered.title, "Recover me");

            const copied = await db.message.findMany({
                where: { conversationId: recovered.id },
                orderBy: { createdAt: "asc" },
            });
            assert.deepEqual(
                copied.map((message) => [message.role, message.content]),
                [
                    ["USER", "Question one"],
                    ["USER", "Question two"],
                ],
            );
            assert.ok(copied.every((message) => message.citations === null));

            // The legacy conversation is untouched and still listed as legacy.
            const legacyRow = await db.conversation.findUniqueOrThrow({
                where: { id: legacyId },
            });
            assert.equal(legacyRow.sourceId, null);
            assert.equal(legacyRow.title, "Recover me");
            assert.equal(
                await db.message.count({ where: { conversationId: legacyId } }),
                4,
            );
            const legacy = await chat.listLegacyConversationsForWorkspace(
                fixture.workspaceId,
                fixture.userId,
            );
            assert.deepEqual(
                legacy.map((conversation) => conversation.id),
                [legacyId],
            );

            // Repeated recovery returns the same new conversation.
            const again = await chat.recoverConversationForWorkspace(
                fixture.workspaceId,
                legacyId,
                fixture.userId,
                fixture.readySourceId,
                true,
            );
            assert.equal(again.id, recovered.id);
            assert.equal(
                await db.message.count({
                    where: { conversationId: recovered.id },
                }),
                2,
            );

            await assert.rejects(
                chat.recoverConversationForWorkspace(
                    fixture.workspaceId,
                    legacyId,
                    fixture.userId,
                    fixture.secondReadySourceId,
                    true,
                ),
                /already recovered to a different source/,
            );
        } finally {
            await cleanup(fixture);
        }
    });

    it("copies no messages when user-message copying is not requested", async () => {
        const chat = await import("../services/chat.services.js");
        const fixture = await createFixture();
        try {
            const legacyId = await createLegacyConversation(fixture);
            const recovered = await chat.recoverConversationForWorkspace(
                fixture.workspaceId,
                legacyId,
                fixture.userId,
                fixture.readySourceId,
                false,
            );
            assert.equal(
                await db.message.count({
                    where: { conversationId: recovered.id },
                }),
                0,
            );
            assert.equal(
                await db.message.count({ where: { conversationId: legacyId } }),
                2,
            );
        } finally {
            await cleanup(fixture);
        }
    });

    it("serializes concurrent conversation recovery into one new conversation", async () => {
        const chat = await import("../services/chat.services.js");
        const fixture = await createFixture();
        try {
            const legacyId = await createLegacyConversation(fixture, {
                questions: ["Concurrent question"],
            });
            const results = await Promise.all(
                Array.from({ length: 3 }, () =>
                    chat.recoverConversationForWorkspace(
                        fixture.workspaceId,
                        legacyId,
                        fixture.userId,
                        fixture.readySourceId,
                        true,
                    ),
                ),
            );
            const ids = new Set(results.map((conversation) => conversation.id));
            assert.equal(ids.size, 1);
            assert.equal(
                await db.conversation.count({
                    where: { recoveredFromConversationId: legacyId },
                }),
                1,
            );
            assert.equal(
                await db.message.count({
                    where: { conversationId: results[0].id },
                }),
                1,
            );
        } finally {
            await cleanup(fixture);
        }
    });

    it("rejects recovery to a source that is not READY or not in the workspace", async () => {
        const chat = await import("../services/chat.services.js");
        const fixture = await createFixture();
        try {
            const legacyId = await createLegacyConversation(fixture);

            await assert.rejects(
                chat.recoverConversationForWorkspace(
                    fixture.workspaceId,
                    legacyId,
                    fixture.userId,
                    fixture.processingSourceId,
                    false,
                ),
                /not ready yet/,
            );
            await assert.rejects(
                chat.recoverConversationForWorkspace(
                    fixture.workspaceId,
                    legacyId,
                    fixture.userId,
                    fixture.otherSourceId,
                    false,
                ),
                /not available in this workspace/,
            );
            await assert.rejects(
                chat.recoverConversationForWorkspace(
                    fixture.workspaceId,
                    legacyId,
                    fixture.userId,
                    [fixture.readySourceId],
                    false,
                ),
                /Select exactly one source/,
            );

            assert.equal(
                await db.conversation.count({
                    where: { recoveredFromConversationId: legacyId },
                }),
                0,
            );
        } finally {
            await cleanup(fixture);
        }
    });

    it("lists only artifacts whose stored binding cannot safely regenerate", async () => {
        const artifacts = await import("../services/artifact.services.js");
        const fixture = await createFixture();
        try {
            const legacyId = await createLegacyArtifact(fixture, {
                title: "Zero-source legacy artifact",
            });
            const nonReadyId = await createLegacyArtifact(fixture, {
                title: "Non-ready source artifact",
                sourceIds: [fixture.processingSourceId],
            });
            const readyId = await createLegacyArtifact(fixture, {
                title: "Ready source artifact",
                sourceIds: [fixture.readySourceId],
            });

            const listed =
                await artifacts.listLegacyArtifactsForWorkspace(
                    fixture.workspaceId,
                    fixture.userId,
                );
            const ids = listed.map((artifact) => artifact.id).sort();
            assert.deepEqual(ids, [legacyId, nonReadyId].sort());
            assert.ok(!ids.includes(readyId));
        } finally {
            await cleanup(fixture);
        }
    });

    it("recovers a legacy artifact into a new charged artifact without copying content or citations", async () => {
        const artifacts = await import("../services/artifact.services.js");
        const usage = await import("../services/usage.services.js");
        const fixture = await createFixture();
        try {
            const legacyId = await createLegacyArtifact(fixture, {
                title: "Recover this summary",
                sourceIds: [],
                content: { markdown: "Legacy content that must not be copied" },
                metadata: {
                    citations: [
                        {
                            sourceId: "legacy-source",
                            sourceTitle: "Legacy document",
                        },
                    ],
                },
            });

            const recovered =
                await artifacts.recoverArtifactForWorkspace(
                    fixture.workspaceId,
                    legacyId,
                    fixture.userId,
                    fixture.readySourceId,
                );

            assert.notEqual(recovered.id, legacyId);
            assert.deepEqual(recovered.sourceIds, [fixture.readySourceId]);
            assert.equal(recovered.recoveredFromArtifactId, legacyId);
            assert.equal(recovered.title, "Recover this summary");
            assert.equal(recovered.status, "PENDING");
            assert.equal(recovered.content, null);
            assert.equal(recovered.metadata, null);

            const charge = usage.getArtifactCharge("SUMMARY");
            const chargeRow = await db.creditTransaction.findUniqueOrThrow({
                where: {
                    idempotencyKey: `artifact-charge:${recovered.id}`,
                },
            });
            assert.equal(chargeRow.amount, -charge.cost);
            assert.equal(chargeRow.userId, fixture.userId);

            const job = await db.durableJob.findUniqueOrThrow({
                where: { key: `artifact-generate:${recovered.id}` },
            });
            assert.equal(job.type, "artifact.generate");
            assert.equal(job.status, "PENDING");

            const user = await db.user.findUniqueOrThrow({
                where: { id: fixture.userId },
            });
            assert.equal(user.totalArtifactsCreated, 1);

            // The old artifact is preserved byte-for-byte.
            const legacyRow = await db.learningArtifact.findUniqueOrThrow({
                where: { id: legacyId },
            });
            assert.deepEqual(legacyRow.sourceIds, []);
            assert.equal(legacyRow.status, "PENDING");
            assert.deepEqual(legacyRow.content, {
                markdown: "Legacy content that must not be copied",
            });
            assert.deepEqual(legacyRow.metadata, {
                citations: [
                    {
                        sourceId: "legacy-source",
                        sourceTitle: "Legacy document",
                    },
                ],
            });
            assert.equal(legacyRow.recoveredFromArtifactId, null);

            // Repeated recovery returns the same artifact without a new charge
            // or a second durable job.
            const again = await artifacts.recoverArtifactForWorkspace(
                fixture.workspaceId,
                legacyId,
                fixture.userId,
                fixture.readySourceId,
            );
            assert.equal(again.id, recovered.id);
            assert.equal(
                await db.creditTransaction.count({
                    where: {
                        idempotencyKey: `artifact-charge:${recovered.id}`,
                    },
                }),
                1,
            );
            assert.equal(
                await db.durableJob.count({
                    where: { key: `artifact-generate:${recovered.id}` },
                }),
                1,
            );
            assert.equal(
                (
                    await db.user.findUniqueOrThrow({
                        where: { id: fixture.userId },
                    })
                ).totalArtifactsCreated,
                1,
            );

            await assert.rejects(
                artifacts.recoverArtifactForWorkspace(
                    fixture.workspaceId,
                    legacyId,
                    fixture.userId,
                    fixture.secondReadySourceId,
                ),
                /already recovered to a different source/,
            );
        } finally {
            await cleanup(fixture);
        }
    });

    it("serializes concurrent artifact recovery into one charge and one job", async () => {
        const artifacts = await import("../services/artifact.services.js");
        const usage = await import("../services/usage.services.js");
        const fixture = await createFixture();
        try {
            const legacyId = await createLegacyArtifact(fixture, {
                title: "Concurrent artifact",
                sourceIds: [],
            });

            const results = await Promise.all(
                Array.from({ length: 3 }, () =>
                    artifacts.recoverArtifactForWorkspace(
                        fixture.workspaceId,
                        legacyId,
                        fixture.userId,
                        fixture.readySourceId,
                    ),
                ),
            );
            const ids = new Set(results.map((artifact) => artifact.id));
            assert.equal(ids.size, 1);
            const recoveredId = results[0].id;

            assert.equal(
                await db.learningArtifact.count({
                    where: { recoveredFromArtifactId: legacyId },
                }),
                1,
            );
            assert.equal(
                await db.creditTransaction.count({
                    where: {
                        idempotencyKey: `artifact-charge:${recoveredId}`,
                    },
                }),
                1,
            );
            assert.equal(
                await db.durableJob.count({
                    where: { key: `artifact-generate:${recoveredId}` },
                }),
                1,
            );
            const charge = usage.getArtifactCharge("SUMMARY");
            const user = await db.user.findUniqueOrThrow({
                where: { id: fixture.userId },
            });
            assert.equal(user.totalArtifactsCreated, 1);
            assert.equal(
                user.credits + user.dailyCredits,
                200 - charge.cost,
            );
        } finally {
            await cleanup(fixture);
        }
    });

    it("rejects recovery for an artifact that is already safely bound", async () => {
        const artifacts = await import("../services/artifact.services.js");
        const fixture = await createFixture();
        try {
            const artifactId = await createLegacyArtifact(fixture, {
                title: "Already bound",
                sourceIds: [fixture.readySourceId],
            });

            await assert.rejects(
                artifacts.recoverArtifactForWorkspace(
                    fixture.workspaceId,
                    artifactId,
                    fixture.userId,
                    fixture.secondReadySourceId,
                ),
                /already has one READY source/,
            );
            assert.equal(
                await db.learningArtifact.count({
                    where: { recoveredFromArtifactId: artifactId },
                }),
                0,
            );
        } finally {
            await cleanup(fixture);
        }
    });

    it("rejects recovery to a source that is not READY or not in the workspace", async () => {
        const artifacts = await import("../services/artifact.services.js");
        const fixture = await createFixture();
        try {
            const artifactId = await createLegacyArtifact(fixture, {
                sourceIds: [],
            });

            await assert.rejects(
                artifacts.recoverArtifactForWorkspace(
                    fixture.workspaceId,
                    artifactId,
                    fixture.userId,
                    fixture.processingSourceId,
                ),
                /not ready yet/,
            );
            await assert.rejects(
                artifacts.recoverArtifactForWorkspace(
                    fixture.workspaceId,
                    artifactId,
                    fixture.userId,
                    fixture.otherSourceId,
                ),
                /not available in this workspace/,
            );
            assert.equal(
                await db.learningArtifact.count({
                    where: { recoveredFromArtifactId: artifactId },
                }),
                0,
            );
        } finally {
            await cleanup(fixture);
        }
    });

    it("blocks retry of legacy artifacts until they are recovered", async () => {
        const artifacts = await import("../services/artifact.services.js");
        const fixture = await createFixture();
        try {
            const zeroSourceId = await createLegacyArtifact(fixture, {
                title: "Zero source failure",
                sourceIds: [],
                status: "FAILED",
            });
            const nonReadyId = await createLegacyArtifact(fixture, {
                title: "Non-ready failure",
                sourceIds: [fixture.processingSourceId],
                status: "FAILED",
            });

            await assert.rejects(
                artifacts.retryArtifactForWorkspace(
                    fixture.workspaceId,
                    zeroSourceId,
                    fixture.userId,
                ),
                /not bound to exactly one source/,
            );
            await assert.rejects(
                artifacts.retryArtifactForWorkspace(
                    fixture.workspaceId,
                    nonReadyId,
                    fixture.userId,
                ),
                /not bound to a READY source/,
            );

            assert.equal(
                (
                    await db.learningArtifact.findUniqueOrThrow({
                        where: { id: zeroSourceId },
                    })
                ).status,
                "FAILED",
            );
            assert.equal(
                (
                    await db.learningArtifact.findUniqueOrThrow({
                        where: { id: nonReadyId },
                    })
                ).status,
                "FAILED",
            );
        } finally {
            await cleanup(fixture);
        }
    });
});
