import { findSourceSummariesByWorkspaceIdAndIds } from "../../repository/source.repository.js";
export type RetrievedChunk = {
    sourceId: string;
    sourceTitle: string;
    sourceType: string;
    chunkId: string;
    chunkIndex: number;
    page?: number;
    timestamp?: string;
    videoId?: string;
    url?: string;
    text: string;
    score: number;
    vectorScore?: number;
};

type WorkspaceCitation = {
    sourceId?: string;
    sourceTitle: string;
    sourceType: string;
};

/**
 * Drops retrieved chunks whose source no longer exists and refreshes title/type from Postgres.
 */
export async function reconcileRetrievedChunksWithSources(
    workspaceId: string,
    chunks: RetrievedChunk[],
    expectedSourceId?: string,
): Promise<RetrievedChunk[]> {
    const scopedChunks = expectedSourceId
        ? chunks.filter((chunk) => chunk.sourceId === expectedSourceId)
        : chunks;

    if (scopedChunks.length === 0) {
        return scopedChunks;
    }

    const sourceIds = [...new Set(scopedChunks.map((chunk) => chunk.sourceId))];
    const sources = await findSourceSummariesByWorkspaceIdAndIds(
        workspaceId,
        sourceIds,
    );
    const byId = new Map(sources.map((source) => [source.id, source]));

    return scopedChunks
        .filter((chunk) => byId.has(chunk.sourceId))
        .map((chunk) => {
            const source = byId.get(chunk.sourceId)!;
            return {
                ...chunk,
                sourceTitle: source.title,
                sourceType: source.type,
            };
        });
}

/**
 * Removes workspace citations for deleted sources and refreshes titles from Postgres.
 * Web citations (no sourceId) are left unchanged.
 */
export async function reconcileWorkspaceCitations<T extends WorkspaceCitation>(
    workspaceId: string,
    citations: T[],
    expectedSourceId?: string,
): Promise<T[]> {
    if (citations.length === 0) {
        return citations;
    }

    const workspaceCitations = citations.filter(
        (citation) =>
            citation.sourceId &&
            citation.sourceType !== "WEB" &&
            (!expectedSourceId || citation.sourceId === expectedSourceId),
    );
    // Web citations are intentionally separate. When a source scope is active,
    // any workspace citation without a source id is untrustworthy and dropped
    // rather than passed through as if it belonged to the selected document.
    const passthrough = citations.filter(
        (citation) =>
            citation.sourceType === "WEB" ||
            (!expectedSourceId && !citation.sourceId),
    );

    if (workspaceCitations.length === 0) {
        return passthrough;
    }

    const sourceIds = [
        ...new Set(
            workspaceCitations.map((citation) => citation.sourceId as string),
        ),
    ];
    const sources = await findSourceSummariesByWorkspaceIdAndIds(
        workspaceId,
        sourceIds,
    );
    const byId = new Map(sources.map((source) => [source.id, source]));

    const kept = workspaceCitations
        .filter((citation) => byId.has(citation.sourceId!))
        .map((citation) => {
            const source = byId.get(citation.sourceId!)!;
            return {
                ...citation,
                sourceTitle: source.title,
                sourceType: source.type,
            };
        });

    return [...kept, ...passthrough];
}
