import { randomUUID } from "node:crypto";
import type { Prisma } from "../generated/prisma/client.js";
import prisma from "../lib/db.js";
import {
    dispatchDurableJob,
    insertDurableJob,
    isDurableJobTerminal,
    logDurableJobError,
    markDurableJobDelivered,
    releaseDurableJob,
    requeueDurableJob,
    withDurableJobHeartbeat,
} from "../lib/outbox.js";
import {
    deleteArtifactRecord,
    findStaleArtifactIdsForWorkspace,
    findArtifactById,
    findArtifactByIdAndWorkspaceId,
    findArtifactByRecoveredFromId,
    findArtifactsByWorkspaceId,
    createArtifactRecord,
    claimArtifactForProcessing,
    completeArtifactProcessing,
    markArtifactFailedIfEligible,
    markArtifactPendingForRetry,
    renewArtifactLease,
    artifactSelect,
    type ArtifactRecord,
} from "../repository/artifact.repository.js";
import { findSourceByIdAndWorkspaceId } from "../repository/source.repository.js";
import { NotFoundError, ValidationError } from "../types/app-error.js";
import { logger } from "../lib/logger.js";
import { acquireTransactionLock } from "../lib/postgres-lock.js";
import {
    assertSingleStoredSourceId,
    resolveSingleSourceScope,
} from "../lib/rag/source-scope.js";
import {
    gatherSourceContext,
    generateArtifactContent,
} from "./artifact-generation.services.js";
import { getWorkspaceByIdForUser } from "./workspace.services.js";
import {
    assertCanCreateArtifact,
    assertCanCreateArtifactType,
    assertQuotaInTransaction,
    consumeArtifactQuotaInTransaction,
    getArtifactCharge,
} from "./usage.services.js";
import {
    debitCreditsInTransaction,
    refundChargeInTransaction,
} from "./credit.services.js";

import { generateArtifactTitle } from "../lib/gemini.js";
import type { CreateArtifactInput } from "../validators/artifact.validator.js";

const ARTIFACT_LEASE_MS = 15 * 60 * 1000;

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

/** Maps legacy DB enum values to the types the API and client expect. */
function normalizeArtifactRecord(artifact: ArtifactRecord): ArtifactRecord {
    if (artifact.type !== "DIAGRAM") {
        return artifact;
    }
    return { ...artifact, type: "MINDMAP" };
}

/** Trimmed, de-duplicated stored source ids without trusting legacy arrays. */
function storedSourceIds(artifact: Pick<ArtifactRecord, "sourceIds">): string[] {
    return [
        ...new Set(
            (artifact.sourceIds ?? [])
                .map((sourceId) => sourceId.trim())
                .filter((sourceId) => sourceId.length > 0),
        ),
    ];
}

/**
 * Classifies artifacts by whether their stored binding can still regenerate
 * safely: exactly one id that still exists in this workspace and is READY.
 * Anything else is legacy/recoverable and must not fall through to a workspace
 * wide generation.
 */
async function classifyArtifactBindings(
    workspaceId: string,
    artifacts: ArtifactRecord[],
): Promise<
    Array<{
        artifact: ArtifactRecord;
        recoveryRequired: boolean;
        storedSourceId: string | null;
    }>
> {
    const candidateIds = [
        ...new Set(artifacts.flatMap((artifact) => storedSourceIds(artifact))),
    ];
    const readyIds = new Set(
        candidateIds.length === 0
            ? []
            : (
                  await prisma.source.findMany({
                      where: {
                          workspaceId,
                          id: { in: candidateIds },
                          status: "READY",
                      },
                      select: { id: true },
                  })
              ).map((source) => source.id),
    );

    return artifacts.map((artifact) => {
        const ids = storedSourceIds(artifact);
        const storedSourceId = ids.length === 1 ? ids[0] : null;
        return {
            artifact: normalizeArtifactRecord(artifact),
            storedSourceId,
            recoveryRequired:
                storedSourceId === null || !readyIds.has(storedSourceId),
        };
    });
}

