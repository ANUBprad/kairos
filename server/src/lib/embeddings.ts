import {
    EMBEDDING_DIMENSIONS,
    EMBEDDING_MODEL,
    EMBEDDING_PROVIDER,
    OLLAMA_BASE_URL,
    getEmbeddingMetadata,
} from "./ai-config.js";
import {
    buildQueryEmbedCacheKey,
    getCachedQueryEmbedding,
    setCachedQueryEmbedding,
} from "./rag/query-embed-cache.js";

export type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export type EmbedTextsResult = {
    embeddings: number[][];
    promptTokens: number;
};

export type EmbeddingFailureCode =
    | "RATE_LIMIT"
    | "AUTH"
    | "CONFIGURATION"
    | "TIMEOUT"
    | "UNAVAILABLE"
    | "PROVIDER";

export class EmbeddingProviderError extends Error {
    code: EmbeddingFailureCode;
    status?: number;
    retryAfterSeconds?: number;

    constructor(
        message: string,
        options: {
            code: EmbeddingFailureCode;
            status?: number;
            retryAfterSeconds?: number;
            cause?: unknown;
        },
    ) {
        super(message, { cause: options.cause });
        this.name = "EmbeddingProviderError";
        this.code = options.code;
        this.status = options.status;
        this.retryAfterSeconds = options.retryAfterSeconds;
    }
}

export function isEmbeddingError(error: unknown): error is EmbeddingProviderError {
    return error instanceof EmbeddingProviderError;
}

function sanitizeTexts(texts: string[]): string[] {
    return texts.map((text) =>
        (text ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").trim(),
    );
}

function parseEmbeddingVector(vector: unknown, expectedDimensions: number): number[] {
    if (!Array.isArray(vector) || vector.length !== expectedDimensions) {
        throw new EmbeddingProviderError(
            "Embedding provider returned a vector with an unexpected dimension. Reindex sources after changing the embedding model or EMBEDDING_DIMENSIONS.",
            { code: "CONFIGURATION" },
        );
    }
    const values = vector.map((value) =>
        typeof value === "number" && Number.isFinite(value) ? value : null,
    );
    if (values.some((value) => value === null)) {
        throw new EmbeddingProviderError(
            "Embedding provider returned a non-numeric vector value.",
            { code: "PROVIDER" },
        );
    }
    return values as number[];
}

async function embedWithOllama(
    texts: string[],
): Promise<EmbedTextsResult> {
    const cleaned = sanitizeTexts(texts);
    const model = EMBEDDING_MODEL;
    const baseUrl = OLLAMA_BASE_URL.replace(/\/+$/, "");

    let response: Response;
    try {
        response = await fetch(`${baseUrl}/api/embed`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                model,
                input: cleaned,
            }),
        });
    } catch (error) {
        throw new EmbeddingProviderError(
            `Failed to connect to Ollama at ${baseUrl}. Ensure Ollama is running and the embedding model is installed.`,
            { code: "UNAVAILABLE", cause: error },
        );
    }

    if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        const hint = bodyText.trim().slice(0, 200);
        throw new EmbeddingProviderError(
            `Ollama embedding request failed (${response.status}).${hint ? ` ${hint}` : " Check OLLAMA_BASE_URL, model availability, and server logs."}`,
            {
                code:
                    response.status === 401 || response.status === 403
                        ? "AUTH"
                        : response.status === 429
                          ? "RATE_LIMIT"
                          : response.status >= 500
                            ? "UNAVAILABLE"
                            : "PROVIDER",
                status: response.status,
                retryAfterSeconds: response.status === 429 ? 60 : undefined,
            },
        );
    }

    const payload = (await response.json()) as {
        embeddings?: unknown;
    };
    if (!Array.isArray(payload.embeddings)) {
        throw new EmbeddingProviderError(
            "Ollama returned an unexpected embedding response shape.",
            { code: "PROVIDER" },
        );
    }

    const embeddings = payload.embeddings.map((vector) =>
        parseEmbeddingVector(vector, EMBEDDING_DIMENSIONS),
    );
    if (embeddings.length !== texts.length) {
        throw new EmbeddingProviderError(
            `Ollama returned ${embeddings.length} embeddings for ${texts.length} inputs.`,
            { code: "PROVIDER" },
        );
    }

    return { embeddings, promptTokens: 0 };
}

