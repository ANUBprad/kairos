import type { NextFunction, Request, Response } from "express";
import { getAnonymousIdFromCookie, setAnonymousIdCookie } from "../lib/auth.js";
import { PrismaClient } from "../generated/prisma/client.js";

declare module "express-serve-static-core" {
    interface Request {
        session: null;
        anonymousId: string | null;
    }
}

/**
 * Express middleware that optionaly fetches the anonymous identity from cookie.
 * Unlike requireAuth, this does NOT reject unauthenticated requests.
 * It attaches the anonymousId to req.anonymousId.
 *
 * @param req - Express request
 * @param res - Express response
 * @param next - Express next middleware function
 * @returns always returns true (never rejects)
 */
export async function optionalAuth(
    req: Request,
    _res: Response,
    next: NextFunction,
): Promise<void> {
    // Try to get anonymous identity from cookie
    const anonymousId = getAnonymousIdFromCookie(req.headers as any);

    if (anonymousId) {
        req.anonymousId = anonymousId;
        req.session = null;
    } else {
        // Generate a new anonymous identity
        const crypto = await import("crypto");
        const newId = crypto.randomBytes(32).toString("base64");
        req.anonymousId = newId;
        // Cookie will be set by the response handler
        req.session = null;
    }

    next();
}

/**
 * Express middleware that validates the anonymous identity cookie.
 * Returns 401 if no valid anonymous identity is present.
 * Use this only on routes that require anonymous access.
 *
 * @param req - Express request
 * @param res - Express response
 * @param next - Express next middleware function
 * @returns 401 Unauthorized if no anonymous identity
 */
export async function requireAuth(
    req: Request,
    res: Response,
    next: NextFunction,
): Promise<void> {
    const anonymousId = getAnonymousIdFromCookie(req.headers as any);

    if (!anonymousId) {
        res.status(401).json({ error: "Unauthorized - no anonymous identity" });
        return;
    }

    req.anonymousId = anonymousId;
    req.session = null;
    next();
}

/**
 * Helper to get the workspace identity from the request.
 * Returns the anonymous ID, whichever is available.
 */
export function getWorkspaceIdentity(req: Request): string | null {
    if (req.anonymousId) {
        return req.anonymousId;
    }
    return null;
}

/**
 * Helper to check if the request has an authenticated user.
 * Always returns false since we use anonymous identity only.
 */
export function isAuthenticated(req: Request): boolean {
    return false;
}

/**
 * Sets the anonymous identity cookie on the response.
 * The cookie is HttpOnly, SameSite=strict, and secure in production.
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
    const sameSite = production ? "none" : "strict";
    const secure = production;
    res.cookie(
        "anonymous-id",
        anonymousId,
        {
            httpOnly: true,
            sameSite: sameSite as const,
            secure: secure,
            path: "/",
        },
    );
}