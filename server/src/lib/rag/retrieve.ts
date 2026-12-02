import {
    RAG_MIN_SCORE,
    RAG_RETRIEVE_K,
    RAG_TOP_K,
    RERANK_ENABLED,
    type ChatReasoningMode,
} from "../ai-config.js";
import { embedQueryText } from "../embeddings.js";
import { logger } from "../logger.js";
import { queryWorkspaceVectors } from "../pinecone.js";
import {
    searchChunksByWorkspace,
    findChunksByWorkspaceId,
} from "../../repository/source-chunk.repository.js";
import { findSourceByIdAndWorkspaceId } from "../../repository/source.repository.js";
import {
    reconcileRetrievedChunksWithSources,
    type RetrievedChunk,
} from "./reconcile.js";
import { rerankChunks } from "./rerank.js";

export type { RetrievedChunk };

export type RetrieveTiming = {
    embedQueryMs?: number;
    pineconeQueryMs?: number;
    rerankMs?: number;
    embedCacheHit?: boolean;
    embedTokens?: number;
};

function matchToChunk(
    match: { score?: number; metadata?: Record<string, unknown> },
): RetrievedChunk | null {
    const score = match.score ?? 0;
    const metadata = match.metadata;
    if (
        !metadata ||
        typeof metadata.sourceId !== "string" ||
        typeof metadata.sourceTitle !== "string" ||
        typeof metadata.sourceType !== "string" ||
        typeof metadata.chunkId !== "string" ||
        typeof metadata.text !== "string"
    ) {
        return null;
    }

    return {
        sourceId: metadata.sourceId,
        sourceTitle: metadata.sourceTitle,
        sourceType: metadata.sourceType,
        chunkId: metadata.chunkId,
        chunkIndex: Number(metadata.chunkIndex ?? 0),
        ...(typeof metadata.page === "number" ? { page: metadata.page } : {}),
        ...(typeof metadata.timestamp === "string"
            ? { timestamp: metadata.timestamp }
            : {}),
        ...(typeof metadata.videoId === "string"
            ? { videoId: metadata.videoId }
            : {}),
        ...(typeof metadata.url === "string" ? { url: metadata.url } : {}),
        text: metadata.text,
        score,
        vectorScore: score,
    };
}

export async function retrieveWorkspaceCandidates(
    workspaceId: string,
    sourceId: string,
    query: string,
    retrieveK: number = RAG_RETRIEVE_K,
    timing?: RetrieveTiming,
): Promise<RetrievedChunk[]> {
    const chunks: RetrievedChunk[] = [];

    try {
        const embedStart = performance.now();
        const { embedding, cacheHit, promptTokens } = await embedQueryText(query, {
            workspaceId,
            sourceId,
        });
        if (timing) {
            timing.embedQueryMs = Math.round(performance.now() - embedStart);
            timing.embedCacheHit = cacheHit;
            timing.embedTokens = promptTokens;
        }

        if (embedding) {
            const pineconeStart = performance.now();
            const matches = await queryWorkspaceVectors(
                workspaceId,
                sourceId,
                embedding,
                retrieveK,
            );
            if (timing) {
                timing.pineconeQueryMs = Math.round(
                    performance.now() - pineconeStart,
                );
            }

            for (const match of matches) {
                const chunk = matchToChunk({
                    score: match.score,
                    metadata: match.metadata as Record<string, unknown>,
                });
                if (chunk) {
                    chunks.push(chunk);
                }
            }
        }
    } catch (err) {
        logger.warn("Vector retrieval notice (falling back to database source search)", {
            err,
        });
    }

    if (chunks.length > 0) {
        return reconcileRetrievedChunksWithSources(
            workspaceId,
            chunks,
            sourceId,
        );
    }

    return reconcileRetrievedChunksWithSources(
        workspaceId,
        await retrieveDatabaseFallback(workspaceId, sourceId, query),
        sourceId,
    );
}

async function retrieveDatabaseFallback(
    workspaceId: string,
    sourceId: string,
    query: string,
): Promise<RetrievedChunk[]> {
    const chunks: RetrievedChunk[] = [];

    try {
        const queryTerms = query
            .toLowerCase()
            .replace(/[^\w\s]/g, " ")
            .split(/\s+/)
            .filter((t) => t.length >= 3);

        const dbChunks = await searchChunksByWorkspace(
            workspaceId,
            sourceId,
            queryTerms,
            RAG_TOP_K,
        );

        if (dbChunks.length > 0) {
            return dbChunks.map((chunk) => {
                const meta =
                    chunk.metadata &&
                    typeof chunk.metadata === "object" &&
                    !Array.isArray(chunk.metadata)
                        ? (chunk.metadata as Record<string, unknown>)
                        : {};

                return {
                    sourceId: chunk.sourceId,
                    sourceTitle: chunk.source.title,
                    sourceType: chunk.source.type,
                    chunkId: chunk.id,
                    chunkIndex: chunk.index,
                    page: typeof meta.page === "number" ? meta.page : undefined,
                    ...(typeof meta.timestamp === "string"
                        ? { timestamp: meta.timestamp }
                        : {}),
                    ...(typeof meta.videoId === "string"
                        ? { videoId: meta.videoId }
                        : {}),
                    ...(typeof meta.url === "string" ? { url: meta.url } : {}),
                    text: chunk.content,
                    score: 0.8,
                };
            });
        }

        const recentChunks = await findChunksByWorkspaceId(
            workspaceId,
            sourceId,
            RAG_TOP_K,
        );
        if (recentChunks.length > 0) {
            return recentChunks.map((chunk) => {
                const meta =
                    chunk.metadata &&
                    typeof chunk.metadata === "object" &&
                    !Array.isArray(chunk.metadata)
                        ? (chunk.metadata as Record<string, unknown>)
                        : {};

                return {
                    sourceId: chunk.sourceId,
                    sourceTitle: chunk.source.title,
                    sourceType: chunk.source.type,
                    chunkId: chunk.id,
                    chunkIndex: chunk.index,
                    page: typeof meta.page === "number" ? meta.page : undefined,
                    ...(typeof meta.timestamp === "string"
                        ? { timestamp: meta.timestamp }
                        : {}),
                    ...(typeof meta.videoId === "string"
                        ? { videoId: meta.videoId }
                        : {}),
                    ...(typeof meta.url === "string" ? { url: meta.url } : {}),
                    text: chunk.content,
                    score: 0.5,
                };
            });
        }

        const source = await findSourceByIdAndWorkspaceId(
            sourceId,
            workspaceId,
        );
        if (
            source?.status === "READY" &&
            source.content &&
            source.content.trim().length > 0
        ) {
            chunks.push({
                sourceId: source.id,
                sourceTitle: source.title,
                sourceType: source.type,
                chunkId: `${source.id}-root`,
                chunkIndex: 0,
                text: source.content.slice(0, 2500),
                score: 0.5,
            });
        }
    } catch (fallbackErr) {
        logger.warn("Database source retrieval fallback error", { err: fallbackErr });
    }

    return chunks;
}

