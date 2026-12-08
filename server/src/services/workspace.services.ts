import {
    deleteWorkspaceVectors,
    isIgnorablePineconeDeleteError,
} from "../lib/pinecone.js";
import {
    createWorkspaceRecord,
    deleteWorkspaceRecord,
    findWorkspaceByIdAndUserId,
    findWorkspacesByUserId,
    updateWorkspaceRecord,
    type WorkspaceRecord,
} from "../repository/workspace.repository.js";
import { NotFoundError } from "../types/app-error.js";
import { logger } from "../lib/logger.js";
import { ensureAnonymousUser } from "../repository/user.repository.js";
import { CreateWorkspaceInput, UpdateWorkspaceInput } from "../validators/workspace.validator.js";

/**
 * Lists all workspaces for the given identity (authenticated user or anonymous).
 *
 * @param identity - User ID or anonymous identifier
 * @returns Array of workspace records ordered by recent updates
 */
export function listWorkspacesByIdentity(identity: string) {
    return findWorkspacesByUserId(identity);
}

/**
 * Retrieves a single workspace by ID and verifies ownership.
 * Works for both authenticated users and anonymous identities.
 *
 * @param workspaceId - Unique identifier of the workspace
 * @param identity - Authenticated user ID or anonymous identifier
 * @returns The matching workspace record
 * @throws {NotFoundError} When workspace does not exist or does not belong to identity
 */
export async function getWorkspaceByIdForIdentity(
    workspaceId: string,
    identity: string,
): Promise<WorkspaceRecord> {
    const workspace = await findWorkspaceByIdAndUserId(workspaceId, identity);

    if (!workspace) {
        throw new NotFoundError("Workspace not found");
    }

    return workspace;
}

/**
 * Retrieves a single workspace by ID and verifies ownership.
 * Alias for getWorkspaceByIdForIdentity.
 *
 * @param workspaceId - Unique identifier of the workspace
 * @param userId - User or anonymous identifier
 * @returns The matching workspace record
 * @throws {NotFoundError} When workspace does not exist or does not belong to user
 */
export const getWorkspaceByIdForUser = getWorkspaceByIdForIdentity;

/**
 * Creates a new workspace for the given identity (authenticated user or anonymous).
 * After creating the workspace record, also initializes the Pinecone namespace.
 *
 * @param identity - User ID or anonymous identifier
 * @param input - Workspace creation payload (title, description, icon, defaultModel)
 * @returns Newly created workspace record
 * @throws {ForbiddenError} When maximum workspace limit for identity's plan is reached
 */
export async function createWorkspaceForIdentity(
    identity: string,
    input: CreateWorkspaceInput,
) {
    // Anonymous identities have no Better Auth user row, but Workspace.userId
    // is a foreign key. Materialise a minimal owner row first.
    await ensureAnonymousUser(identity);
    const workspace = await createWorkspaceRecord(identity, input);
    // TODO: Initialize Pinecone namespace for this workspace
    return workspace;
}

/**
 * Updates properties (title, description, icon, defaultModel) of an existing workspace.
 *
 * @param workspaceId - Workspace identifier to update
 * @param identity - Authenticated user ID or anonymous identifier
 * @param input - Update payload
 * @returns Updated workspace record
 */
export async function updateWorkspaceForIdentity(
    workspaceId: string,
    identity: string,
    input: UpdateWorkspaceInput,
) {
    await getWorkspaceByIdForIdentity(workspaceId, identity);
    return updateWorkspaceRecord(workspaceId, input);
}

/**
 * Deletes a workspace, purges all its Pinecone vector embeddings, and cascades deletion across sources/artifacts.
 * Works for both authenticated users and anonymous identities.
 *
 * @param workspaceId - Workspace identifier to delete
 * @param identity - Authenticated user ID or anonymous identifier
 */
export async function deleteWorkspaceForIdentity(
    workspaceId: string,
    identity: string,
) {
    try {
        await deleteWorkspaceVectors(workspaceId);
    } catch (error) {
        if (!isIgnorablePineconeDeleteError(error)) {
            logger.error("Failed to delete Pinecone namespace", { err: error });
        }
    }

    await deleteWorkspaceRecord(workspaceId);
}