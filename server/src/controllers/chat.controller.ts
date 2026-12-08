import type { Request, Response } from "express";
import type { UIMessage } from "ai";
import {
    clearConversationMessagesForWorkspace,
    createConversationForWorkspace,
    deleteConversationForWorkspace,
    getConversationMessagesForWorkspace,
    getLegacyConversationMessagesForWorkspace,
    listConversationsForWorkspace,
    listLegacyConversationsForWorkspace,
    recoverConversationForWorkspace,
    streamWorkspaceChat as streamWorkspaceChatSvc,
} from "../services/chat.services.js";
import { enhanceChatPromptForWorkspace } from "../services/chat-prompt.services.js";
import {
    chatBodySchema,
    conversationIdParamSchema,
    createConversationSchema,
    enhancePromptSchema,
    recoverConversationSchema,
    sourceScopeQuerySchema,
} from "../validators/chat.validator.js";
import { workspaceIdParamSchema } from "../validators/workspace.validator.js";
import {
    getWorkspaceIdentity,
    isAuthenticated,
} from "../middleware/require-auth.middleware.js";
import { NotFoundError } from "../types/app-error.js";

const crypto = require("crypto");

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
    // Fallback: generate a new one if none exists
    const newId = crypto.randomBytes(32).toString("base64");
    return newId;
}

/**
 * Handles HTTP GET request to list all conversations within a workspace.
 *
 * @param req - Express request with workspaceId URL param
 * @param res - Express response returning array of conversation records
 */
export async function listConversations(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const { sourceId } = sourceScopeQuerySchema.parse(req.query);
    const identity = getWorkspaceIdentity(req);
    const conversations = await listConversationsForWorkspace(workspaceId, identity, sourceId);
    res.json(conversations);
}

/** Lists read-only conversations created before source scoping. */
export async function listLegacyConversations(req: Request, res: Response) {
    const { workspaceId } = workspaceIdParamSchema.parse(req.params);
    const identity = getWorkspaceIdentity(req);
    const conversations = await listLegacyConversationsForWorkspace(workspaceId, identity);
    res.json(conversations);
}

/** Reads messages from a legacy conversation without a source scope. */
export async function listLegacyConversationMessages(
    req: Request,
    res: Response,
) {
    const { workspaceId, conversationId } = conversationIdParamSchema.parse(req.params);
    const identity = getWorkspaceIdentity(req);
    const messages = await getLegacyConversationMessagesForWorkspace(workspaceId, conversationId, identity);
    res.json(messages);
}

/**
 * Creates a NEW source-bound conversation from a legacy one. The legacy
 * conversation is preserved unchanged.
 */
export async function recoverConversation(req: Request, res: Response) {
    const { workspaceId, conversationId } = conversationIdParamSchema.parse(req.params);
    const input = recoverConversationSchema.parse(req.body ?? {});
    const identity = getWorkspaceIdentity(req);
    const conversation = await recoverConversationForWorkspace(
        workspaceId,
        conversationId,
        identity,
        input.sourceId,
        input.copyUserMessages ?? false,
    );
    res.json(conversation);
}

/**
 * Handles HTTP GET request to stream workspace chat.
 *
 * @param req - Express request with workspaceId and conversationId URL params
 * @param res - Express response streaming chat response
 */
export async function streamWorkspaceChatHandler(req: Request, res: Response) {
    const { workspaceId, conversationId } = conversationIdParamSchema.parse(req.params);
    const identity = getWorkspaceIdentity(req);
    await streamWorkspaceChatSvc(workspaceId, conversationId, identity);
}