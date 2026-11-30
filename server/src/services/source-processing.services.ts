import type { PineconeRecord } from "@pinecone-database/pinecone";
import type { Prisma } from "../generated/prisma/client.js";
import prisma from "../lib/db.js";
import {
    chunkPages,
    chunkText,
    chunkTimestampedTranscript,
    type TranscriptChunkSegment,
} from "../lib/chunking.js";
import { embedTexts, embeddingMetadata } from "../lib/embeddings.js";
import { extractTextFromCloudinaryImage } from "../lib/sources/image-ocr.js";
import { extractPdfFromCloudinary } from "../lib/sources/pdf.js";
import {
    deleteSourceVectors,
    type VectorMetadata,
    upsertSourceVectors,
} from "../lib/pinecone.js";
import {
    createSourceChunks,
    deleteChunksBySourceId,
    findChunksBySourceId,
    type SourceChunkRecord,
} from "../repository/source-chunk.repository.js";
import {
    findSourceById,
    markSourceReadyIfProcessing,
    sourceSelect,
    updateSourceMetadataIfProcessing,
    updateSourceRecord,
    type SourceRecord,
} from "../repository/source.repository.js";
import {
    withProcessingStage,
    type SourceProcessingStage,
} from "../lib/sources/processing-stage.js";
import {
    assertDurableJobLeaseActive,
    DurableJobLeaseLostError,
    isDurableJobTerminal,
    type DurableJobLeaseContext,
} from "../lib/outbox.js";
import { refundChargeInTransaction } from "./credit.services.js";

/** Keeps provider billing/rate-limit detail while naming the failed stage. */
export function describeEmbeddingFailure(error: unknown): string {
    const detail =
        error instanceof Error && error.message
            ? error.message
            : "the provider returned no error detail";
    return `Embedding provider failed while indexing source: ${detail}`;
}

export type SourceMetadata = {
    fileUrl?: string;
    fileName?: string;
    fileSize?: number;
    publicId?: string;
    resourceType?: "raw" | "image";
    importedFrom?: string;
    websiteIdentity?: string;
    contentHash?: string;
    videoId?: string;
    canonicalUrl?: string;
    videoTitle?: string;
    videoAuthor?: string;
    videoDurationSeconds?: number;
    language?: string;
    captionSource?: string;
    transcriptSegments?: TranscriptChunkSegment[];
    processingError?: string;
    processingStage?: SourceProcessingStage;
    chunkCount?: number;
    pageCount?: number;
    indexedAt?: string;
    pageTexts?: string[];
    chunkVersion?: number;
    mimeType?: string;
    ocrModel?: string;
};

/** Re-checks the outbox lease immediately before each material mutation. */
async function assertLease(lease?: DurableJobLeaseContext): Promise<void> {
    if (lease) {
        await assertDurableJobLeaseActive(lease.jobKey, lease.leaseToken);
    }
}

/**
 * Extracts raw textual content and pagination structure from a source record or its Cloudinary asset.
 *
 * @param source - The source database record to extract text from
 * @returns Object with full text, page count, and page array (if applicable)
 * @throws {Error} When source content or Cloudinary fileUrl metadata is missing
 */
