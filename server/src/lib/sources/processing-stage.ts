/**
 * Real processing stages reported by the source worker. These describe steps
 * that actually ran; they are not a percentage or a client-side animation
 * timeline. Terminal values are stored for completeness but the UI only shows
 * active stages while the source status is PENDING/PROCESSING.
 */
export const SOURCE_PROCESSING_STAGES = [
    "queued",
    "extracting",
    "chunking",
    "indexing",
    "ready",
    "failed",
] as const;

export type SourceProcessingStage =
    (typeof SOURCE_PROCESSING_STAGES)[number];

export function isSourceProcessingStage(
    value: unknown,
): value is SourceProcessingStage {
    return (
        typeof value === "string" &&
        (SOURCE_PROCESSING_STAGES as readonly string[]).includes(value)
    );
}

/** Ignores unknown or legacy values instead of inventing a stage. */
export function normalizeSourceProcessingStage(
    value: unknown,
): SourceProcessingStage | null {
    return isSourceProcessingStage(value) ? value : null;
}

/** Merges a reported stage into existing metadata without dropping identities. */
export function withProcessingStage(
    metadata: unknown,
    stage: SourceProcessingStage,
): Record<string, unknown> {
    const base =
        metadata && typeof metadata === "object" && !Array.isArray(metadata)
            ? { ...(metadata as Record<string, unknown>) }
            : {};
    return { ...base, processingStage: stage };
}
