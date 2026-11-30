import OpenAI from "openai";
import {
    EMBEDDING_DIMENSIONS,
    EMBEDDING_MODEL,
    EMBEDDING_PROVIDER,
    GEMINI_EMBEDDING_MODEL,
    getEmbeddingMetadata,
    type AiProvider,
} from "./ai-config.js";
import { providerFetch } from "./provider-http.js";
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

/**
 * Safe, structured embedding failure. Provider response bodies are never
 * copied into the message: they can contain account identifiers and quota
 * details that must not be persisted in source metadata or shown to users.
 * The status/code/retry hint is kept for the durable-job retry policy.
 */
export class EmbeddingProviderError extends Error {
    readonly code: EmbeddingFailureCode;
    readonly status?: number;
    readonly retryAfterSeconds?: number;

    constructor(
        message: string,
        options: {
            code: EmbeddingFailureCode;
            status?: number;
            retryAfterSeconds?: number;
            cause?: unknown;
        },
    ) {
        super(message, options.cause ? { cause: options.cause } : undefined);
        this.name = "EmbeddingProviderError";
        this.code = options.code;
        this.status = options.status;
        this.retryAfterSeconds = options.retryAfterSeconds;
    }
}

export function classifyEmbeddingStatus(status: number): EmbeddingFailureCode {
    if (status === 429) return "RATE_LIMIT";
    if (status === 401 || status === 403) return "AUTH";
    if (status === 400 || status === 404 || status === 422) return "CONFIGURATION";
    if (status === 408 || status === 504) return "TIMEOUT";
    if (status >= 500) return "UNAVAILABLE";
    return "PROVIDER";
}

/** Reads Retry-After without trusting its shape. */
export function parseRetryAfterSeconds(value: string | null): number | undefined {
    if (!value) return undefined;
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (/^\d+$/.test(trimmed)) {
        const seconds = Number(trimmed);
        return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
    }
    const date = Date.parse(trimmed);
    if (Number.isNaN(date)) return undefined;
    const seconds = Math.ceil((date - Date.now()) / 1000);
    return seconds > 0 ? seconds : undefined;
}

/**
 * Maps an HTTP failure to a user-safe message. No upstream text is included,
 * so this is safe to persist in source metadata, the credit ledger and logs.
 */
export function safeEmbeddingFailureMessage(
    provider: "Gemini" | "OpenAI",
    status: number,
): string {
    switch (classifyEmbeddingStatus(status)) {
        case "RATE_LIMIT":
            return `${provider} embedding rate limit reached (HTTP 429). The embedding quota may be exhausted; retry after it resets or increase the provider quota.`;
        case "AUTH":
            return `${provider} embedding credentials were rejected (HTTP ${status}). Check the server's ${provider} API key.`;
        case "CONFIGURATION":
            return `${provider} embedding configuration was rejected (HTTP ${status}). Check the embedding model and dimensions.`;
        case "TIMEOUT":
            return `${provider} embedding request timed out (HTTP ${status}). Try again shortly.`;
        case "UNAVAILABLE":
            return `${provider} embedding service is temporarily unavailable (HTTP ${status}). Try again shortly.`;
        default:
            return `${provider} embedding request failed (HTTP ${status}). Check the provider configuration and try again.`;
    }
}

