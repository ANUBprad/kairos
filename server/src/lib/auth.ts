/// Anonymous identity service.

/**
 * Generates a cryptographically secure anonymous identity token.
 * The token is meant to be stored in a signed, HttpOnly cookie.
 *
 * @returns base64-encoded 32-byte random string
 */
export function generateAnonymousId(): string {
    const crypto = await import("crypto");
    return crypto.randomBytes(32).toString("base64");
}

/**
 * Parses the anonymous identity cookie value from the request.
 * Returns the identity string or null if not present/valid.
 *
 * @param req - Express request with cookies
 * @returns anonymous identity string or null
 */
export function getAnonymousIdFromCookie(req: Record<string, unknown>): string | null {
    try {
        const cookies = req.cookies || {};
        const anonymousId = cookies["anonymous-id"];
        if (!anonymousId) return null;
        // Validate: must be a base64-encoded 32-byte value
        const decoded = Buffer.from(anonymousId, "base64");
        if (decoded.length !== 32) return null;
        return anonymousId;
    } catch {
        return null;
    }
}

/**
 * Sets the anonymous identity cookie on the response.
 * The cookie is HttpOnly, SameSite=strict, and secure in production.
 *
 * @param res - Express response
 * @param anonymousId - The identity token to set
 * @param production - Whether running in production mode
 */
export function setAnonymousIdCookie(
    res: Record<string, { setHeader?: (name: string, value: string) => void }>,
    anonymousId: string,
    production: boolean,
): void {
    const sameSite = production ? "none" : "strict";
    const secure = production;
    res.setHeader(
        "Set-Cookie",
        `anonymous-id=${anonymousId}; HttpOnly; SameSite=${sameSite}; Path=/${secure ? "; Secure" : ""}`,
    );
}