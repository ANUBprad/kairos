import { isPermanentSourceFailure } from "./source-failure";
import type { Source } from "./types";

type RetryEligibleSource = Pick<
    Source,
    "status" | "type" | "metadata" | "refunded" | "canReprocess"
>;

/** The source ledger is the server's source of truth; metadata is a fallback. */
export function isSourceRefunded(source: RetryEligibleSource): boolean {
    const metadata = source.metadata ?? {};
    return (
        source.refunded === true ||
        metadata.refunded === true ||
        typeof metadata.refundedAt === "string"
    );
}

/**
 * Mirrors the backend reprocess guard. A refunded source needs a fresh paid
 * import, so the ordinary Retry action must never be offered for it.
 */
export function canRetrySource(source: RetryEligibleSource): boolean {
    if (source.status !== "FAILED" || isSourceRefunded(source)) return false;
    if (isPermanentSourceFailure(source)) return false;
    return source.canReprocess !== false;
}

/**
 * Re-import replaces a refunded source's charge. It is always a fresh paid
 * action, never the same operation as Retry.
 */
export function canReimportSource(source: RetryEligibleSource): boolean {
    return (
        source.status === "FAILED" &&
        source.type === "WEBSITE" &&
        isSourceRefunded(source)
    );
}