/**
 * Regeneration is allowed only when the stored binding is exactly one source
 * that still belongs to this workspace and is READY. Legacy rows must recover
 * into a new artifact instead of silently widening or reusing a stale scope.
 */
async function assertArtifactSourceReady(
    workspaceId: string,
    sourceIds: readonly string[] | null | undefined,
) {
    const sourceId = assertSingleStoredSourceId(sourceIds);
    const source = await findSourceByIdAndWorkspaceId(sourceId, workspaceId);
    if (!source || source.status !== "READY") {
        throw new ValidationError(
            "This artifact is not bound to a READY source. Recover it with one ready source before regenerating.",
        );
    }
    return source;
}

/**
 * Lists all learning artifacts in a workspace.
 *
 * @param workspaceId - Workspace to list artifacts from
 * @param userId - Authenticated user's id
 * @returns Artifact records ordered by creation time
 *
 */
export async function listArtifactsForWorkspace(
    workspaceId: string,
    userId: string,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);
    const staleArtifactIds =
        await findStaleArtifactIdsForWorkspace(workspaceId);
    for (const staleArtifactId of staleArtifactIds) {
        await markArtifactFailed(
            staleArtifactId,
            "Generation timed out or was interrupted. Try generating again.",
        );
    }
    const artifacts = await findArtifactsByWorkspaceId(workspaceId);
    return artifacts.map(normalizeArtifactRecord);
}

/**
 * Lists artifacts whose stored source binding cannot safely regenerate:
 * zero/multiple ids, missing sources, or a source that is not READY. They stay
 * viewable, but must go through explicit recovery to get a new artifact.
 */
export async function listLegacyArtifactsForWorkspace(
    workspaceId: string,
    userId: string,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);
    const artifacts = await findArtifactsByWorkspaceId(workspaceId);
    const classified = await classifyArtifactBindings(
        workspaceId,
        artifacts,
    );
    return classified
        .filter((entry) => entry.recoveryRequired)
        .map((entry) => entry.artifact);
}

/**
 * Persists a FAILED status and error message only when the compare-and-swap
 * transition succeeds. A READY artifact and a refunded artifact are never
 * touched again, so repeated failure reports cannot double-refund.
 */
export async function markArtifactFailed(
    artifactId: string,
    message: string,
    leaseToken: string | null = null,
) {
    // Compensation is strictly terminal: a job that will be retried must keep
    // its charge. The durable outbox refunds exactly once when it reaches DEAD.
    const terminal = await isDurableJobTerminal(`artifact-generate:${artifactId}`);
    await prisma.$transaction(async (tx) => {
        const artifact = await tx.learningArtifact.findUnique({
            where: { id: artifactId },
            select: {
                workspaceId: true,
                status: true,
                refundedAt: true,
                metadata: true,
            },
        });

        // A READY artifact must never be refunded; an already-refunded one is a retry.
        if (!artifact || artifact.status === "READY") return;

        const previousMetadata = asRecord(artifact.metadata);
        const transitioned = await markArtifactFailedIfEligible(
            artifactId,
            leaseToken,
            message,
            {
                tx,
                metadata: { ...previousMetadata, processingError: message },
                refundedAt: artifact.refundedAt ?? null,
            },
        );
        if (!transitioned || artifact.refundedAt) return;
        if (!terminal) return;

        const workspace = await tx.workspace.findUnique({
            where: { id: artifact.workspaceId },
            select: { userId: true },
        });

        // Only refund when a ledger row proves this specific artifact was
        // debited. Historical unmarked charges are intentionally left alone.
        if (!workspace?.userId) return;
        const refunded = await refundChargeInTransaction(tx, {
            chargeIdempotencyKey: `artifact-charge:${artifactId}`,
            refundIdempotencyKey: `artifact-refund:${artifactId}`,
            expectedUserId: workspace.userId,
            reason: message,
        });
        if (refunded) {
            await tx.learningArtifact.updateMany({
                where: { id: artifactId, status: "FAILED" as const },
                data: { refundedAt: new Date() },
            });
        }
    });
}

/**
 * Loads a single artifact after verifying workspace ownership.
 */
