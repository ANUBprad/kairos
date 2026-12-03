"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { ChatCitation, ChatMessage, Conversation, LegacyConversation } from "../types";
import {
  listLegacyConversationMessages,
  listLegacyConversations,
  recoverConversation,
} from "../lib/api";
import { useChatPreferences } from "../stores/chat-preferences";
import { useUpgradeModal } from "@/features/billing";


export function useChat(
  workspaceId: string,
  activeSourceId?: string | null
) {
  const queryClient = useQueryClient();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [currentConversationId, setCurrentConversationId] = useState<string | undefined>(
    undefined
  );
  const [activeLegacyConversationId, setActiveLegacyConversationId] = useState<
    string | null
  >(null);
  const currentConversationIdRef = useRef<string | undefined>(undefined);
  const abortControllerRef = useRef<AbortController | null>(null);
  const scopeRef = useRef(`${workspaceId}:${activeSourceId ?? ""}`);

  useEffect(() => {
    currentConversationIdRef.current = currentConversationId;
  }, [currentConversationId]);

  const { getPrefs, setWebSearch } = useChatPreferences();
  const prefs = getPrefs(workspaceId);
  const webSearchEnabled = prefs.webSearch;

  const setWebSearchEnabled = useCallback(
    (enabled: boolean) => {
      setWebSearch(workspaceId, enabled);
    },
    [workspaceId, setWebSearch]
  );

  // Load conversations list for the active source. The server requires the
  // singular `sourceId` query param on both history endpoints.
  const conversationsQuery = useQuery({
    queryKey: ["conversations", workspaceId, activeSourceId ?? null],
    queryFn: async () => {
      if (!workspaceId || !activeSourceId) return [];
      const res = await apiClient<Conversation[]>(
        `/api/workspaces/${workspaceId}/conversations?sourceId=${encodeURIComponent(activeSourceId)}`
      );
      return Array.isArray(res) ? res : [];
    },
    enabled: !!workspaceId && !!activeSourceId,
  });

  // Legacy conversations are intentionally workspace-level and read-only. They
  // never become a source-scoped chat target without an explicit recovery.
  const legacyConversationsQuery = useQuery({
    queryKey: ["legacy-conversations", workspaceId],
    queryFn: async () => {
      if (!workspaceId) return [];
      const res = await listLegacyConversations(workspaceId);
      return Array.isArray(res) ? res : [];
    },
    enabled: !!workspaceId,
  });

  const legacyMessagesQuery = useQuery({
    queryKey: [
      "legacy-messages",
      workspaceId,
      activeLegacyConversationId,
    ],
    queryFn: async () => {
      if (!workspaceId || !activeLegacyConversationId) return [];
      const res = await listLegacyConversationMessages(
        workspaceId,
        activeLegacyConversationId,
      );
      return Array.isArray(res) ? res : [];
    },
    enabled: !!workspaceId && !!activeLegacyConversationId,
  });

  // Load messages for current conversation if selected
  const messagesQuery = useQuery({
    queryKey: [
      "messages",
      workspaceId,
      activeSourceId ?? null,
      currentConversationId,
    ],
    queryFn: async () => {
      if (!workspaceId || !activeSourceId || !currentConversationId) return [];
      const res = await apiClient<ChatMessage[]>(
        `/api/workspaces/${workspaceId}/conversations/${currentConversationId}/messages?sourceId=${encodeURIComponent(activeSourceId)}`
      );
      return Array.isArray(res) ? res : [];
    },
    enabled: !!workspaceId && !!activeSourceId && !!currentConversationId,
  });

  /* eslint-disable react-hooks/set-state-in-effect -- existing transcript hydration when the active conversation changes */
  useEffect(() => {
    if (messagesQuery.data && currentConversationId && activeSourceId) {
      setMessages(
        messagesQuery.data.map((m) => ({
          ...m,
          role: m.role.toLowerCase() as "user" | "assistant",
        }))
      );
    }
  }, [messagesQuery.data, currentConversationId, activeSourceId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Switching source aborts the in-flight stream and resets any conversation
  // selected for the previous source so it can never be reused.
  useEffect(() => {
    const scope = `${workspaceId}:${activeSourceId ?? ""}`;
    if (scopeRef.current === scope) return;
    scopeRef.current = scope;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    currentConversationIdRef.current = undefined;
    setCurrentConversationId(undefined);
    setActiveLegacyConversationId(null);
    setMessages([]);
    setIsStreaming(false);

    queryClient.removeQueries({ queryKey: ["messages", workspaceId] });
    queryClient.invalidateQueries({ queryKey: ["conversations", workspaceId] });
  }, [workspaceId, activeSourceId, queryClient]);

  const deleteConversationMutation = useMutation({
    mutationFn: async (convId: string) => {
      return await apiClient(
        `/api/workspaces/${workspaceId}/conversations/${convId}`,
        {
          method: "DELETE",
        }
      );
    },
    onSuccess: (_, convId) => {
      queryClient.invalidateQueries({
        queryKey: ["conversations", workspaceId],
      });
      if (currentConversationIdRef.current === convId) {
        currentConversationIdRef.current = undefined;
        setCurrentConversationId(undefined);
        setMessages([]);
      }
    },
  });

  const clearConversationMutation = useMutation({
    mutationFn: async (convId: string) => {
      return await apiClient(
        `/api/workspaces/${workspaceId}/conversations/${convId}/messages`,
        { method: "DELETE" }
      );
    },
    onSuccess: (_, convId) => {
      if (currentConversationIdRef.current === convId) {
        setMessages([]);
      }
      queryClient.invalidateQueries({
        queryKey: ["messages", workspaceId],
      });
    },
  });

  const recoverLegacyConversationMutation = useMutation({
    mutationFn: async ({
      conversationId,
      sourceId,
      copyUserMessages,
    }: {
      conversationId: string;
      sourceId: string;
      copyUserMessages: boolean;
    }) =>
      recoverConversation(workspaceId, conversationId, {
        sourceId,
        copyUserMessages,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["legacy-conversations", workspaceId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["conversations", workspaceId],
      });
    },
  });

  const stopStreaming = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsStreaming(false);
  }, []);

  const sendMessage = useCallback(
    async (content: string) => {
      // Every chat message is grounded in exactly one explicitly selected
      // source. Without one, do not fall back to workspace-wide context.
      if (!content.trim() || isStreaming || !activeSourceId) return;

      const activeConvId = currentConversationIdRef.current;
      const userMessageId = `user-${Date.now()}`;
      const assistantMessageId = `assistant-${Date.now()}`;

      const userMessage: ChatMessage = {
        id: userMessageId,
        conversationId: activeConvId || "",
        role: "user",
        content: content.trim(),
        createdAt: new Date().toISOString(),
      };

      const pendingAssistantMessage: ChatMessage = {
        id: assistantMessageId,
        conversationId: activeConvId || "",
        role: "assistant",
        content: "",
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, userMessage, pendingAssistantMessage]);
      setIsStreaming(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      const API_BASE_URL =
        process.env.NEXT_PUBLIC_API_URL || "http://localhost:8081";

      try {
        const payloadMessages = [...messages, userMessage].map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          parts: [{ type: "text" as const, text: m.content }],
        }));

        const response = await fetch(
          `${API_BASE_URL}/api/workspaces/${workspaceId}/chat`,
          {
            method: "POST",
            credentials: "include",
            signal: controller.signal,
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              conversationId: activeConvId,
              sourceId: activeSourceId,
              messages: payloadMessages,
              webSearch: prefs.webSearch,
            }),
          }
        );

        const newConvId =
          response.headers.get("x-conversation-id") ||
          response.headers.get("X-Conversation-Id");

        if (newConvId && newConvId !== currentConversationIdRef.current) {
          currentConversationIdRef.current = newConvId;
          setCurrentConversationId(newConvId);
          queryClient.invalidateQueries({
            queryKey: ["conversations", workspaceId, activeSourceId],
          });
        }

        if (!response.ok) {
          const errText = await response.text();
          throw new Error(errText || "Failed to stream chat response");
        }

        if (!response.body) {
          throw new Error("No response body");
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let accumulated = "";
        let buffer = "";

        const applyStreamCitations = (citations: ChatCitation[]) => {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMessageId
                ? { ...msg, citations }
                : msg,
            ),
          );
        };

        const parseLine = (rawLine: string): string | null => {
          const trimmed = rawLine.trim();
          if (!trimmed || trimmed === "data: [DONE]") return null;

          // 1. Check for SSE "data: ..." format
          if (trimmed.startsWith("data: ")) {
            const jsonStr = trimmed.slice(6).trim();
            try {
              const data = JSON.parse(jsonStr);
              if (
                data &&
                typeof data === "object" &&
                data.type === "data-rag-citations" &&
                Array.isArray(data.data)
              ) {
                applyStreamCitations(data.data as ChatCitation[]);
                return null;
              }
              if (typeof data === "string") return data;
              return (
                data.delta ??
                data.textDelta ??
                data.text ??
                data.content ??
                data.value ??
                (data.type === "text-delta" ? (data.delta || data.content || "") : "") ??
                null
              );
            } catch {
              return null;
            }
          }

          // 2. Check for AI SDK "0:..." format
          if (trimmed.startsWith("0:")) {
            try {
              const text = JSON.parse(trimmed.slice(2));
              if (typeof text === "string") return text;
            } catch {
              const raw = trimmed.slice(2);
              if (raw.startsWith('"') && raw.endsWith('"')) {
                return raw.slice(1, -1);
              }
            }
            return null;
          }

          // 3. Check for raw JSON lines {"type":"text-delta", ...}
          if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
            try {
              const data = JSON.parse(trimmed);
              if (
                data &&
                typeof data === "object" &&
                data.type === "data-rag-citations" &&
                Array.isArray(data.data)
              ) {
                applyStreamCitations(data.data as ChatCitation[]);
                return null;
              }
              if (typeof data === "string") return data;
              return (
                data.delta ??
                data.textDelta ??
                data.text ??
                data.content ??
                data.value ??
                (data.type === "text-delta" ? (data.delta || data.content || "") : "") ??
                null
              );
            } catch {
              return null;
            }
          }

          return null;
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          let updated = false;

          for (const line of lines) {
            const delta = parseLine(line);
            if (delta && typeof delta === "string" && delta.length > 0) {
              accumulated += delta;
              updated = true;
            }
          }

          if (updated) {
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMessageId
                  ? { ...msg, content: accumulated }
                  : msg
              )
            );
          }
        }

        if (buffer.trim()) {
          const delta = parseLine(buffer);
          if (delta && typeof delta === "string" && delta.length > 0) {
            accumulated += delta;
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMessageId
                  ? { ...msg, content: accumulated }
                  : msg
              )
            );
          }
        }


        queryClient.invalidateQueries({
          queryKey: ["conversations", workspaceId, activeSourceId],
        });
        queryClient.invalidateQueries({
          queryKey: ["user-usage"],
        });
        if (currentConversationIdRef.current) {
          queryClient.invalidateQueries({
            queryKey: [
              "messages",
              workspaceId,
              activeSourceId,
              currentConversationIdRef.current,
            ],
          });
        }
      } catch (err: unknown) {
        if ((err as Error)?.name === "AbortError" || (err instanceof DOMException && err.name === "AbortError")) {
          // Gracefully aborted by user clicking stop
          return;
        }
        console.error("Chat stream error:", err);
        const rawMsg = err instanceof Error ? err.message : "Error receiving AI response.";
        let errorMsg = rawMsg;
        const isLimitError =
          rawMsg.includes("limit reached") ||
          rawMsg.includes("LIMIT_REACHED") ||
          rawMsg.includes("403");

        if (isLimitError) {
          errorMsg = "Free chat limit reached (10 messages max). Please upgrade to Pro for unlimited chat.";
          useUpgradeModal.getState().openUpgradeModal({
            reason: "Free tier limit reached: Max 10 messages allowed. Upgrade to Pro for unlimited chat.",
            limitType: "messages",
          });
          queryClient.invalidateQueries({ queryKey: ["user-usage"] });
        }

        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMessageId
              ? {
                  ...msg,
                  content:
                    msg.content ||
                    `⚠️ ${errorMsg}`,
                }
              : msg
          )
        );
      } finally {
        abortControllerRef.current = null;
        setIsStreaming(false);
      }

    },
    [
      messages,
      isStreaming,
      workspaceId,
      activeSourceId,
      prefs.webSearch,
      queryClient,
    ]
  );

  const startNewChat = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    currentConversationIdRef.current = undefined;
    setCurrentConversationId(undefined);
    setActiveLegacyConversationId(null);
    setMessages([]);
  }, []);

  const selectConversation = useCallback((id: string | undefined) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setActiveLegacyConversationId(null);
    currentConversationIdRef.current = id;
    setCurrentConversationId(id);
    if (!id) {
      setMessages([]);
    }
  }, []);

  const selectLegacyConversation = useCallback((id: string) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    currentConversationIdRef.current = undefined;
    setCurrentConversationId(undefined);
    setMessages([]);
    setActiveLegacyConversationId(id);
  }, []);

  const recoverLegacyConversation = useCallback(
    async (
      conversationId: string,
      sourceId: string,
      copyUserMessages: boolean,
    ): Promise<Conversation> => {
      const recovered = await recoverLegacyConversationMutation.mutateAsync({
        conversationId,
        sourceId,
        copyUserMessages,
      });
      // The parent switches to the recovered source. That source-scope change
      // intentionally resets chat state, so do not select the new conversation
      // here: it will appear in the selected source's history once the scope
      // settles.
      setActiveLegacyConversationId(null);
      currentConversationIdRef.current = undefined;
      setCurrentConversationId(undefined);
      setMessages([]);
      return recovered;
    },
    [recoverLegacyConversationMutation],
  );

  return {
    messages,
    isStreaming,
    sendMessage,
    stopStreaming,
    startNewChat,
    webSearchEnabled,
    setWebSearchEnabled,
    conversations: conversationsQuery.data || [],
    legacyConversations: (legacyConversationsQuery.data ||
      []) as LegacyConversation[],
    legacyMessages: legacyMessagesQuery.data || [],
    activeLegacyConversationId,
    isLegacyMessagesLoading: legacyMessagesQuery.isLoading,
    selectLegacyConversation,
    recoverLegacyConversation,
    isRecoveringLegacyConversation:
      recoverLegacyConversationMutation.isPending,
    currentConversationId,
    setCurrentConversationId: selectConversation,
    deleteConversation: (convId: string) =>
      deleteConversationMutation.mutateAsync(convId).then(() => undefined),
    clearConversation: (convId: string) =>
      clearConversationMutation.mutateAsync(convId).then(() => undefined),
  };
}

