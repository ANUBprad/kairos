import fs from "fs";
import path from "path";
import type { Request, Response } from "express";
import { getAnonymousIdFromCookie, setAnonymousIdCookie } from "../lib/auth.js";
import {
    createArtifactForWorkspace,
    deleteArtifactForWorkspace,
    getArtifactForWorkspace,
    listArtifactsForWorkspace,
    listLegacyArtifactsForWorkspace,
    recoverArtifactForWorkspace,
    retryArtifactForWorkspace,
} from "../services/artifact.services.js";
import { processPodcastInterruption as processPodcastInterruptionSvc } from "../services/podcast-interruption.services.js";
import { findArtifactByIdAndWorkspaceId } from "../repository/artifact.repository.js";
import { isAuthenticated } from "../middleware/require-auth.middleware.js";
import { NotFoundError } from "../types/app-error.js";
import {
    artifactIdParamSchema,
    createArtifactSchema,
    podcastInterruptionSchema,
    recoverArtifactSchema,
} from "../validators/artifact.validator.js";
import { workspaceIdParamSchema } from "../validators/workspace.validator.js";
import {
    InvalidByteRangeError,
    parseByteRange,
} from "../lib/http-range.js";

/**
 * Handles HTTP GET request to list all learning artifacts in a workspace.
 *
 * @param req - Express request with workspaceId URL param
 * @param res - Express response returning array of artifact records
 */
export async function listArtifacts(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity: string = (isAuthenticated(req) && req.anonymousId) as string;
    const artifacts = await listArtifactsForWorkspace(workspaceId, identity);
    res.json(artifacts);
}

/** Lists viewable legacy artifacts that must be recovered before generation. */
export async function listLegacyArtifacts(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity: string = (isAuthenticated(req) && req.anonymousId) as string;
    const artifacts = await listLegacyArtifactsForWorkspace(workspaceId, identity);
    res.json(artifacts);
}

/**
 * Handles HTTP GET request to retrieve a single learning artifact.
 *
 * @param req - Express request with workspaceId and artifactId URL params
 * @param res - Express response returning the artifact record
 */
export async function getArtifact(req: Request, res: Response) {
    const artifact = await findArtifactByIdAndWorkspaceId(
        req.params.artifactId as string,
        req.params.workspaceId as string,
    );
    res.json(artifact);
}

/**
 * Handles HTTP POST request to create a new artifact.
 *
 * @param req - Express request with creation payload in body
 * @param res - Express response returning the created artifact record
 */
export async function createArtifact(req: Request, res: Response) {
    const input = createArtifactSchema.parse(req.body);
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity: string = (isAuthenticated(req) && req.anonymousId) as string;
    const artifact = await createArtifactForWorkspace(workspaceId, identity, input);
    res.status(201).json(artifact);
}

/**
 * Handles HTTP DELETE request to delete an artifact.
 *
 * @param req - Express request with workspaceId and artifactId URL params
 * @param res - Express response returning 204 No Content
 */
export async function deleteArtifact(req: Request, res: Response) {
    const artifact = await findArtifactByIdAndWorkspaceId(
        req.params.artifactId as string,
        req.params.workspaceId as string,
    );
    if (!artifact) throw new NotFoundError("Artifact not found");
    const identity: string = (isAuthenticated(req) && req.anonymousId) as string;
    await deleteArtifactForWorkspace(artifact.workspaceId, artifact.id, identity);
    res.status(204).send();
}

/**
 * Handles HTTP POST request to recover a legacy artifact.
 *
 * @param req - Express request with recovery payload
 * @param res - Express response returning the recovered artifact record
 */
export async function recoverArtifact(req: Request, res: Response) {
    const input = recoverArtifactSchema.parse(req.body);
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity: string = (isAuthenticated(req) && req.anonymousId) as string;
    const artifact = await recoverArtifactForWorkspace(workspaceId, input.sourceId ?? "", identity, input.sourceIds ?? undefined);
    res.json(artifact);
}

/**
 * Handles HTTP POST request to retry a failed artifact processing.
 *
 * @param req - Express request with retry payload
 * @param res - Express response returning the retried artifact record
 */
export async function retryArtifact(req: Request, res: Response) {
    const input = recoverArtifactSchema.parse(req.body);
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity: string = (isAuthenticated(req) && req.anonymousId) as string;
    const artifact = await retryArtifactForWorkspace(workspaceId, input.sourceId ?? "", identity);
    res.json(artifact);
}

/**
 * Handles HTTP GET request to process podcast interruption.
 *
 * @param req - Express request with workspaceId and artifactId URL params
 * @param res - Express response processing the podcast
 */
export async function processPodcastInterruption(req: Request, res: Response) {
    const artifact = await findArtifactByIdAndWorkspaceId(
        req.params.artifactId as string,
        req.params.workspaceId as string,
    );
    if (!artifact) throw new NotFoundError("Artifact not found");
    const identity: string = (isAuthenticated(req) && req.anonymousId) as string;
    const { question, timestamp } = req.body;
    await processPodcastInterruptionSvc({ artifactId: artifact.id, workspaceId: artifact.workspaceId, userId: identity, question, timestamp });
    res.json({ status: "processing" });
}

export const interruptPodcast = processPodcastInterruption;
export const streamPodcastAudio = processPodcastInterruption;