async function extractSourceText(source: SourceRecord) {
    const metadata =
        source.metadata &&
            typeof source.metadata === "object" &&
            !Array.isArray(source.metadata)
            ? (source.metadata as SourceMetadata)
            : {};

    if (source.type === "PDF") {
        // Keep blank pages in place: chunkPages() skips empty pages while
        // using the array index as the physical 1-based page number.
        const storedPages = Array.isArray(metadata.pageTexts)
            ? metadata.pageTexts.filter(
                (page): page is string => typeof page === "string",
            )
            : [];

        if (storedPages.length > 0) {
            const text =
                source.content?.trim() ||
                storedPages.filter((page) => page.trim()).join("\n\n");
            return {
                text,
                pageCount: metadata.pageCount ?? storedPages.length,
                pages: storedPages,
            };
        }

        if (metadata.fileUrl) {
            const extracted = await extractPdfFromCloudinary({
                fileUrl: metadata.fileUrl,
                publicId: metadata.publicId,
                resourceType: metadata.resourceType ?? "raw",
            });
            return {
                text: extracted.text,
                pageCount: extracted.pageCount,
                pages: extracted.pages,
            };
        }
    }

    if (source.type === "IMAGE") {
        const existing = source.content?.trim();
        if (existing) {
            return {
                text: existing,
                pageCount: undefined,
                pages: undefined,
            };
        }

        if (metadata.fileUrl) {
            const ocr = await extractTextFromCloudinaryImage({
                fileUrl: metadata.fileUrl,
                publicId: metadata.publicId,
                mimeType: metadata.mimeType,
            });
            return {
                text: ocr.text,
                pageCount: undefined,
                pages: undefined,
                extraMetadata: { ocrModel: ocr.model },
            };
        }

        throw new Error("Image source is missing fileUrl metadata");
    }

    const text = source.content?.trim();
    if (text) {
        return {
            text,
            pageCount: undefined,
            pages: undefined,
        };
    }

    if (source.type === "PDF") {
        throw new Error("PDF source is missing fileUrl metadata and pageTexts");
    }

    throw new Error(`Source ${source.id} has no extractable content`);
}

/**
 * Atomically claims a PENDING/FAILED source for processing. A source already
 * PROCESSING or READY cannot be claimed by a second worker or a reprocess
 * request, which prevents two pipelines from rebuilding the same chunks.
 *
 * @param sourceId - Unique identifier of the source
 * @returns Updated source record
 */
export async function markSourceProcessing(
    sourceId: string,
    lease?: DurableJobLeaseContext,
) {
    await assertLease(lease);
    const current = await findSourceById(sourceId);
    if (!current) {
        throw new Error(`Source ${sourceId} not found`);
    }
    // Every claim starts from an honest queued stage. This also resets a stale
    // stage left by a crashed worker when the durable job is recovered.
    const metadata = withProcessingStage(current.metadata, "queued");
    delete metadata.processingError;
    const changed = await prisma.source.updateMany({
        where: { id: sourceId, status: { in: ["PENDING", "FAILED"] } },
        data: {
            status: "PROCESSING",
            metadata: metadata as Prisma.InputJsonValue,
        },
    });
    if (changed.count !== 1) {
        throw new Error(`Source ${sourceId} is not claimable for processing`);
    }
    return findSourceById(sourceId);
}

/**
 * Records the stage the worker is actually executing. Updates are conditional
 * on an active PROCESSING status and on the durable-job lease held by this
 * worker, so a recovered or completed source cannot be moved backwards.
 */
export async function markSourceProcessingStage(
    sourceId: string,
    stage: SourceProcessingStage,
    lease?: DurableJobLeaseContext,
): Promise<SourceRecord | null> {
    await assertLease(lease);
    const source = await findSourceById(sourceId);
    if (!source || source.status !== "PROCESSING") return null;
    return updateSourceMetadataIfProcessing(
        sourceId,
        withProcessingStage(source.metadata, stage) as Prisma.InputJsonValue,
    );
}

/**
 * Marks a source status as "FAILED" in the database and records the error message in metadata.
 *
 * @param sourceId - Unique identifier of the source
 * @param error - The encountered error or exception
 * @param existingMetadata - Existing source metadata to preserve
 * @returns Updated source record with FAILED status and error details
 */
