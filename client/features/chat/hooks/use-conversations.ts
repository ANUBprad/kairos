"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    createConversation,
    deleteConversation,
    listConversationMessages,
    listConversations,
    parseCitations,
} from "../lib/api";

export function chatKeys(workspaceId: string) {
    return {
        all: ["chat", workspaceId] as const,
        conversations: (sourceId: string | null) =>
            ["chat", workspaceId, "conversations", sourceId] as const,
        messages: (sourceId: string | null, conversationId: string) =>
            ["chat", workspaceId, "messages", sourceId, conversationId] as const,
    };
}

export function useConversations(
    workspaceId: string,
    sourceId: string | null,
) {
    return useQuery({
        queryKey: chatKeys(workspaceId).conversations(sourceId),
        queryFn: () =>
            sourceId
                ? listConversations(workspaceId, sourceId)
                : Promise.resolve([]),
        enabled: Boolean(workspaceId) && Boolean(sourceId),
    });
}

export function useConversationMessages(
    workspaceId: string,
    sourceId: string | null,
    conversationId: string | null,
) {
    return useQuery({
        queryKey: chatKeys(workspaceId).messages(
            sourceId,
            conversationId ?? "none",
        ),
        queryFn: () =>
            sourceId && conversationId
                ? listConversationMessages(
                      workspaceId,
                      conversationId,
                      sourceId,
                  )
                : Promise.resolve([]),
        enabled:
            Boolean(workspaceId) &&
            Boolean(sourceId) &&
            Boolean(conversationId),
    });
}

export function useCreateConversation(
    workspaceId: string,
    sourceId: string | null,
) {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (title?: string) => {
            if (!sourceId) {
                throw new Error("Select a source before starting a conversation.");
            }
            return createConversation(workspaceId, sourceId, title);
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({
                queryKey: chatKeys(workspaceId).all,
            });
        },
    });
}

export function useDeleteConversation(workspaceId: string) {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (conversationId: string) =>
            deleteConversation(workspaceId, conversationId),
        onSuccess: () => {
            void queryClient.invalidateQueries({
                queryKey: chatKeys(workspaceId).all,
            });
        },
    });
}

export function buildCitationMap(messages: Awaited<ReturnType<typeof listConversationMessages>>) {
    const map: Record<string, NonNullable<ReturnType<typeof parseCitations>>> =
        {};

    for (const message of messages) {
        if (message.role === "ASSISTANT" || message.role === "assistant") {
            const citations = parseCitations(message.citations);
            if (citations?.length) {
                map[message.id] = citations;
            }
        }
    }

    return map;
}