export async function getArtifactForWorkspace(
    workspaceId: string,
    artifactId: string,
    userId: string,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);

    const artifact = await findArtifactByIdAndWorkspaceId(
        artifactId,
        workspaceId,
    );

    if (!artifact) {
        throw new NotFoundError("Artifact not found");
    }

    return normalizeArtifactRecord(artifact);
}

/**
 * Recovers a legacy artifact into a NEW artifact bound to exactly one READY
 * source. The old artifact is preserved untouched, no content or citations are
 * copied, and generation reuses the existing billing/outbox creation path.
 *
 * The unique `recoveredFromArtifactId` link makes repeated and concurrent
 * recovery requests return the same new artifact without a second charge.
 */
export async function recoverArtifactForWorkspace(
    workspaceId: string,
    artifactId: string,
    userId: string,
    requestedSourceId: unknown,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);
    const source = await resolveSingleSourceScope(
        workspaceId,
        requestedSourceId,
    );

    const artifact = await findArtifactByIdAndWorkspaceId(
        artifactId,
        workspaceId,
    );
    if (!artifact) {
        throw new NotFoundError("Artifact not found");
    }

    const existing = await findArtifactByRecoveredFromId(artifactId);
    if (existing) {
        const existingIds = storedSourceIds(existing);
        if (existingIds.length !== 1 || existingIds[0] !== source.id) {
            throw new ValidationError(
                "This artifact was already recovered to a different source.",
            );
        }
        return normalizeArtifactRecord(existing);
    }

    const [classification] = await classifyArtifactBindings(workspaceId, [
        artifact,
    ]);
    if (!classification.recoveryRequired) {
        throw new ValidationError(
            "This artifact already has one READY source. Retry it or create a new artifact instead.",
        );
    }

    await assertCanCreateArtifact(userId, artifact.type);
    const type = artifact.type === "DIAGRAM" ? "MINDMAP" : artifact.type;
    await assertCanCreateArtifactType(userId, type);

    const context = await gatherSourceContext(workspaceId, source.id);
    const title =
        artifact.title.trim() ||
        (await generateArtifactTitle(type, context.text));

    const newArtifactId = randomUUID();
    const chargeIdempotencyKey = `artifact-charge:${newArtifactId}`;
    const jobKey = `artifact-generate:${newArtifactId}`;

    const result = await prisma.$transaction(async (tx) => {
        await acquireTransactionLock(tx, "artifact-recovery", artifactId);

        // Another request may have completed recovery while this one gathered
        // context. Return its artifact instead of creating/charging a second.
        const alreadyRecovered = await tx.learningArtifact.findUnique({
            where: { recoveredFromArtifactId: artifactId },
            select: artifactSelect,
        });
        if (alreadyRecovered) {
            const alreadyRecoveredIds = storedSourceIds(alreadyRecovered);
            if (
                alreadyRecoveredIds.length !== 1 ||
                alreadyRecoveredIds[0] !== source.id
            ) {
                throw new ValidationError(
                    "This artifact was already recovered to a different source.",
                );
            }
            return { artifact: alreadyRecovered, created: false };
        }

        const created = await insertArtifactCreationInTransaction(tx, {
            artifactId: newArtifactId,
            workspaceId,
            userId,
            type,
            title,
            sourceIds: [source.id],
            chargeIdempotencyKey,
            jobKey,
            recoveredFromArtifactId: artifactId,
        });
        return { artifact: created, created: true };
    });

    if (result.created) {
        void dispatchDurableJob(jobKey).catch((error) => {
            logDurableJobError(jobKey, error);
        });
    }

    return normalizeArtifactRecord(result.artifact);
}

export interface ArtifactCreationTxInput {
    artifactId: string;
    workspaceId: string;
    userId: string;
    type: CreateArtifactInput["type"];
    title: string;
    sourceIds: string[];
    chargeIdempotencyKey: string;
    jobKey: string;
    recoveredFromArtifactId?: string;
}

/**
 * The atomic artifact creation unit of work: row + debit + quota consumption +
 * outbox job. Exported so failure windows can be tested with a fake tx.
 */
