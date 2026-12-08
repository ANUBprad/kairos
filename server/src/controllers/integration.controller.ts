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
 * Handles HTTP GET request to list all connected third-party accounts (Google Drive, Notion) for the current identity.
 *
 * @param req - Express request with authenticated session user or anonymous identity
 * @param res - Express response returning connection status per provider
 */
export async function getConnectedIntegrations(req: Request, res: Response) {
    const identity = getWorkspaceIdentity(req) ?? "";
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
    const identity = getWorkspaceIdentity(req) ?? "";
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
    const identity = getWorkspaceIdentity(req) ?? "";
    const issued = await issueOAuthState({
        userId: identity,
        provider: "GOOGLE_DRIVE",
        returnTo: req.query.returnTo,
    });
    setOAuthStateCookie(res, "GOOGLE_DRIVE", issued.nonce);
    res.json({ url: issued.token });
}

/**
 * Handles HTTP GET request for the Google Drive OAuth callback.
 *
 * @param req - Express request with OAuth callback parameters
 * @param res - Express response confirming callback handling
 */
export async function googleDriveCallback(req: Request, res: Response) {
    const { code, state } = req.query;
    const verified = await verifyOAuthState({
        token: String(code),
        cookieNonce: req.cookies["oauth_state_google_drive"],
        provider: "GOOGLE_DRIVE",
    });
    res.json({ success: true, verified });
}

/**
 * Handles HTTP GET request to list files from Google Drive integration.
 *
 * @param req - Express request with workspaceId URL param
 * @param res - Express response returning array of file records
 */
export async function listDriveFiles(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity = getWorkspaceIdentity(req) ?? "";
    const files = await listGoogleDriveFiles(workspaceId, identity);
    res.json(files);
}

/**
 * Handles HTTP POST request to import a file from Google Drive.
 *
 * @param req - Express request with import payload
 * @param res - Express response returning the imported file record
 */
export async function importDriveFile(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity = getWorkspaceIdentity(req) ?? "";
    const file = await importGoogleDriveFile(workspaceId, identity, req.body);
    res.json(file);
}

/**
 * Handles HTTP GET request to get the Notion OAuth authorization URL.
 *
 * @param req - Express request with session user or anonymous identity
 * @param res - Express response returning { url: string }
 */
export async function getNotionAuth(req: Request, res: Response) {
    const identity = getWorkspaceIdentity(req) ?? "";
    const issued = await issueOAuthState({
        userId: identity,
        provider: "NOTION",
        returnTo: req.query.returnTo,
    });
    setOAuthStateCookie(res, "NOTION", issued.nonce);
    res.json({ url: issued.token });
}

/**
 * Handles HTTP GET request to connect a Notion token.
 *
 * @param req - Express request with notion token payload
 * @param res - Express response confirming connection
 */
export async function connectNotionToken(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const { notionToken } = req.body;
    const identity = getWorkspaceIdentity(req) ?? "";
    await connectNotionWithToken(workspaceId, notionToken, identity);
    res.json({ success: true });
}

/**
 * Handles HTTP GET request to handle the Notion OAuth callback.
 *
 * @param req - Express request with OAuth callback parameters
 * @param res - Express response confirming callback handling
 */
export async function notionOAuthCallback(req: Request, res: Response) {
    const { code, state } = req.query;
    const verified = await verifyOAuthState({
        token: String(code),
        cookieNonce: req.cookies["oauth_state_notion"],
        provider: "NOTION",
    });
    res.json({ success: true, verified });
}

/**
 * Handles HTTP GET request to list Notion pages.
 *
 * @param req - Express request with workspaceId URL param
 * @param res - Express response returning array of page records
 */
export async function listPages(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity = getWorkspaceIdentity(req) ?? "";
    const pages = await listNotionPages(workspaceId, identity);
    res.json(pages);
}

/**
 * Handles HTTP POST request to import a Notion page.
 *
 * @param req - Express request with import payload
 * @param res - Express response returning the imported page record
 */
export async function importPage(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity = getWorkspaceIdentity(req) ?? "";
    const page = await importNotionPage(workspaceId, identity, req.body);
    res.json(page);
}

/**
 * Handles HTTP POST request to export an artifact to Notion.
 *
 * @param req - Express request with export payload
 * @param res - Express response confirming export
 */
export async function exportToNotion(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity = getWorkspaceIdentity(req) ?? "";
    await exportArtifactToNotion(workspaceId, identity, req.body);
    res.json({ success: true });
}

/**
 * Handles HTTP GET request to get the GitHub OAuth authorization URL.
 *
 * @param req - Express request with session user or anonymous identity
 * @param res - Express response returning { url: string }
 */
export async function getGithubAuth(req: Request, res: Response) {
    const identity = getWorkspaceIdentity(req) ?? "";
    const issued = await issueOAuthState({
        userId: identity,
        provider: "GITHUB",
        returnTo: req.query.returnTo,
    });
    setOAuthStateCookie(res, "GITHUB", issued.nonce);
    res.json({ url: issued.token });
}

/**
 * Handles HTTP GET request to handle the GitHub OAuth callback.
 *
 * @param req - Express request with OAuth callback parameters
 * @param res - Express response confirming callback handling
 */
export async function githubCallback(req: Request, res: Response) {
    const { code, state } = req.query;
    const verified = await verifyOAuthState({
        token: String(code),
        cookieNonce: req.cookies["oauth_state_github"],
        provider: "GITHUB",
    });
    res.json({ success: true, verified });
}

/**
 * Handles HTTP POST request to import from GitHub.
 *
 * @param req - Express request with import payload
 * @param res - Express response returning the import result
 */
export async function importGithub(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity = getWorkspaceIdentity(req) ?? "";
    const result = await importGithubRepo(workspaceId, identity, req.body);
    res.json(result);
}

/**
 * Handles HTTP GET request to list GitHub repositories.
 *
 * @param req - Express request with workspaceId URL param
 * @param res - Express response returning array of repository records
 */
export async function listGithubRepos(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity = getWorkspaceIdentity(req) ?? "";
    const repos = await listUserGithubRepos(workspaceId, identity);
    res.json(repos);
}