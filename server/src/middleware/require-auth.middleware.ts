import type { NextFunction, Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../lib/auth.js";
import type { Session } from "../lib/session.js";

declare module "express-serve-static-core" {
    interface Request {
        session: Session | null;
        anonymousId?: string;
    }
}

/**
 * Express middleware that optionaly fetches the Better-auth session.
 * Unlike requireAuth, this does NOT reject unauthenticated requests.
 * It attaches the session (if present) or anonymousId to req.session/req.anonymousId.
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
    // Initialize session from Better Auth if present
    let session: Session | null = null;

    if (req.headers.cookie) {
        try {
            const nodeHeaders = fromNodeHeaders({ cookie: req.headers.cookie });
            const betterAuthSession = await auth.api.getSession({
                headers: nodeHeaders,
            });
            if (betterAuthSession?.user) {
                session = betterAuthSession;
            }
        } catch {
            // Session lookup failed gracefully - continue without session
        }
    }

    // If no Better Auth session, try to get anonymous identity from cookie
    if (!session) {
        const anonymousIdCookie = req.cookies["anonymous-id"];
        if (anonymousIdCookie) {
            req.anonymousId = anonymousIdCookie;
            req.session = null;
        } else {
            // Generate a new anonymous identity
            const crypto = await import("crypto");
            const newId = crypto.randomBytes(32).toString("base64");
            req.anonymousId = newId;
            // Set cookie (will be set properly by the response handler)
            req.session = null;
        }
    } else {
        req.anonymousId = undefined;
    }

    req.session = session;
    next();
}

/**
 * Express middleware that validates the Better-auth session cookie.
 * Returns 401 if session is invalid or user is not logged in.
 * Use this only on routes that require authenticated access.
 *
 * @param req - Express request
 * @param res - Express response
 * @param next - Express next middleware function
 * @returns 401 Unauthorized if session is invalid or user is not logged in
 */
export async function requireAuth(
    req: Request,
    res: Response,
    next: NextFunction,
): Promise<void> {
    const session =
        req.session ??
        (await auth.api.getSession({
            headers: fromNodeHeaders(req.headers),
        }));

    if (!session?.user) {
        res.status(401).json({ error: "Unauthorized" });
        return;
    }

    req.session = session;
    req.anonymousId = undefined;
    next();
}

/**
 * Helper to get the workspace identity from the request.
 * Returns the session user ID or anonymous ID, whichever is available.
 */
export function getWorkspaceIdentity(req: Request): string | null {
    if (req.session?.user?.id) {
        return req.session.user.id;
    }
    if (req.anonymousId) {
        return req.anonymousId;
    }
    return null;
}

/**
 * Helper to check if the request has an authenticated user.
 */
export function isAuthenticated(req: Request): boolean {
    return !!req.session?.user;
}