import type { PineconeRecord } from "@pinecone-database/pinecone";
import {
    EMBEDDING_DIMENSIONS,
    EMBEDDING_MODEL,
    EMBEDDING_PROVIDER,
    getEmbeddingMetadata,
} from "./ai-config.js";
import type { VectorMetadata } from "./pinecone.js";
import { assertWritableIndexName, getPineconeIndexName } from "./pinecone.js";

export type ReindexSource = {
    id: string;
    workspaceId: string;
    type: string;
    status: string;
    title: string;
    metadata: unknown;
};

export type ReindexChunk = {
    id: string;
    sourceId: string;
    index: number;
    content: string;
    metadata: unknown;
};

export type IndexDescription = {
    dimension: number;
    metric: string;
    ready: boolean;
};

export type NamespaceStats = Record<string, { vectorCount: number }>;

export interface ReindexDeps {
    listSources(): Promise<ReindexSource[]>;
    listChunks(sourceIds: string[]): Promise<ReindexChunk[]>;
    listTerminalJobSourceIds(): Promise<Set<string>>;
    describeIndex(name: string): Promise<IndexDescription>;
    describeStats(name: string): Promise<{ namespaces: NamespaceStats; totalVectorCount: number }>;
    embedTexts(texts: string[]): Promise<number[][]>;
    upsert(
        namespace: string,
        records: PineconeRecord<VectorMetadata>[],
    ): Promise<void>;
    sleep?(ms: number): Promise<void>;
    log?(message: string): void;
    /** Called after every durable progress mutation so CLI runs can resume safely. */
    onProgress?(progress: ReindexProgress): void | Promise<void>;
}

export type SourceOutcome =
    | { kind: "eligible"; source: ReindexSource; chunks: ReindexChunk[] }
    | { kind: "excluded"; source: ReindexSource; reason: string };

export type ReindexProgress = {
    completedChunkKeys: Record<string, true>;
    sources: Record<
        string,
        {
            expectedChunks: number;
            embeddedChunks: number;
            upsertedVectors: number;
            state: "pending" | "complete" | "failed";
            errorCode?: string;
        }
    >;
};

export type DryRunReport = {
    indexName: string;
    totalSources: number;
    eligibleSources: number;
    excludedSources: { sourceId: string; type: string; status: string; reason: string }[];
    sourcesByType: Record<string, number>;
    expectedChunks: number;
    destinationNamespaces: number;
    destinationVectors: number;
    existingChunkIds: number;
    duplicateChunkIds: number;
    unsupportedTypes: string[];
    batches: number;
};

export type MigrationReport = {
    indexName: string;
    sourcesDiscovered: number;
    sourcesEligible: number;
    sourcesCompleted: number;
    sourcesFailed: number;
    chunksExpected: number;
    vectorsUpserted: number;
    namespacesMigrated: string[];
    failures: { sourceId: string; errorCode: string }[];
};

const SUPPORTED_TYPES = new Set([
    "PDF",
    "IMAGE",
    "WEBSITE",
    "YOUTUBE",
    "TEXT",
    "MARKDOWN",
    "GOOGLE_DOC",
    "NOTION_PAGE",
    "GITHUB_REPO",
]);

export const REINDEX_BATCH_SIZE = 50;
export const MAX_REINDEX_ATTEMPTS = 3;

export function chunkKey(sourceId: string, chunkId: string): string {
    return `${sourceId}:${chunkId}`;
}

function metadataRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

/** The migration is only valid for the explicitly authorized embedding identity. */
export function assertMigrationIdentity(): void {
    if (
        EMBEDDING_PROVIDER !== "ollama" ||
        EMBEDDING_MODEL !== "nomic-embed-text" ||
        EMBEDDING_DIMENSIONS !== 768
    ) {
        throw new Error(
            "Migration requires EMBEDDING_PROVIDER=ollama, OLLAMA_EMBEDDING_MODEL=nomic-embed-text and EMBEDDING_DIMENSIONS=768.",
        );
    }
}

/** READY sources with usable chunks are eligible; terminal failures are excluded. */
export function classifySources(
    sources: ReindexSource[],
    chunks: ReindexChunk[],
    terminalSourceIds: Set<string>,
): SourceOutcome[] {
    const chunksBySource = new Map<string, ReindexChunk[]>();
    for (const chunk of chunks) {
        const list = chunksBySource.get(chunk.sourceId) ?? [];
        list.push(chunk);
        chunksBySource.set(chunk.sourceId, list);
    }

    return sources.map((source) => {
        if (source.status !== "READY") {
            return {
                kind: "excluded",
                source,
                reason: `status:${source.status}`,
            };
        }
        if (terminalSourceIds.has(source.id)) {
            return {
                kind: "excluded",
                source,
                reason: "terminal_durable_job",
            };
        }
        if (!SUPPORTED_TYPES.has(source.type)) {
            return {
                kind: "excluded",
                source,
                reason: `unsupported_type:${source.type}`,
            };
        }
        const sourceChunks = chunksBySource.get(source.id) ?? [];
        if (sourceChunks.length === 0) {
            return { kind: "excluded", source, reason: "no_chunks" };
        }
        if (sourceChunks.some((chunk) => !chunk.content.trim())) {
            return {
                kind: "excluded",
                source,
                reason: "empty_chunk_content",
            };
        }
        return { kind: "eligible", source, chunks: sourceChunks };
    });
}