/** Generates embeddings with the configured provider and retrieval task type. */
export async function embedTextsWithUsage(
    texts: string[],
    taskType: EmbeddingTaskType = "RETRIEVAL_DOCUMENT",
): Promise<EmbedTextsResult> {
    if (texts.length === 0) {
        return { embeddings: [], promptTokens: 0 };
    }

    if (EMBEDDING_PROVIDER === "groq") {
        throw new EmbeddingProviderError(
            "Groq does not provide embeddings. Set EMBEDDING_PROVIDER=ollama, install an Ollama embedding model (e.g. nomic-embed-text), set EMBEDDING_DIMENSIONS to match the model, and reindex sources before querying.",
            { code: "CONFIGURATION" },
        );
    }

    if (EMBEDDING_PROVIDER === "gemini" || EMBEDDING_PROVIDER === "openai") {
        throw new EmbeddingProviderError(
            `EMBEDDING_PROVIDER="${EMBEDDING_PROVIDER}" is disabled for this Groq-first migration. Use EMBEDDING_PROVIDER=ollama with a local Ollama embedding model, then reindex sources (existing Pinecone vectors from other providers are incompatible).`,
            { code: "CONFIGURATION" },
        );
    }

    if (EMBEDDING_PROVIDER !== "ollama") {
        throw new EmbeddingProviderError(
            `Unsupported EMBEDDING_PROVIDER "${String(EMBEDDING_PROVIDER)}". Use EMBEDDING_PROVIDER=ollama.`,
            { code: "CONFIGURATION" },
        );
    }

    try {
        return await embedWithOllama(texts);
    } catch (error) {
        if (error instanceof EmbeddingProviderError) {
            const meta = getEmbeddingMetadata();
            throw new EmbeddingProviderError(
                `Embedding provider ${meta.embeddingProvider}:${meta.embeddingModel}:${meta.embeddingDimensions} (${taskType.toLowerCase()}) failed: ${error.message}`,
                {
                    code: error.code,
                    status: error.status,
                    retryAfterSeconds: error.retryAfterSeconds,
                    cause: error,
                },
            );
        }
        const detail =
            error instanceof Error && error.message ? error.message : "unknown embedding error";
        throw new EmbeddingProviderError(`Ollama embedding failed: ${detail}`, {
            code: "PROVIDER",
            cause: error,
        });
    }
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
    const { embeddings } = await embedTextsWithUsage(texts, "RETRIEVAL_DOCUMENT");
    return embeddings;
}

export async function embedQueryText(
    query: string,
    scope: { workspaceId?: string; sourceId?: string } = {},
): Promise<{
    embedding: number[] | null;
    cacheHit: boolean;
    promptTokens: number;
}> {
    const cacheKey = buildQueryEmbedCacheKey(
        query,
        undefined,
        scope,
    );
    const cached = await getCachedQueryEmbedding(cacheKey);
    if (cached) {
        const embedding = parseEmbeddingVector(cached, EMBEDDING_DIMENSIONS);
        return { embedding, cacheHit: true, promptTokens: 0 };
    }

    const { embeddings, promptTokens } = await embedTextsWithUsage(
        [query],
        "RETRIEVAL_QUERY",
    );
    const embedding = embeddings[0] ?? null;

    if (embedding) {
        await setCachedQueryEmbedding(cacheKey, embedding);
    }

    return { embedding, cacheHit: false, promptTokens };
}

/** Metadata identity for Pinecone writes and query filters. */
export function embeddingMetadata() {
    return getEmbeddingMetadata();
}