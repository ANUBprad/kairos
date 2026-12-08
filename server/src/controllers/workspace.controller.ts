import type { Request, Response } from "express";
import {
    createWorkspaceForIdentity,
    deleteWorkspaceForIdentity,
    getWorkspaceByIdForIdentity,
    listWorkspacesByIdentity,
    updateWorkspaceForIdentity,
} from "../services/workspace.services.js";
import { generateAnonymousId } from "../lib/auth.js";
import { ValidationError } from "../types/app-error.js";
import { getZodFieldErrors } from "../utils/zod-error.js";
import {
    createWorkspaceSchema,
    updateWorkspaceSchema,
    workspaceIdParamSchema,
} from "../validators/workspace.validator.js";

/**
 * Validates and extracts the `workspaceId` URL parameter using Zod schema.
 *
 * @param params - Express request URL parameters object
 * @returns Parsed and validated workspaceId object
 * @throws {ValidationError} When workspaceId is invalid
 */
function parseWorkspaceId(params: Request["params"]) {
    const parsed = workspaceIdParamSchema.safeParse(params);

    if (!parsed.success) {
        throw new ValidationError(
            "Invalid workspace id",
            getZodFieldErrors(parsed.error),
        );
    }

    return parsed.data;
}

/**
 * Validates the request body for creating a new workspace.
 *
 * @param body - Raw request body
 * @returns Validated workspace creation payload
 * @throws {ValidationError} When payload fails validation constraints
 */
function parseCreateBody(body: unknown) {
    const parsed = createWorkspaceSchema.safeParse(body);

    if (!parsed.success) {
        throw new ValidationError(
            "Validation failed",
            getZodFieldErrors(parsed.error),
        );
    }

    return parsed.data;
}

/**
 * Validates the request body for updating an existing workspace.
 *
 * @param body - Raw request body
 * @returns Validated workspace update payload
 * @throws {ValidationError} When payload fails validation constraints
 */
function parseUpdateBody(body: unknown) {
    const parsed = updateWorkspaceSchema.safeParse(body);

    if (!parsed.success) {
        throw new ValidationError(
            "Validation failed",
            getZodFieldErrors(parsed.error),
        );
    }

    return parsed.data;
}

/**
 * Gets the anonymous workspace identity from the request.
 * optionalAuth guarantees one is present for /api requests.
 */
function getWorkspaceIdentityFromReq(req: Request): string {
    if (req.anonymousId) {
        return req.anonymousId;
    }
    // Defensive fallback; optionalAuth normally always supplies this.
    return generateAnonymousId();
}

/**
 * Handles HTTP GET request to list all workspaces.
 *
 * @param req - Express request with session user or anonymous identity
 * @param res - Express response object
 */
export async function listWorkspaces(req: Request, res: Response) {
    const identity = getWorkspaceIdentityFromReq(req);
    const workspaces = await listWorkspacesByIdentity(identity);
    res.json(workspaces);
}

/**
 * Handles HTTP GET request to retrieve a single workspace by ID.
 *
 * @param req - Express request containing workspaceId parameter
 * @param res - Express response object
 */
export async function getWorkspace(req: Request, res: Response) {
    const { workspaceId } = parseWorkspaceId(req.params);
    const identity = getWorkspaceIdentityFromReq(req);
    const workspace = await getWorkspaceByIdForIdentity(workspaceId, identity);
    res.json(workspace);
}

/**
 * Handles HTTP POST request to create a new workspace.
 *
 * @param req - Express request with creation payload in body
 * @param res - Express response object returning 201 Created
 */
export async function createWorkspace(req: Request, res: Response) {
    const input = parseCreateBody(req.body);
    const identity = getWorkspaceIdentityFromReq(req);
    const workspace = await createWorkspaceForIdentity(identity, input);
    res.status(201).json(workspace);
}

/**
 * Handles HTTP PATCH/PUT request to update workspace details.
 *
 * @param req - Express request with workspaceId param and update payload
 * @param res - Express response object
 */
export async function updateWorkspace(req: Request, res: Response) {
    const { workspaceId } = parseWorkspaceId(req.params);
    const input = parseUpdateBody(req.body);
    const identity = getWorkspaceIdentityFromReq(req);
    const workspace = await updateWorkspaceForIdentity(workspaceId, identity, input);
    res.json(workspace);
}

/**
 * Handles HTTP DELETE request to delete a workspace and its assets.
 *
 * @param req - Express request with workspaceId parameter
 * @param res - Express response object returning 204 No Content
 */
export async function deleteWorkspace(req: Request, res: Response) {
    const { workspaceId } = parseWorkspaceId(req.params);
    const identity = getWorkspaceIdentityFromReq(req);
    await deleteWorkspaceForIdentity(workspaceId, identity);
    res.status(204).send();
}