/** Chunks already completed in a previous run are skipped, preserving resume safety. */
export function planBatches(
    sourceId: string,
    chunks: ReindexChunk[],
    progress: ReindexProgress,
    batchSize = REINDEX_BATCH_SIZE,
): ReindexChunk[][] {
    const pending = chunks
        .slice()
        .sort((a, b) => a.index - b.index)
        .filter((chunk) => !progress.completedChunkKeys[chunkKey(sourceId, chunk.id)]);
    const batches: ReindexChunk[][] = [];
    for (let i = 0; i < pending.length; i += batchSize) {
        batches.push(pending.slice(i, i + batchSize));
    }
    return batches;
}

/** Reproduces the application's vector identity and metadata convention. */
export function buildRecords(
    source: ReindexSource,
    chunks: ReindexChunk[],
    embeddings: number[][],
): PineconeRecord<VectorMetadata>[] {
    if (embeddings.length !== chunks.length) {
        throw new Error("Embedding count does not match chunk count");
    }
    return chunks.map((chunk, index) => {
        const vector = embeddings[index]!;
        if (vector.length !== EMBEDDING_DIMENSIONS) {
            throw new Error("Embedding dimension does not match configured dimensions");
        }
        const chunkMetadata = metadataRecord(chunk.metadata);
        const metadata: VectorMetadata = {
            workspaceId: source.workspaceId,
            sourceId: source.id,
            chunkId: chunk.id,
            chunkIndex: chunk.index,
            sourceTitle: source.title,
            sourceType: source.type,
            text: chunk.content.slice(0, 35000),
            ...getEmbeddingMetadata(),
        };
        const optionalString = [
            "contentType",
            "videoId",
            "timestamp",
            "url",
        ] as const;
        const optionalNumber = ["page", "startSeconds", "endSeconds"] as const;
        for (const key of optionalString) {
            const value = chunkMetadata[key];
            if (typeof value === "string") {
                Object.assign(metadata, { [key]: value });
            }
        }
        for (const key of optionalNumber) {
            const value = chunkMetadata[key];
            if (typeof value === "number") {
                Object.assign(metadata, { [key]: value });
            }
        }
        const record: PineconeRecord<VectorMetadata> = {
            id: chunk.id,
            values: vector,
            metadata,
        };
        return record;
    });
}

function isTransient(error: unknown): boolean {
    const status =
        typeof error === "object" && error !== null && "status" in error
            ? Number((error as { status?: unknown }).status)
            : 0;
    const code =
        typeof error === "object" && error !== null && "code" in error
            ? String((error as { code?: unknown }).code)
            : "";
    return status === 429 || status >= 500 || code === "UNAVAILABLE" || code === "RATE_LIMIT";
}

/** Bounded retry for transient provider failures only. */
export async function retryTransient<T>(
    operation: () => Promise<T>,
    deps: ReindexDeps,
): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= MAX_REINDEX_ATTEMPTS; attempt += 1) {
        try {
            return await operation();
        } catch (error) {
            lastError = error;
            if (!isTransient(error) || attempt === MAX_REINDEX_ATTEMPTS) break;
            await (deps.sleep ?? (async (ms: number) => new Promise((r) => setTimeout(r, ms))))(
                500 * 2 ** (attempt - 1),
            );
        }
    }
    throw lastError;
}

export function sanitizedErrorCode(error: unknown): string {
    if (error instanceof Error) {
        const match = error.message.match(/^[A-Z_]+/);
        if (match) return match[0];
        return error.name.slice(0, 40);
    }
    return "UNKNOWN";
}

export async function validateDestinationIndex(deps: ReindexDeps): Promise<string> {
    assertMigrationIdentity();
    const name = getPineconeIndexName();
    assertWritableIndexName(name);
    const description = await deps.describeIndex(name);
    if (!description.ready) throw new Error(`Pinecone index ${name} is not ready`);
    if (description.dimension !== EMBEDDING_DIMENSIONS) {
        throw new Error(
            `Pinecone index ${name} has ${description.dimension} dimensions; migration requires ${EMBEDDING_DIMENSIONS}.`,
        );
    }
    if (description.metric !== "cosine") {
        throw new Error(`Pinecone index ${name} has metric ${description.metric}; expected cosine.`);
    }
    return name;
}

