import {
    Errors,
    Pinecone,
    type Index,
    type PineconeRecord,
} from "@pinecone-database/pinecone";
import {
    EMBEDDING_DIMENSIONS,
    EMBEDDING_MODEL,
    getEmbeddingMetadata,
} from "./ai-config.js";

const LEGACY_INDEX_NAME = "kairos-local";
const EXPECTED_METRIC = "cosine";

let pineconeClient: Pinecone | null = null;
let validatedIndexName: string | null = null;

/** Index name is resolved at call time so tests and restarts can override it safely. */
export function getPineconeIndexName(): string {
    return process.env.PINECONE_INDEX?.trim() || "kairos";
}

/** The old 512-dimensional index is a rollback artifact and must stay read-only. */
export function assertWritableIndexName(name: string): void {
    if (name === LEGACY_INDEX_NAME) {
        throw new Error(
            `Refusing to write to rollback index "${LEGACY_INDEX_NAME}". It is 512-dimensional and must remain untouched; use a compatible ${EMBEDDING_DIMENSIONS}-dimensional index.`,
        );
    }
}

/** @internal Test hook for deterministic Pinecone client injection. */
export function setPineconeClientForTests(client: Pinecone | null): void {
    pineconeClient = client;
    validatedIndexName = null;
}

/**
 * Returns a singleton Pinecone client.
 *
 * @throws When `PINECONE_API_KEY` is missing
 */
export function getPineconeClient(): Pinecone {
    if (pineconeClient) return pineconeClient;
    const apiKey = process.env.PINECONE_API_KEY;
    if (!apiKey) {
        throw new Error("PINECONE_API_KEY is not configured");
    }
    pineconeClient = new Pinecone({ apiKey });
    return pineconeClient;
}

/**
 * Validates the configured index before any read or write. Never creates an
 * index implicitly and never falls back to a different index.
 */
export async function ensurePineconeIndex(): Promise<string> {
    const name = getPineconeIndexName();
    if (validatedIndexName === name) return name;

    const description = await getPineconeClient().describeIndex(name);
    if (!description.status?.ready) {
        throw new Error(`Pinecone index "${name}" is not ready`);
    }
    if (description.dimension !== EMBEDDING_DIMENSIONS) {
        throw new Error(
            `Pinecone index "${name}" has ${description.dimension} dimensions but ${EMBEDDING_MODEL} requires ${EMBEDDING_DIMENSIONS}. Set PINECONE_INDEX to a dedicated index for this embedding model and reindex sources.`,
        );
    }
    if (description.metric !== EXPECTED_METRIC) {
        throw new Error(
            `Pinecone index "${name}" uses metric "${description.metric}"; expected "${EXPECTED_METRIC}".`,
        );
    }

    validatedIndexName = name;
    return name;
}

async function getWritablePineconeIndex(): Promise<Index> {
    const name = getPineconeIndexName();
    assertWritableIndexName(name);
    await ensurePineconeIndex();
    return getPineconeClient().index({ name });
}

/**
 * Returns the configured Pinecone index handle after fail-closed validation.
 */
export async function getPineconeIndex(): Promise<Index> {
    const name = await ensurePineconeIndex();
    return getPineconeClient().index({ name });
}

/**
 * Pinecone returns 404 when deleting from an empty or missing namespace — treat as no-op.
 * Message/name checks are required because `instanceof` can fail across duplicate bundles.
 */
export function isIgnorablePineconeDeleteError(error: unknown) {
    if (error instanceof Errors.PineconeNotFoundError) {
        return true;
    }
    if (!(error instanceof Error)) {
        return false;
    }
    if (error.name === "PineconeNotFoundError") {
        return true;
    }
    const message = error.message.toLowerCase();
    return (
        message.includes("http status 404") &&
        message.includes("/vectors/delete")
    );
}

async function deleteVectorsSafely(operation: () => Promise<void>) {
    try {
        await operation();
    } catch (error) {
        if (isIgnorablePineconeDeleteError(error)) {
            return;
        }
        throw error;
    }
}

/** Metadata stored on each Pinecone vector for RAG retrieval and citations. */
export type VectorMetadata = {
    workspaceId: string;
    sourceId: string;
    chunkId: string;
    chunkIndex: number;
    sourceTitle: string;
    sourceType: string;
    text: string;
    page?: number;
    contentType?: string;
    videoId?: string;
    timestamp?: string;
    url?: string;
    startSeconds?: number;
    endSeconds?: number;
    embeddingProvider: "groq" | "gemini" | "openai" | "ollama";
    embeddingModel: string;
    embeddingDimensions: number;
};

/**
 * Upserts source chunk vectors into a workspace namespace in batches of 100.
 *
 * @param workspaceId - Pinecone namespace (one per workspace)
 * @param records - Vector records with embeddings and metadata
 * @returns Resolves immediately when `records` is empty
 *
 */
export async function upsertSourceVectors(
    workspaceId: string,
    records: PineconeRecord<VectorMetadata>[],
) {
    if (records.length === 0) {
        return;
    }

    const index = await getWritablePineconeIndex();
    const namespace = index.namespace(workspaceId);

    const batchSize = 100;
    for (let i = 0; i < records.length; i += batchSize) {
        await namespace.upsert({ records: records.slice(i, i + batchSize) });
    }
}

/**
 * Deletes all vectors belonging to a source within a workspace namespace.
 *
 * @param workspaceId - Pinecone namespace
 * @param sourceId - Source whose vectors should be removed
 * @returns Resolves when deletion completes
 *
 */
export async function deleteSourceVectors(
    workspaceId: string,
    sourceId: string,
) {
    const index = await getWritablePineconeIndex();
    await deleteVectorsSafely(() =>
        index.namespace(workspaceId).deleteMany({
            filter: { sourceId: { $eq: sourceId } },
        }),
    );
}

/**
 * Deletes an entire workspace namespace (all vectors for that workspace).
 *
 * Called when a workspace is deleted.
 *
 * @param workspaceId - Pinecone namespace to wipe
 * @returns Resolves when all vectors in the namespace are deleted
 *
 */
export async function deleteWorkspaceVectors(workspaceId: string) {
    const index = await getWritablePineconeIndex();
    await deleteVectorsSafely(() => index.namespace(workspaceId).deleteAll());
}

/**
 * Queries one source inside a workspace namespace for similar vectors.
 *
 * The source filter is mandatory: there is no workspace-wide query helper, so
 * a caller cannot accidentally retrieve chunks from an unselected document.
 *
 * @param workspaceId - Pinecone namespace to search
 * @param sourceId - The only source whose vectors may match
 * @param vector - Query embedding vector with configured dimensions
 * @param topK - Maximum number of matches to return
 * @returns Pinecone match objects with scores and metadata
 *
 */
export async function queryWorkspaceVectors(
    workspaceId: string,
    sourceId: string,
    vector: number[],
    topK: number,
) {
    const index = await getPineconeIndex();
    const identity = getEmbeddingMetadata();
    const result = await index.namespace(workspaceId).query({
        vector,
        topK,
        includeMetadata: true,
        filter: {
            sourceId: { $eq: sourceId },
            embeddingProvider: { $eq: identity.embeddingProvider },
            embeddingModel: { $eq: identity.embeddingModel },
            embeddingDimensions: { $eq: identity.embeddingDimensions },
        },
    });

    return result.matches ?? [];
}