export async function insertArtifactCreationInTransaction(
    tx: Prisma.TransactionClient,
    input: ArtifactCreationTxInput,
): Promise<ArtifactRecord> {
    await assertQuotaInTransaction(tx, input.userId, "artifacts");

    const artifact = await createArtifactRecord(
        {
            id: input.artifactId,
            workspaceId: input.workspaceId,
            type: input.type,
            title: input.title,
            sourceIds: input.sourceIds,
            recoveredFromArtifactId: input.recoveredFromArtifactId,
            status: "PENDING",
        },
        tx,
    );

    const charge = getArtifactCharge(input.type);
    await debitCreditsInTransaction(tx, {
        userId: input.userId,
        amount: charge.cost,
        type: charge.type,
        description: charge.description,
        metadata: { artifactId: input.artifactId },
        idempotencyKey: input.chargeIdempotencyKey,
    });

    await consumeArtifactQuotaInTransaction(tx, input.userId);

    await insertDurableJob(tx, {
        key: input.jobKey,
        type: "artifact.generate",
        payload: {
            artifactId: input.artifactId,
            workspaceId: input.workspaceId,
            chargeIdempotencyKey: input.chargeIdempotencyKey,
            type: input.type,
        },
    });

    return artifact;
}

/**
 * Creates a pending artifact and durably enqueues background generation.
 *
 * The expensive preparation happens before charging; the row, ledger entry,
 * lifetime counter and outbox job commit together, so an enqueue failure never
 * leaves a charged artifact with no way to be generated or refunded.
 */
export async function createArtifactForWorkspace(
    workspaceId: string,
    userId: string,
    input: CreateArtifactInput,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);
    await assertCanCreateArtifact(userId, input.type);
    await assertCanCreateArtifactType(userId, input.type);

    const context = await gatherSourceContext(workspaceId, input.sourceId);

    const title =
        input.title?.trim() ||
        (await generateArtifactTitle(input.type, context.text));

    const artifactId = randomUUID();
    const chargeIdempotencyKey = `artifact-charge:${artifactId}`;
    const jobKey = `artifact-generate:${artifactId}`;

    const artifact = await prisma.$transaction((tx) =>
        insertArtifactCreationInTransaction(tx, {
            artifactId,
            workspaceId,
            userId,
            type: input.type,
            title,
            sourceIds: [context.sourceId],
            chargeIdempotencyKey,
            jobKey,
        }),
    );

    // Never await dispatch in the request path; the outbox row is durable.
    void dispatchDurableJob(jobKey).catch((error) => {
        logDurableJobError(jobKey, error);
    });

    return artifact;
}

/**
 * Deletes an artifact from the workspace.
 */
export async function deleteArtifactForWorkspace(
    workspaceId: string,
    artifactId: string,
    userId: string,
) {
    await getArtifactForWorkspace(workspaceId, artifactId, userId);
    await deleteArtifactRecord(artifactId);
}

/**
 * Re-queues generation for a failed artifact without consuming usage quota or
 * charging again.
 */
export async function retryArtifactForWorkspace(
    workspaceId: string,
    artifactId: string,
    userId: string,
) {
    const artifact = await getArtifactForWorkspace(
        workspaceId,
        artifactId,
        userId,
    );

    if (artifact.status !== "FAILED") {
        throw new ValidationError("Only failed artifacts can be retried");
    }
    // A terminal failure was already compensated. Reusing the original charge
    // key would let a refunded artifact be regenerated for free. This is
    // checked first so the specific refund guidance wins over source binding.
    if (artifact.refundedAt) {
        throw new ValidationError(
            "This artifact was refunded after a terminal failure. Create a new artifact instead.",
        );
    }
    // Legacy rows with zero, multiple, missing or non-ready sources are not
    // silently narrowed. They must be recovered into a new artifact first.
    await assertArtifactSourceReady(workspaceId, artifact.sourceIds);

    const transitioned = await markArtifactPendingForRetry(artifactId);
    if (!transitioned) {
        throw new ValidationError("Artifact changed state; retry is not allowed");
    }

    const jobKey = `artifact-generate:${artifactId}`;
    const requeued = await requeueDurableJob(jobKey, {
        key: jobKey,
        type: "artifact.generate",
        payload: {
            artifactId,
            workspaceId,
            chargeIdempotencyKey: `artifact-charge:${artifactId}`,
            type: artifact.type,
        },
    });
    if (!requeued) {
        throw new ValidationError(
            "This artifact has a live or already completed generation job and cannot be retried.",
        );
    }
    void dispatchDurableJob(jobKey).catch((error) => {
        logDurableJobError(jobKey, error);
    });

    const updated = await findArtifactByIdAndWorkspaceId(
        artifactId,
        workspaceId,
    );

    if (!updated) {
        throw new NotFoundError("Artifact not found");
    }

    return normalizeArtifactRecord(updated);
}