export async function buildDryRunReport(
    deps: ReindexDeps,
    progress: ReindexProgress,
): Promise<DryRunReport> {
    const indexName = await validateDestinationIndex(deps);
    const sources = await deps.listSources();
    const chunks = await deps.listChunks(sources.map((source) => source.id));
    const terminal = await deps.listTerminalJobSourceIds();
    const outcomes = classifySources(sources, chunks, terminal);
    const eligible = outcomes.filter(
        (outcome): outcome is Extract<SourceOutcome, { kind: "eligible" }> =>
            outcome.kind === "eligible",
    );
    const stats = await deps.describeStats(indexName);
    const eligibleChunkIds = eligible.flatMap((outcome) =>
        outcome.chunks.map((chunk) => chunk.id),
    );
    const batches = eligible.reduce(
        (total, outcome) => total + planBatches(outcome.source.id, outcome.chunks, progress).length,
        0,
    );
    const sourcesByType: Record<string, number> = {};
    for (const source of sources) {
        sourcesByType[source.type] = (sourcesByType[source.type] ?? 0) + 1;
    }
    return {
        indexName,
        totalSources: sources.length,
        eligibleSources: eligible.length,
        excludedSources: outcomes
            .filter((outcome): outcome is Extract<SourceOutcome, { kind: "excluded" }> =>
                outcome.kind === "excluded",
            )
            .map((outcome) => ({
                sourceId: outcome.source.id,
                type: outcome.source.type,
                status: outcome.source.status,
                reason: outcome.reason,
            })),
        sourcesByType,
        expectedChunks: eligible.reduce((total, outcome) => total + outcome.chunks.length, 0),
        destinationNamespaces: Object.keys(stats.namespaces).length,
        destinationVectors: stats.totalVectorCount,
        existingChunkIds: Object.keys(progress.completedChunkKeys).length,
        duplicateChunkIds: eligibleChunkIds.length - new Set(eligibleChunkIds).size,
        unsupportedTypes: [
            ...new Set(
                outcomes
                    .filter(
                        (outcome): outcome is Extract<SourceOutcome, { kind: "excluded" }> =>
                            outcome.kind === "excluded" &&
                            outcome.reason.startsWith("unsupported_type:"),
                    )
                    .map((outcome) => outcome.source.type),
            ),
        ],
        batches,
    };
}

/** Executes the authorized migration. Never mutates source records or billing rows. */
export async function runReindex(
    deps: ReindexDeps,
    progress: ReindexProgress,
): Promise<MigrationReport> {
    const indexName = await validateDestinationIndex(deps);
    const sources = await deps.listSources();
    const chunks = await deps.listChunks(sources.map((source) => source.id));
    const terminal = await deps.listTerminalJobSourceIds();
    const outcomes = classifySources(sources, chunks, terminal);
    const eligible = outcomes.filter(
        (outcome): outcome is Extract<SourceOutcome, { kind: "eligible" }> =>
            outcome.kind === "eligible",
    );
    const report: MigrationReport = {
        indexName,
        sourcesDiscovered: sources.length,
        sourcesEligible: eligible.length,
        sourcesCompleted: 0,
        sourcesFailed: 0,
        chunksExpected: eligible.reduce((total, outcome) => total + outcome.chunks.length, 0),
        vectorsUpserted: 0,
        namespacesMigrated: [],
        failures: [],
    };

    for (const outcome of eligible) {
        const { source } = outcome;
        const entry = (progress.sources[source.id] ??= {
            expectedChunks: outcome.chunks.length,
            embeddedChunks: 0,
            upsertedVectors: 0,
            state: "pending",
        });
        entry.expectedChunks = outcome.chunks.length;
        const completedCount = () =>
            outcome.chunks.filter((chunk) =>
                Boolean(progress.completedChunkKeys[chunkKey(source.id, chunk.id)]),
            ).length;
        entry.embeddedChunks = completedCount();
        entry.upsertedVectors = entry.embeddedChunks;
        const batches = planBatches(source.id, outcome.chunks, progress);
        try {
            for (const batch of batches) {
                const embeddings = await retryTransient(
                    () => deps.embedTexts(batch.map((chunk) => chunk.content)),
                    deps,
                );
                const records = buildRecords(source, batch, embeddings);
                await retryTransient(() => deps.upsert(source.workspaceId, records), deps);
                for (const record of records) {
                    progress.completedChunkKeys[chunkKey(source.id, record.id)] = true;
                }
                report.vectorsUpserted += records.length;
                entry.embeddedChunks = completedCount();
                entry.upsertedVectors = entry.embeddedChunks;
                await deps.onProgress?.(progress);
            }
            entry.state = "complete";
            delete entry.errorCode;
            report.sourcesCompleted += 1;
            if (!report.namespacesMigrated.includes(source.workspaceId)) {
                report.namespacesMigrated.push(source.workspaceId);
            }
            await deps.onProgress?.(progress);
            deps.log?.(
                `source ${source.id.slice(0, 8)} complete: ${entry.upsertedVectors}/${outcome.chunks.length} vectors`,
            );
        } catch (error) {
            entry.state = "failed";
            entry.errorCode = sanitizedErrorCode(error);
            entry.embeddedChunks = completedCount();
            entry.upsertedVectors = entry.embeddedChunks;
            report.sourcesFailed += 1;
            report.failures.push({ sourceId: source.id, errorCode: entry.errorCode });
            await deps.onProgress?.(progress);
            deps.log?.(
                `source ${source.id.slice(0, 8)} failed: ${entry.errorCode} (${entry.upsertedVectors}/${outcome.chunks.length} vectors preserved in progress)`,
            );
            // Continue other sources but never report overall success.
            continue;
        }
    }
    return report;
}
