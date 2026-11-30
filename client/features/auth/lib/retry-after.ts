/**
 * Reads the standard `Retry-After` header, with Better Auth's `X-Retry-After`
 * as a compatibility fallback. Accepts both delta-seconds and HTTP-date forms.
 */
export function parseRetryAfterSeconds(
    value: string | null | undefined,
    nowMs = Date.now(),
): number | null {
    const trimmed = value?.trim();
    if (!trimmed) return null;

    if (/^\d+$/.test(trimmed)) {
        const seconds = Number(trimmed);
        return Number.isSafeInteger(seconds) ? seconds : null;
    }

    const timestamp = Date.parse(trimmed);
    if (Number.isNaN(timestamp)) return null;
    return Math.max(0, Math.ceil((timestamp - nowMs) / 1000));
}

export function readRetryAfterSeconds(headers: Headers, nowMs = Date.now()): number | null {
    return parseRetryAfterSeconds(
        headers.get("retry-after") ?? headers.get("x-retry-after"),
        nowMs,
    );
}
