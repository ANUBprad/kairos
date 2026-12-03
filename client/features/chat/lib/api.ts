import { apiFetch } from "@/shared/lib/api";
import type {
    ChatMessage,
    Conversation,
    LegacyConversation,
    RecoverConversationInput,
} from "./types";

function sourceScopeQuery(sourceId: string): string {
    return `?sourceId=${encodeURIComponent(sourceId)}`;
}

/** Lists read-only conversations created before source scoping. */
export function listLegacyConversations(workspaceId: string) {
    return apiFetch<LegacyConversation[]>(
        `/api/workspaces/${workspaceId}/conversations/legacy`,
    );
}

/** Reads a legacy conversation's messages without supplying a source scope. */
export function listLegacyConversationMessages(
    workspaceId: string,
    conversationId: string,
) {
    return apiFetch<ChatMessage[]>(
        `/api/workspaces/${workspaceId}/conversations/legacy/${conversationId}/messages`,
    );
}

/**
 * Creates a NEW source-bound conversation. The server never rebinds the
 * legacy record and never carries assistant evidence into the new scope.
 */
export function recoverConversation(
    workspaceId: string,
    conversationId: string,
    input: RecoverConversationInput,
) {
    return apiFetch<Conversation>(
        `/api/workspaces/${workspaceId}/conversations/${conversationId}/recover`,
        {
            method: "POST",
            body: JSON.stringify(input),
        },
    );
}

export function listConversations(workspaceId: string, sourceId: string) {
    return apiFetch<Conversation[]>(
        `/api/workspaces/${workspaceId}/conversations${sourceScopeQuery(sourceId)}`,
    );
}

export function createConversation(
    workspaceId: string,
    sourceId: string,
    title?: string,
) {
    return apiFetch<Conversation>(
        `/api/workspaces/${workspaceId}/conversations`,
        {
            method: "POST",
            body: JSON.stringify({ sourceId, ...(title ? { title } : {}) }),
        },
    );
}

export function listConversationMessages(
    workspaceId: string,
    conversationId: string,
    sourceId: string,
) {
    return apiFetch<ChatMessage[]>(
        `/api/workspaces/${workspaceId}/conversations/${conversationId}/messages${sourceScopeQuery(sourceId)}`,
    );
}

export function enhanceChatPrompt(
    workspaceId: string,
    prompt: string,
    sourceId: string,
) {
    return apiFetch<{ enhanced: string }>(
        `/api/workspaces/${workspaceId}/chat/enhance-prompt`,
        {
            method: "POST",
            body: JSON.stringify({ prompt, sourceId }),
        },
    );
}

export function deleteConversation(
    workspaceId: string,
    conversationId: string,
) {
    return apiFetch<void>(
        `/api/workspaces/${workspaceId}/conversations/${conversationId}`,
        { method: "DELETE" },
    );
}

export function clearConversationMessages(
    workspaceId: string,
    conversationId: string,
) {
    return apiFetch<void>(
        `/api/workspaces/${workspaceId}/conversations/${conversationId}/messages`,
        { method: "DELETE" },
    );
}

export function parseCitations(value: unknown): ChatMessage["citations"] {
    if (!Array.isArray(value)) {
        return null;
    }

    return value.filter(
        (item): item is NonNullable<ChatMessage["citations"]>[number] =>
            typeof item === "object" &&
            item !== null &&
            (typeof (item as { sourceId?: unknown }).sourceId === "string" ||
             typeof (item as { url?: unknown }).url === "string") &&
            typeof (item as { sourceTitle?: unknown }).sourceTitle === "string",
    );
}