export async function markSourceFailed(
    sourceId: string,
    error: unknown,
    existingMetadata: SourceRecord["metadata"],
    lease?: DurableJobLeaseContext,
) {
    await assertLease(lease);
    const message =
        error instanceof Error ? error.message : "Source processing failed";

    const metadata =
        existingMetadata &&
            typeof existingMetadata === "object" &&
            !Array.isArray(existingMetadata)
            ? (existingMetadata as SourceMetadata)
            : {};

    // Retryable worker failures keep their charge. Only a terminal outbox job
    // (or a legacy source with no job) may compensate.
    const terminal = await isDurableJobTerminal(`source.process:${sourceId}`);

    return prisma.$transaction(async (tx) => {
        // Atomic compare-and-swap: a concurrent worker that reached READY in
        // the meantime wins. READY is immutable for failure handlers.
        const changed = await tx.source.updateMany({
            where: { id: sourceId, status: { not: "READY" as const } },
            data: {
                status: "FAILED" as const,
                metadata: {
                    ...withProcessingStage(metadata, "failed"),
                    processingError: message,
                } as Prisma.InputJsonValue,
            },
        });
        if (changed.count !== 1 || !terminal) {
            return tx.source.findUnique({
                where: { id: sourceId },
                select: sourceSelect,
            });
        }

        const source = await tx.source.findUniqueOrThrow({
            where: { id: sourceId },
            select: { workspaceId: true },
        });
        const workspace = await tx.workspace.findUnique({
            where: { id: source.workspaceId },
            select: { userId: true },
        });
        if (workspace?.userId) {
            await refundChargeInTransaction(tx, {
                chargeIdempotencyKey: `source-charge:${sourceId}`,
                refundIdempotencyKey: `source-refund:${sourceId}`,
                expectedUserId: workspace.userId,
                reason: message,
            });
        }

        return tx.source.findUniqueOrThrow({
            where: { id: sourceId },
            select: sourceSelect,
        });
    });
}

/**
 * Extracts and persists the textual content and page count of a source document.
 *
 * @param sourceId - Unique identifier of the source
 * @returns Extracted content, pages, workspaceId, and updated source record
 * @throws {Error} If source does not exist
 */
export async function extractSourceContent(
    sourceId: string,
    lease?: DurableJobLeaseContext,
) {
    const source = await findSourceById(sourceId);
    if (!source) {
        throw new Error("Source not found");
    }

    await markSourceProcessingStage(sourceId, "extracting", lease);
    const extracted = await extractSourceText(source);
    const metadata =
        source.metadata &&
            typeof source.metadata === "object" &&
            !Array.isArray(source.metadata)
            ? (source.metadata as SourceMetadata)
            : {};

    const chunkVersion = (metadata.chunkVersion ?? 0) + 1;

    // Extraction may be slow; re-check before persisting its result.
    await assertLease(lease);

    const extraMetadata =
        "extraMetadata" in extracted &&
        extracted.extraMetadata &&
        typeof extracted.extraMetadata === "object"
            ? extracted.extraMetadata
            : {};

    await updateSourceRecord(sourceId, {
        content: extracted.text,
        metadata: {
            ...metadata,
            ...extraMetadata,
            pageCount: extracted.pageCount ?? metadata.pageCount,
            ...(extracted.pages?.length
                ? { pageTexts: extracted.pages }
                : {}),
            chunkVersion,
        },
    });

    return {
        sourceId,
        workspaceId: source.workspaceId,
        text: extracted.text,
        pages: extracted.pages,
        source,
    };
}

/**
 * Breaks down source text into overlapping chunks, computes token counts, and saves them to Postgres.
 *
 * @param sourceId - Unique identifier of the parent source
 * @param text - Full source text content
 * @param pages - Optional page-by-page strings for PDF document preserving pagination
 * @returns Newly created source chunk records in the database
 * @throws {Error} When no chunks could be generated from the content
 */