const GEMINI_EMBEDDING_PATH = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_EMBEDDING_MODEL)}:batchEmbedContents`;
const EMBED_BATCH_SIZE = 50;
const MAX_TEXT_CHARS = 20_000;

let openAiClient: OpenAI | null = null;

/** Stable identity for logs and tests; never includes credentials. */
export function embeddingIdentity(
    provider: AiProvider,
    model: string,
    dimensions: number,
    taskType: "document" | "query" = "document",
): string {
    return `${provider}:${model}:${dimensions}:${taskType}`;
}

/**
 * Validates and optionally L2-normalizes a provider vector.
 * Gemini `gemini-embedding-001` returns unnormalized vectors below 3072 dims;
 * Pinecone cosine search is consistent only when document and query vectors
 * follow the same convention.
 */
export function parseEmbeddingVector(
    raw: unknown,
    expectedDimensions: number,
    normalize = false,
): number[] {
    if (!Array.isArray(raw) || raw.length !== expectedDimensions) {
        const actual = Array.isArray(raw) ? raw.length : "non-array";
        throw new Error(
            `Embedding vector has ${actual} dimensions; expected ${expectedDimensions}. Use a dedicated Pinecone index for this embedding model.`,
        );
    }

    const values = raw.map((value, index) => {
        if (typeof value !== "number" || !Number.isFinite(value)) {
            throw new Error(`Embedding vector contains an invalid value at index ${index}`);
        }
        return value;
    });

    if (!normalize) return values;

    const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
    if (!Number.isFinite(norm) || norm === 0) {
        throw new Error("Embedding vector cannot be normalized (zero or invalid magnitude)");
    }
    return values.map((value) => value / norm);
}

/** Parses Gemini's batchEmbedContents response without trusting provider shape. */
export function parseGeminiEmbeddingResponse(
    payload: unknown,
    expectedDimensions: number,
    normalize: boolean,
): EmbedTextsResult {
    if (!payload || typeof payload !== "object") {
        throw new Error("Gemini embedding response was not an object");
    }

    const body = payload as {
        embeddings?: unknown;
        usageMetadata?: { promptTokenCount?: unknown };
    };
    if (!Array.isArray(body.embeddings)) {
        throw new Error("Gemini embedding response did not include embeddings");
    }

    const embeddings = body.embeddings.map((item) => {
        if (!item || typeof item !== "object") {
            throw new Error("Gemini embedding response contained an invalid embedding");
        }
        const values = (item as { values?: unknown }).values;
        return parseEmbeddingVector(values, expectedDimensions, normalize);
    });

    const promptTokenCount =
        typeof body.usageMetadata?.promptTokenCount === "number"
            ? Math.max(0, Math.floor(body.usageMetadata.promptTokenCount))
            : 0;

    return { embeddings, promptTokens: promptTokenCount };
}

function sanitizeTexts(texts: string[]): string[] {
    return texts.map((text) =>
        text && text.length > MAX_TEXT_CHARS
            ? text.slice(0, MAX_TEXT_CHARS)
            : text || " ",
    );
}

function geminiEmbeddingError(
    response: Response,
): EmbeddingProviderError {
    const status = response.status;
    const retryAfterSeconds = parseRetryAfterSeconds(
        response.headers.get("retry-after"),
    );
    const message = safeEmbeddingFailureMessage("Gemini", status);
    // A 429 without Retry-After still needs a realistic wait: the provider
    // quota is usually scoped to a minute-long window.
    return new EmbeddingProviderError(message, {
        code: classifyEmbeddingStatus(status),
        status,
        retryAfterSeconds:
            retryAfterSeconds ?? (status === 429 ? 60 : undefined),
    });
}

function needsNormalization(): boolean {
    return (
        EMBEDDING_PROVIDER === "gemini" &&
        GEMINI_EMBEDDING_MODEL === "gemini-embedding-001" &&
        EMBEDDING_DIMENSIONS < 3072
    );
}

async function embedWithGemini(
    texts: string[],
    taskType: EmbeddingTaskType,
): Promise<EmbedTextsResult> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
        throw new Error(
            "GEMINI_API_KEY is not configured. Set it to use Gemini embeddings, or set EMBEDDING_PROVIDER=openai with OPENAI_API_KEY and a dedicated Pinecone index.",
        );
    }

    const normalize = needsNormalization();
    const embeddings: number[][] = [];
    let promptTokens = 0;

    for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
        const batch = sanitizeTexts(texts.slice(i, i + EMBED_BATCH_SIZE));
        const body = JSON.stringify({
            requests: batch.map((text) => ({
                model: `models/${GEMINI_EMBEDDING_MODEL}`,
                content: { parts: [{ text }] },
                taskType,
                outputDimensionality: EMBEDDING_DIMENSIONS,
            })),
        });

        const response = await providerFetch(GEMINI_EMBEDDING_PATH, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": apiKey,
            },
            body,
        });

        if (!response.ok) {
            // Drain the body so the connection can be reused, but never log or
            // persist it: provider error text can contain account identifiers.
            await response.text().catch(() => "");
            throw geminiEmbeddingError(response);
        }

        const payload: unknown = await response.json();
        const parsed = parseGeminiEmbeddingResponse(
            payload,
            EMBEDDING_DIMENSIONS,
            normalize,
        );
        if (parsed.embeddings.length !== batch.length) {
            throw new Error(
                `Gemini returned ${parsed.embeddings.length} embeddings for ${batch.length} inputs`,
            );
        }
        embeddings.push(...parsed.embeddings);
        promptTokens += parsed.promptTokens;
    }

    return { embeddings, promptTokens };
}

function getOpenAiClient(): OpenAI {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
        throw new Error(
            "OPENAI_API_KEY is not configured. Set it to use OpenAI embeddings, or set EMBEDDING_PROVIDER=gemini with GEMINI_API_KEY and a dedicated Pinecone index.",
        );
    }
    if (!openAiClient) {
        openAiClient = new OpenAI({ apiKey });
    }
    return openAiClient;
}

async function embedWithOpenAi(texts: string[]): Promise<EmbedTextsResult> {
    let response: Awaited<
        ReturnType<ReturnType<typeof getOpenAiClient>["embeddings"]["create"]>
    >;
    try {
        response = await getOpenAiClient().embeddings.create({
            model: EMBEDDING_MODEL,
            input: sanitizeTexts(texts),
            dimensions: EMBEDDING_DIMENSIONS,
        });
    } catch (error) {
        const status =
            error &&
            typeof error === "object" &&
            typeof (error as { status?: unknown }).status === "number"
                ? ((error as { status: number }).status)
                : undefined;
        if (status !== undefined) {
            throw new EmbeddingProviderError(
                safeEmbeddingFailureMessage("OpenAI", status),
                {
                    code: classifyEmbeddingStatus(status),
                    status,
                    retryAfterSeconds: status === 429 ? 60 : undefined,
                    cause: error,
                },
            );
        }
        throw new EmbeddingProviderError(
            "OpenAI embedding request failed. Check the server's OpenAI configuration and network access.",
            { code: "PROVIDER", cause: error },
        );
    }

    const embeddings = response.data
        .sort((a, b) => a.index - b.index)
        .map((item) =>
            parseEmbeddingVector(item.embedding, EMBEDDING_DIMENSIONS),
        );

    return {
        embeddings,
        promptTokens: response.usage?.prompt_tokens ?? 0,
    };
}

/** Generates embeddings with the configured provider and retrieval task type. */
export async function embedTextsWithUsage(
    texts: string[],
    taskType: EmbeddingTaskType = "RETRIEVAL_DOCUMENT",
): Promise<EmbedTextsResult> {
    if (texts.length === 0) {
        return { embeddings: [], promptTokens: 0 };
    }

    const identity = embeddingIdentity(
        EMBEDDING_PROVIDER,
        EMBEDDING_MODEL,
        EMBEDDING_DIMENSIONS,
        taskType === "RETRIEVAL_QUERY" ? "query" : "document",
    );

    try {
        return EMBEDDING_PROVIDER === "gemini"
            ? await embedWithGemini(texts, taskType)
            : await embedWithOpenAi(texts);
    } catch (error) {
        if (error instanceof EmbeddingProviderError) {
            throw new EmbeddingProviderError(
                `Embedding provider ${identity} failed: ${error.message}`,
                {
                    code: error.code,
                    status: error.status,
                    retryAfterSeconds: error.retryAfterSeconds,
                    cause: error,
                },
            );
        }
        // Non-provider failures (malformed response, dimension mismatch) use
        // our own text, which is safe to persist. Never echo an unknown object.
        const detail =
            error instanceof Error && error.message
                ? error.message
                : "unknown embedding error";
        throw new EmbeddingProviderError(
            `Embedding provider ${identity} failed: ${detail}`,
            { code: "PROVIDER", cause: error },
        );
    }
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
    const { embeddings } = await embedTextsWithUsage(
        texts,
        "RETRIEVAL_DOCUMENT",
    );
    return embeddings;
}

export async function embedQueryText(query: string): Promise<{
    embedding: number[] | null;
    cacheHit: boolean;
    promptTokens: number;
}> {
    const cacheKey = buildQueryEmbedCacheKey(query);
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
