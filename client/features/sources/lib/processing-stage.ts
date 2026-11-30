/**
 * Client view of the stages the server worker actually reports. Stage order is
 * the order of execution in the source pipeline; it is not a timer or a
 * percentage. Unknown or legacy values stay unreported rather than guessed.
 */
export const SOURCE_PROCESSING_STAGES = [
    "queued",
    "extracting",
    "chunking",
    "indexing",
    "ready",
    "failed",
] as const;

export const ACTIVE_SOURCE_PROCESSING_STAGES = [
    "queued",
    "extracting",
    "chunking",
    "indexing",
] as const;

export type SourceProcessingStage =
    (typeof SOURCE_PROCESSING_STAGES)[number];

export const SOURCE_PROCESSING_STAGE_LABELS: Record<
    SourceProcessingStage,
    string
> = {
    queued: "Queued",
    extracting: "Extracting",
    chunking: "Chunking",
    indexing: "Indexing",
    ready: "Ready",
    failed: "Failed",
};

export function normalizeSourceProcessingStage(
    value: unknown,
): SourceProcessingStage | null {
    return typeof value === "string" &&
        (SOURCE_PROCESSING_STAGES as readonly string[]).includes(value)
        ? (value as SourceProcessingStage)
        : null;
}

/** -1 means the worker has not reported an active stage yet. */
export function activeStageIndex(stage: SourceProcessingStage | null): number {
    if (!stage) return -1;
    return (ACTIVE_SOURCE_PROCESSING_STAGES as readonly string[]).indexOf(stage);
}
