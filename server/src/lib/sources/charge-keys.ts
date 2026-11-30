/**
 * A source keeps the ledger keys for its *current* charge in metadata. A normal
 * import uses the historical `<prefix>:<sourceId>` keys. A paid re-import reuses
 * the same source row but issues fresh keys so the refund/re-import cycle never
 * collides with the already-refunded charge.
 *
 * Keep this module dependency-free: the outbox, the worker and the API all use
 * it without creating an import cycle.
 */

export const SOURCE_CHARGE_PREFIX = "source-charge:";
export const SOURCE_REFUND_PREFIX = "source-refund:";

export interface SourceChargeKeys {
    chargeIdempotencyKey: string;
    refundIdempotencyKey: string;
}

function metadataRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

/**
 * Resolves the ledger keys for the source's current charge. Unknown or missing
 * metadata falls back to the deterministic first-import keys, so legacy rows
 * keep working without a migration.
 */
export function sourceChargeKeys(
    sourceId: string,
    metadata?: unknown,
): SourceChargeKeys {
    const record = metadataRecord(metadata);
    const storedCharge = record.chargeIdempotencyKey;
    const storedRefund = record.refundIdempotencyKey;

    return {
        chargeIdempotencyKey:
            typeof storedCharge === "string" &&
            storedCharge.startsWith(SOURCE_CHARGE_PREFIX)
                ? storedCharge
                : `${SOURCE_CHARGE_PREFIX}${sourceId}`,
        refundIdempotencyKey:
            typeof storedRefund === "string" &&
            storedRefund.startsWith(SOURCE_REFUND_PREFIX)
                ? storedRefund
                : `${SOURCE_REFUND_PREFIX}${sourceId}`,
    };
}

/** Keys for a fresh paid re-import of an existing source row. */
export function reimportChargeKeys(
    sourceId: string,
    attemptId: string,
): SourceChargeKeys {
    return {
        chargeIdempotencyKey: `${SOURCE_CHARGE_PREFIX}${sourceId}:reimport:${attemptId}`,
        refundIdempotencyKey: `${SOURCE_REFUND_PREFIX}${sourceId}:reimport:${attemptId}`,
    };
}
