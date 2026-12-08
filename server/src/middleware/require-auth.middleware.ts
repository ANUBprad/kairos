import type { NextFunction, Request, Response } from "express";
import {
    generateAnonymousId,
    getAnonymousIdFromCookie,
    setAnonymousIdCookie,
} from "../lib/auth.js";

declare module "express-serve-static-core" {
    interface Request {
        session: null;
        anonymousId: string | null;
    }
}

function isProduction(): boolean {
    return process.env.NODE_ENV === "production";
}

/**
 * Express middleware that optionally attaches an anonymous identity to the
 * request. Unlike requireAuth, this does NOT reject unauthenticated requests.
 *
 * A new signed HttpOnly identity cookie is issued once and reused on every
 * subsequent request, so workspaces persist across reloads.
 *
 * @param req - Express request
 * @param res - Express response
 * @param next - Express next middleware function
 */
export async function optionalAuth(
    req: Request,
    res: Response,
    next: NextFunction,
): Promise<void> {
    req.session = null;

    // The global /api middleware runs first; don't mint a second identity.
    if (req.anonymousId) {
        next();
        return;
    }

    const existing = getAnonymousIdFromCookie(req as unknown as Record<string, unknown>);
    if (existing) {
        req.anonymousId = existing;
        next();
        return;
    }

    const anonymousId = generateAnonymousId();
    req.anonymousId = anonymousId;
    setAnonymousIdCookie(
        res as unknown as Record<string, unknown>,
        anonymousId,
        isProduction(),
    );
    next();
}

/**
 * Express middleware that guarantees an anonymous identity. Identity may come
 * from an earlier optionalAuth pass or from the request cookie.
 *
 * @param req - Express request
 * @param res - Express response
 * @param next - Express next middleware function
 */
export async function requireAuth(
    req: Request,
    res: Response,
    next: NextFunction,
): Promise<void> {
    if (req.anonymousId) {
        req.session = null;
        next();
        return;
    }

    const existing = getAnonymousIdFromCookie(req as unknown as Record<string, unknown>);
    if (existing) {
        req.anonymousId = existing;
        req.session = null;
        next();
        return;
    }

    res.status(401).json({ error: "Unauthorized - no anonymous identity" });
}

/**
 * Helper to get the workspace identity from the request.
 */
export function getWorkspaceIdentity(req: Request): string | null {
    return req.anonymousId;
}

/**
 * Helper to check if the request has an authenticated user.
 * Always returns false since the app uses anonymous identity only.
 */
export function isAuthenticated(_req: Request): boolean {
    return false;
}

/**
 * Sets the anonymous identity cookie on the response.
 *
 * @param res - Express response
 * @param anonymousId - The identity token to set
 * @param production - Whether running in production mode
 */
export function setAuthCookie(
    res: Response,
    anonymousId: string,
    production: boolean,
): void {
    setAnonymousIdCookie(
        res as unknown as Record<string, unknown>,
        anonymousId,
        production,
    );
}