export async function chunkSourceContent(
    sourceId: string,
    text: string,
    pages?: string[],
    metadata?: SourceRecord["metadata"],
    lease?: DurableJobLeaseContext,
) {
    await assertLease(lease);
    await markSourceProcessingStage(sourceId, "chunking", lease);
    await deleteChunksBySourceId(sourceId);

    const sourceMetadata: SourceMetadata =
        metadata &&
            typeof metadata === "object" &&
            !Array.isArray(metadata)
            ? (metadata as SourceMetadata)
            : {};

    let chunks: ReturnType<typeof chunkText>;
    if (pages?.length) {
        chunks = chunkPages(pages);
    } else if (
        sourceMetadata.videoId &&
        Array.isArray(sourceMetadata.transcriptSegments)
    ) {
        chunks = chunkTimestampedTranscript(sourceMetadata.transcriptSegments, {
            videoId: sourceMetadata.videoId,
            videoUrl:
                sourceMetadata.canonicalUrl ??
                `https://www.youtube.com/watch?v=${sourceMetadata.videoId}`,
        });
    } else {
        chunks = chunkText(
            text,
            sourceMetadata.videoId
                ? {
                    metadata: {
                        videoId: sourceMetadata.videoId,
                        ...(sourceMetadata.canonicalUrl
                            ? { url: sourceMetadata.canonicalUrl }
                            : {}),
                    },
                }
                : undefined,
        );
    }

    if (chunks.length === 0) {
        throw new Error("No chunks were generated from source content");
    }

    // The rebuild deletes before writing; a lost lease mid-build must not
    // leave another worker's chunks behind.
    await assertLease(lease);
    return createSourceChunks(
        chunks.map((chunk) => ({
            sourceId,
            index: chunk.index,
            content: chunk.content,
            tokenCount: Math.ceil(chunk.content.length / 4),
            metadata: chunk.metadata as Prisma.InputJsonValue | undefined,
        })),
    );
}

/**
 * Removes all vector embeddings from Pinecone and deletes text chunks from Postgres for a given source.
 *
 * @param workspaceId - Workspace containing the source vectors
 * @param sourceId - Unique identifier of the source
 */
export async function removeSourceFromIndex(
    workspaceId: string,
    sourceId: string,
    lease?: DurableJobLeaseContext,
) {
    await assertLease(lease);
    await deleteSourceVectors(workspaceId, sourceId);
    await assertLease(lease);
    await deleteChunksBySourceId(sourceId);
}

/**
 * Returns all stored chunks for a source along with the total chunk count.
 * Useful for debugging, verification, and inspecting chunking boundaries.
 *
 * @param sourceId - Unique identifier of the source
 * @returns Object containing the chunk list and total count
 */
export async function listChunksForSource(sourceId: string) {
    const chunks = await findChunksBySourceId(sourceId);
    return { chunks, count: chunks.length };
}

/**
 * Step 3 of the pipeline: embed chunks and store vectors in Pinecone.
 *
 * - Sends chunk text to the embedding provider in bounded batches of 50
 * - Builds and upserts each batch before allocating the next batch's records
 * - Refreshes the durable-job lease before every mutation
 * - Marks source as `READY` only after all batches have been indexed
 *
 * Batching is an operational memory/request bound, not a content-length
 * rejection: long website/document content remains intact in Postgres and is
 * chunked by the durable worker. Truncation applies only to the text copied
 * into Pinecone's 35k-char metadata field.
 *
 * @param source - The parent source record
 * @param chunks - Chunk rows already saved in Postgres (must have `id`)
 * @param lease - Durable job lease held by the current worker
 * @param deps - Injectable provider/repository boundaries for tests
 * @returns Updated source record with status `READY`
 */

/** Injectable provider/repository boundaries for controlled indexing tests. */
export interface SourceIndexingDeps {
    embedTexts?: (texts: string[]) => Promise<number[][]>;
    deleteSourceVectors?: (workspaceId: string, sourceId: string) => Promise<void>;
    upsertSourceVectors?: (
        workspaceId: string,
        records: PineconeRecord<VectorMetadata>[],
    ) => Promise<void>;
    markSourceReadyIfProcessing?: (
        sourceId: string,
        metadata: Prisma.InputJsonValue,
    ) => Promise<SourceRecord | null>;
    markProcessingStage?: (
        sourceId: string,
        stage: SourceProcessingStage,
    ) => Promise<unknown>;
}