export async function retrieveWorkspaceContext(
    workspaceId: string,
    sourceId: string,
    query: string,
    timing?: RetrieveTiming,
): Promise<RetrievedChunk[]> {
    const candidates = await retrieveWorkspaceCandidates(
        workspaceId,
        sourceId,
        query,
        RAG_RETRIEVE_K,
        timing,
    );

    if (candidates.length === 0) {
        return candidates;
    }

    let ranked = candidates;

    if (RERANK_ENABLED && process.env.COHERE_API_KEY?.trim()) {
        const rerankStart = performance.now();
        ranked = await rerankChunks(query, candidates, RAG_TOP_K);
        if (timing) {
            timing.rerankMs = Math.round(performance.now() - rerankStart);
        }
    } else {
        ranked = candidates
            .slice()
            .sort((a, b) => b.score - a.score)
            .slice(0, RAG_TOP_K);
    }

    return ranked.filter((chunk) => chunk.score >= RAG_MIN_SCORE);
}

export function buildChatSystemPrompt(input: {
    source: { id: string; title: string; type: string };
    reasoningMode: ChatReasoningMode;
    chunks: RetrievedChunk[];
    webSearchEnabled?: boolean;
}) {
    const sections: string[] = [
        "You are Kairos, a source-grounded research assistant.",
        `Active source: "${input.source.title}" (${input.source.type}). This is the only document that may supply factual evidence in this answer.`,
        "Scope rules:",
        "- Never use another workspace source, earlier answers about another document, user memories, or general knowledge as evidence about this source.",
        "- Conversation history is context for continuity only, not proof. Re-check every factual claim against the retrieved blocks.",
        "- If the selected source does not contain the requested information, say that plainly and identify what is missing. Never fill the gap from another document.",
        "- For example, a marks card does not contain technical-project details or work experience.",
    ];

    if (input.reasoningMode === "SYSTEM_1") {
        sections.push(
            "Reasoning mode: SYSTEM_1 (quick lookup).",
            "Answer directly in 1-4 sentences. Extract only the requested fact or give a short summary.",
            "For a numeric extraction, quote the value. For a simple calculation, show the arithmetic and label the result as derived.",
        );
    } else {
        sections.push(
            "Reasoning mode: SYSTEM_2 (deep analysis).",
            "Work through the request within this single source. Use short sections when helpful.",
            "Clearly distinguish statements made in the source, calculations you derive from those statements, your interpretation, and information that is not available.",
            "Compare only facts present in this source. Do not broaden scope to make a richer answer.",
        );
    }

    sections.push(
        "Grounding and citation rules:",
        "- Every factual claim about the source must carry an inline citation such as [1] matching the numbered blocks below.",
        "- Cite the exact block that supports the claim. Do not invent citations or cite a source that is not in the blocks.",
        "- Do not add facts, names, dates, numbers, achievements, projects or qualifications that are not explicitly supported by the blocks.",
        "- If evidence is insufficient, say exactly which information is unavailable in the selected source.",
    );

    if (input.webSearchEnabled) {
        sections.push(
            "Web search is available only for a distinct current-events request outside the document. Web results are never document evidence.",
            "Label web-derived claims with [W1], [W2], etc. matching the web results.",
        );
    }

    if (input.chunks.length === 0) {
        sections.push(
            "No indexed or relevant content from the selected source was retrieved for this question.",
            "State that the selected source has no relevant indexed content for the request. Do not use general knowledge, another source, prior chat content, or web results as document evidence.",
            "Do not invent citations.",
        );
        return sections.join("\n");
    }

    const context = input.chunks
        .map((chunk, index) => {
            const location = chunk.page
                ? `, page ${chunk.page}`
                : chunk.timestamp
                  ? `, ${chunk.timestamp}`
                  : "";
            const label = `[${index + 1}] ${chunk.sourceTitle} (${chunk.sourceType})${location}`;
            return `${label}\n${chunk.text}`;
        })
        .join("\n\n");

    sections.push("Retrieved context from the selected source:", context);

    return sections.join("\n");
}
