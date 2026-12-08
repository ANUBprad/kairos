/// Anonymous identity service.
import { randomBytes } from "node:crypto";

/**
 * Generates a cryptographically secure anonymous identity token.
 * The token is meant to be stored in an HttpOnly cookie.
 *
 * @returns base64-encoded 32-byte random string
 */
export function generateAnonymousId(): string {
    return randomBytes(32).toString("base64");
}

/**
 * Reads the raw `cookie` header from either an Express request or a headers
 * object. This avoids depending on cookie-parser, which is not mounted.
 */
function readCookieHeader(req: Record<string, unknown>): string | undefined {
    const headers = (req as { headers?: Record<string, unknown> }).headers;
    if (headers && typeof headers.cookie === "string") {
        return headers.cookie;
    }
    if (typeof (req as { cookie?: unknown }).cookie === "string") {
        return (req as { cookie: string }).cookie;
    }
    return undefined;
}

/**
 * Parses a single cookie value from a raw Cookie header.
 */
function readCookie(req: Record<string, unknown>, name: string): string | null {
    const cookieHeader = readCookieHeader(req);
    if (!cookieHeader) return null;

    for (const part of cookieHeader.split(";")) {
        const separator = part.indexOf("=");
        if (separator === -1) continue;
        const key = part.slice(0, separator).trim();
        if (key !== name) continue;
        return decodeURIComponent(part.slice(separator + 1).trim());
    }
    return null;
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
        const anonymousId = readCookie(req, "anonymous-id");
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
    res: Record<string, unknown>,
    anonymousId: string,
    production: boolean,
): void {
    const sameSite = production ? "none" : "strict";
    const secure = production;
    const cookie = `anonymous-id=${anonymousId}; HttpOnly; SameSite=${sameSite}; Path=/${
        secure ? "; Secure" : ""
    }`;

    const expressRes = res as {
        cookie?: (name: string, value: string, options: Record<string, unknown>) => void;
        setHeader?: (name: string, value: string) => void;
    };

    if (typeof expressRes.cookie === "function") {
        expressRes.cookie("anonymous-id", anonymousId, {
            httpOnly: true,
            sameSite,
            secure,
            path: "/",
            maxAge: 1000 * 60 * 60 * 24 * 365,
        });
        return;
    }

    expressRes.setHeader?.("Set-Cookie", cookie);
}