/**
 * Runs the full artifact generation pipeline (used by Inngest workers and the
 * local outbox fallback). A lease guarantees only one worker can generate a
 * given artifact at a time.
 */
export async function processArtifactById(
    artifactId: string,
    jobKey?: string,
    jobLeaseToken?: string,
) {
    // The job heartbeat covers the whole execution, including the initial
    // lookup and artifact claim. Otherwise a long claim/recovery race could
    // expire the job lease before the generation work even starts.
    return withDurableJobHeartbeat(jobKey, jobLeaseToken, async () => {
        const artifact = await findArtifactById(artifactId);
        if (!artifact) {
            const error = new Error("Artifact not found");
            if (jobKey) await releaseDurableJob(jobKey, error, jobLeaseToken);
            throw error;
        }

        if (artifact.status === "READY") {
            if (jobKey) await markDurableJobDelivered(jobKey, jobLeaseToken);
            return artifact;
        }

        const leaseToken = randomUUID();
        const claimed = await claimArtifactForProcessing(
            artifactId,
            leaseToken,
            ARTIFACT_LEASE_MS,
        );
        if (!claimed) {
            // Another worker owns a live lease. Leave the job in its current
            // state so the active holder can report completion; marking it
            // DELIVERED here would silently lose an in-flight job.
            return (await findArtifactById(artifactId)) ?? artifact;
        }

        const artifactType =
            artifact.type === "DIAGRAM" ? "MINDMAP" : artifact.type;

        try {
            const sourceId = assertSingleStoredSourceId(artifact.sourceIds);
            const context = await gatherSourceContext(
                artifact.workspaceId,
                sourceId,
            );

            // Long-running generation must keep both leases alive; otherwise a
            // recovery sweep could hand the work to a second worker.
            if (!(await renewArtifactLease(artifactId, leaseToken, ARTIFACT_LEASE_MS))) {
                throw new Error("Artifact lease was lost before generation");
            }

            const content = await generateArtifactContent(
                artifactType,
                context.text,
            );

            let finalTitle = artifact.title;
            if (finalTitle.includes(" · ")) {
                if (artifactType === "PODCAST" && (content as Record<string, unknown>)?.topic) {
                    finalTitle = String((content as Record<string, unknown>).topic);
                } else {
                    finalTitle = await generateArtifactTitle(
                        artifactType,
                        context.text,
                        artifact.title,
                    );
                }
            }

            const completed = await completeArtifactProcessing(
                artifactId,
                leaseToken,
                {
                    title: finalTitle,
                    type: artifactType,
                    content: content as Prisma.InputJsonValue,
                    metadata: {
                        generatedAt: new Date().toISOString(),
                        processingError: null,
                    },
                },
            );
            if (!completed) {
                throw new Error("Artifact lease was lost before completion");
            }

            if (jobKey) await markDurableJobDelivered(jobKey, jobLeaseToken);
            return (await findArtifactById(artifactId)) ?? artifact;
        } catch (error) {
            const message =
                error instanceof Error
                    ? error.message
                    : "Artifact generation failed";

            if (jobKey) await releaseDurableJob(jobKey, error, jobLeaseToken);
            await markArtifactFailed(artifactId, message, leaseToken);

            logger.error("Artifact generation failed", { artifactId, err: error });
            throw error;
        }
    });
}

export type { ArtifactRecord };