export async function embedAndIndexSource(
    source: SourceRecord,
    chunks: SourceChunkRecord[],
    lease?: DurableJobLeaseContext,
    deps: SourceIndexingDeps = {},
) {
    await assertLease(lease);
    if (chunks.length === 0) {
        throw new Error("Cannot index a source with no extracted chunks");
    }

    const embedBatch = deps.embedTexts ?? embedTexts;
    const deleteVectors = deps.deleteSourceVectors ?? deleteSourceVectors;
    const upsertBatch = deps.upsertSourceVectors ?? upsertSourceVectors;
    const markReady =
        deps.markSourceReadyIfProcessing ?? markSourceReadyIfProcessing;
    const markStage = deps.markProcessingStage ?? markSourceProcessingStage;

    await assertLease(lease);
    await markStage(source.id, "indexing");
    await deleteVectors(source.workspaceId, source.id);

    // Bounded provider batch: only one batch of embeddings and Pinecone
    // records is resident at a time, so long pages cannot grow memory without
    // limit. Every batch uses deterministic chunk IDs and is safe to replay.
    const embeddingBatchSize = 50;
    let indexedChunks = 0;

    for (let i = 0; i < chunks.length; i += embeddingBatchSize) {
        await assertLease(lease);
        const batch = chunks.slice(i, i + embeddingBatchSize);
        let embeddings: number[][];
        try {
            embeddings = await embedBatch(batch.map((chunk) => chunk.content));
        } catch (error) {
            throw new Error(describeEmbeddingFailure(error), { cause: error });
        }
        if (embeddings.length !== batch.length) {
            throw new Error(
                `Embedding provider returned ${embeddings.length} vectors for ${batch.length} chunks`,
            );
        }

        const records: PineconeRecord<VectorMetadata>[] = [];

        for (let j = 0; j < batch.length; j += 1) {
            const chunk = batch[j]!;
            const embedding = embeddings[j]!;
            const chunkMetadata =
                chunk.metadata &&
                    typeof chunk.metadata === "object" &&
                    !Array.isArray(chunk.metadata)
                    ? (chunk.metadata as Record<string, unknown>)
                    : {};

            records.push({
                id: chunk.id,
                values: embedding,
                metadata: {
                    workspaceId: source.workspaceId,
                    sourceId: source.id,
                    chunkId: chunk.id,
                    chunkIndex: chunk.index,
                    sourceTitle: source.title,
                    sourceType: source.type,
                    text: chunk.content.slice(0, 35000),
                    ...embeddingMetadata(),
                    ...(typeof chunkMetadata.page === "number"
                        ? { page: chunkMetadata.page }
                        : {}),
                    ...(typeof chunkMetadata.contentType === "string"
                        ? { contentType: chunkMetadata.contentType }
                        : {}),
                    ...(typeof chunkMetadata.videoId === "string"
                        ? { videoId: chunkMetadata.videoId }
                        : {}),
                    ...(typeof chunkMetadata.timestamp === "string"
                        ? { timestamp: chunkMetadata.timestamp }
                        : {}),
                    ...(typeof chunkMetadata.url === "string"
                        ? { url: chunkMetadata.url }
                        : {}),
                    ...(typeof chunkMetadata.startSeconds === "number"
                        ? { startSeconds: chunkMetadata.startSeconds }
                        : {}),
                    ...(typeof chunkMetadata.endSeconds === "number"
                        ? { endSeconds: chunkMetadata.endSeconds }
                        : {}),
                },
            });
        }

        await assertLease(lease);
        await upsertBatch(source.workspaceId, records);
        indexedChunks += batch.length;
    }

    // Embeddings can take minutes. Refresh the lease immediately before the
    // READY transition so a reissued job cannot be completed by a stale worker.
    await assertLease(lease);
    const metadata =
        source.metadata &&
            typeof source.metadata === "object" &&
            !Array.isArray(source.metadata)
            ? (source.metadata as SourceMetadata)
            : {};

    const completed = await markReady(source.id, {
        ...withProcessingStage(metadata, "ready"),
        chunkCount: indexedChunks,
        indexedAt: new Date().toISOString(),
        processingError: undefined,
    } as Prisma.InputJsonValue);
    if (!completed) {
        throw lease
            ? new DurableJobLeaseLostError(lease.jobKey)
            : new Error("Source lease was lost before completion");
    }
    return completed;
}