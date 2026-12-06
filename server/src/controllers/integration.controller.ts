import type { Request, Response } from "express";
import {
    deleteConnectedAccountByProvider,
    findConnectedAccountsByUserId,
} from "../repository/integration.repository.js";
import {
    getGoogleDriveAuthUrl,
    handleGoogleDriveCallback,
    listGoogleDriveFiles,
    importGoogleDriveFile,
} from "../services/google-drive.services.js";
import {
    getNotionAuthUrl,
    connectNotionWithToken,
    handleNotionOAuthCallback,
    listNotionPages,
    importNotionPage,
    exportArtifactToNotion,
} from "../services/notion.services.js";
import {
    getGithubAuthUrl,
    handleGithubCallback,
    importGithubRepo,
    listUserGithubRepos,
} from "../services/github.services.js";
import {
    clearOAuthStateCookie,
    getPrimaryClientUrl,
    issueOAuthState,
    readOAuthStateCookie,
    setOAuthStateCookie,
    validateReturnPath,
    verifyOAuthState,
} from "../lib/oauth-state.js";
import { logger } from "../lib/logger.js";
import { hasUsableIntegrationToken } from "../lib/integration-status.js";
import {
    getWorkspaceIdentity,
    isAuthenticated,
} from "../middleware/require-auth.middleware.js";
import { workspaceIdParamSchema } from "../validators/workspace.validator.js";
import { ValidationError } from "../types/app-error.js";
import type {
    ConnectedAccount,
    IntegrationProvider,
} from "../generated/prisma/client.js";

/** Public connected-account shape. Never includes accessToken/refreshToken. */
export type ConnectedAccountDto = Pick<
    ConnectedAccount,
    "id" | "provider" | "metadata" | "createdAt" | "updatedAt"
>;

/**
 * Builds an explicit response DTO so persisted provider credentials can never
 * leak to clients through a serialized database row.
 */
export function toConnectedAccountDto(
    account: ConnectedAccountDto,
): ConnectedAccountDto {
    return {
        id: account.id,
        provider: account.provider,
        metadata: account.metadata,
        createdAt: account.createdAt,
        updatedAt: account.updatedAt,
    };
}

type StatusAccount = Pick<
    ConnectedAccount,
    "provider" | "expiresAt" | "refreshToken" | "id" | "metadata" | "createdAt" | "updatedAt"
>;

/** A stale row is reported as disconnected with an explicit reconnect hint. */
function providerStatus(accounts: StatusAccount[], provider: IntegrationProvider) {
    const account = accounts.find((row) => row.provider === provider);
    const connected = hasUsableIntegrationToken(account);
    return {
        connected,
        needsReconnect: Boolean(account) && !connected,
        account: account ? toConnectedAccountDto(account) : null,
    };
}

/**
 * Gets the workspace identity from the request (authenticated user or anonymous).
 */
function getWorkspaceIdentity(req: Request): string {
    if (isAuthenticated(req) && req.session?.user?.id) {
        return req.session.user.id;
    }
    const anonymousId = req.anonymousId;
    if (anonymousId) {
        return anonymousId;
    }
    const crypto = await import("crypto");
    const newId = crypto.randomBytes(32).toString("base64");
    return newId;
}

/**
 * Handles HTTP GET request to list all connected third-party accounts (Google Drive, Notion) for the current identity.
 *
 * @param req - Express request with authenticated session user or anonymous identity
 * @param res - Express response returning connection status per provider
 */
export async function getConnectedIntegrations(req: Request, res: Response) {
    const identity = getWorkspaceIdentity(req);
    const accounts = await findConnectedAccountsByUserId(identity);

    res.json({
        googleDrive: providerStatus(accounts, "GOOGLE_DRIVE"),
        notion: providerStatus(accounts, "NOTION"),
        github: providerStatus(accounts, "GITHUB"),
    });
}

/**
 * Handles HTTP DELETE request to disconnect a third-party integration provider.
 *
 * @param req - Express request with provider name in params
 * @param res - Express response confirming disconnection
 */
export async function disconnectIntegration(req: Request, res: Response) {
    const { provider } = req.params;
    const provUpper = String(provider || "").toUpperCase().replace("-", "_") as IntegrationProvider;
    const identity = getWorkspaceIdentity(req);
    await deleteConnectedAccountByProvider(identity, provUpper);

    res.json({ success: true });
}

/**
 * Handles HTTP GET request to retrieve the Google OAuth authorization URL.
 *
 * @param req - Express request with session user or anonymous identity
 * @param res - Express response returning { url: string }
 */
export async function getGoogleDriveAuth(req: Request, res: Response) {
    const identity = getWorkspaceIdentity(req);
    const issued = await issueOAuthState({
        userId: identity,
        provider: "GOOGLE_DRIVE",
        returnTo: req.query.returnTo,
    });
    setOAuthStateCookie(res, "GOOGLE_DRIVE", issued.nonce);
    res.json({ url: issued.token });
}

/**
 * Handles HTTP GET request to handle the Google Drive OAuth callback.
 *
 * @param req - Express request with OAuth callback parameters
 * @param res - Express response confirming callback handling
 */
export async function handleGoogleDriveCallbackRoute(req: Request, res: Response) {
    const { code, state } = req.query;

    const verified = await verifyOAuthState({
        token: String(code),
        cookieNonce: req.cookies["oauth_state_google_drive"],
        provider: "GOOGLE_DRIVE",
    });

    res.json({ success: true, verified });
}