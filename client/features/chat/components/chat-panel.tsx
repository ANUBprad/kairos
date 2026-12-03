"use client";

import React, { useState, useRef, useEffect } from "react";
import { ChatMessage } from "./chat-message";
import { ChatInput } from "./chat-input";
import {
  ChatMessage as ChatMessageType,
  Conversation,
  LegacyConversation,
} from "../types";
import {
  LegacyConversationRecoveryDialog,
  type RecoverySourceOption,
} from "./legacy-conversation-recovery-dialog";
import {
  MessageSquare,
  Plus,
  Trash2,
  HelpCircle,
  BookOpen,
  FileSearch,
  FileText,
  ChevronDown,
  Check,
  ArrowUp,
  History,
  ShieldAlert,
} from "lucide-react";
import { KairosLogo } from "@/components/brand/kairos-logo";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { scrollBehavior } from "@/lib/scroll";
import { useReducedMotion } from "motion/react";

type ChatConfirmAction = "clear" | "delete" | null;

interface ChatPanelProps {
  workspaceId: string;
  messages: ChatMessageType[];
  isStreaming: boolean;
  onSendMessage: (message: string) => void;
  onStopStreaming?: () => void;
  onNewChat: () => void;
  activeSourceId: string | null;
  activeSourceTitle?: string | null;
  onChooseSource?: () => void;
  webSearchEnabled: boolean;
  onToggleWebSearch: () => void;
  conversations: Conversation[];
  legacyConversations: LegacyConversation[];
  readySources: RecoverySourceOption[];
  currentConversationId?: string;
  activeLegacyConversationId?: string | null;
  isLegacyMessagesLoading?: boolean;
  isRecoveringConversation?: boolean;
  onSelectConversation: (id: string) => void;
  onSelectLegacyConversation: (id: string) => void;
  onRecoverConversation: (
    conversationId: string,
    sourceId: string,
    copyUserMessages: boolean,
  ) => Promise<Conversation>;
  onDeleteConversation: (id: string) => void | Promise<void>;
  onClearConversation: (id: string) => void | Promise<void>;
}

const STARTER_PROMPTS = [
  {
    icon: <BookOpen className="size-3.5 text-brand" aria-hidden="true" />,
    title: "Summarize this source",
    desc: "Key concepts from the active source",
    prompt:
      "Please provide a comprehensive and detailed summary of the key concepts in this source.",
  },
  {
    icon: <FileSearch className="size-3.5 text-brand" aria-hidden="true" />,
    title: "Key takeaways & insights",
    desc: "Five takeaways with supporting evidence",
    prompt:
      "What are the top 5 most important takeaways and insights from this source? Explain each clearly.",
  },
  {
    icon: <HelpCircle className="size-3.5 text-brand" aria-hidden="true" />,
    title: "Explore this source",
    desc: "Main themes, arguments, and open questions",
    prompt:
      "Analyze the main themes, arguments, and open questions in this source.",
  },
];

export function ChatPanel({
  workspaceId,
  messages,
  isStreaming,
  onSendMessage,
  onStopStreaming,
  onNewChat,
  activeSourceId,
  activeSourceTitle,
  onChooseSource,
  webSearchEnabled,
  onToggleWebSearch,
  conversations,
  legacyConversations,
  readySources,
  currentConversationId,
  activeLegacyConversationId,
  isLegacyMessagesLoading = false,
  isRecoveringConversation = false,
  onSelectConversation,
  onSelectLegacyConversation,
  onRecoverConversation,
  onDeleteConversation,
  onClearConversation,
}: ChatPanelProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [isConvMenuOpen, setIsConvMenuOpen] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ChatConfirmAction>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [recoveringLegacy, setRecoveringLegacy] =
    useState<LegacyConversation | null>(null);
  const convMenuRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();

  // Auto-scroll to bottom as messages stream. An explicit smooth behavior
  // overrides the CSS reduced-motion rule, so choose it from the preference.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: scrollBehavior(reduceMotion),
    });
  }, [messages, isStreaming, reduceMotion]);

  // Track scroll position for go-to-top button
  const handleScroll = () => {
    if (scrollContainerRef.current) {
      setShowScrollTop(scrollContainerRef.current.scrollTop > 150);
    }
  };

  const scrollToTop = () => {
    scrollContainerRef.current?.scrollTo({
      top: 0,
      behavior: scrollBehavior(reduceMotion),
    });
  };

  const closeConfirmDialog = () => {
    setConfirmAction(null);
    setPendingDeleteId(null);
  };

  const handleConfirmAction = async () => {
    if (confirmAction === "clear") {
      if (currentConversationId) {
        await onClearConversation(currentConversationId);
      } else {
        onNewChat();
      }
    } else if (confirmAction === "delete" && pendingDeleteId) {
      await onDeleteConversation(pendingDeleteId);
      setIsConvMenuOpen(false);
    }
    closeConfirmDialog();
  };

  // Click outside to close conversation menu
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (convMenuRef.current && !convMenuRef.current.contains(e.target as Node)) {
        setIsConvMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const currentConv = conversations.find((c) => c.id === currentConversationId);
  const currentLegacyConv = legacyConversations.find(
    (conversation) => conversation.id === activeLegacyConversationId,
  );
  const isLegacyView = Boolean(activeLegacyConversationId);
  const hasUserMessages = messages.some(
    (message) => message.role === "USER" || message.role === "user",
  );

  return (
    <div className="relative flex h-full select-text flex-col bg-panel text-foreground">
      {/* Chat sub-header */}
      <div className="flex items-center justify-between gap-2 border-b border-border bg-panel/85 px-3 py-2 backdrop-blur-sm sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
          <MessageSquare className="hidden size-4 shrink-0 text-brand sm:block" aria-hidden="true" />
          <span className="kairos-eyebrow hidden shrink-0 sm:inline">
            Chat
          </span>

          {activeSourceTitle ? (
            <span
              title={activeSourceTitle}
              className="hidden min-w-0 items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] text-muted-foreground sm:inline-flex"
            >
              <FileText className="size-3 shrink-0 text-brand" aria-hidden="true" />
              <span className="max-w-32 truncate">{activeSourceTitle}</span>
            </span>
          ) : (
            <span className="hidden shrink-0 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[10px] text-warning sm:inline">
              No source selected
            </span>
          )}

          {isLegacyView && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[10px] font-medium text-warning">
              <ShieldAlert className="size-3" aria-hidden="true" />
              Legacy · read only
            </span>
          )}

          {/* Conversation selector */}
          <div
            className="relative min-w-0 max-w-[200px] flex-1 sm:max-w-[240px]"
            ref={convMenuRef}
          >
            <button
              type="button"
              onClick={() => setIsConvMenuOpen(!isConvMenuOpen)}
              aria-expanded={isConvMenuOpen}
              aria-label="Choose conversation"
              className="flex w-full items-center justify-between gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-brand-soft/70 motion-reduce:transition-none"
            >
              <span className="truncate text-left">
                {currentLegacyConv
                  ? currentLegacyConv.title || "Legacy conversation"
                  : currentConv
                    ? currentConv.title || "Untitled Chat"
                    : "+ New Conversation"}
              </span>
              <ChevronDown
                className={cn(
                  "size-3 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
                  isConvMenuOpen && "rotate-180",
                )}
                aria-hidden="true"
              />
            </button>

            {isConvMenuOpen && (
              <div className="kairos-panel absolute left-0 top-full z-40 mt-1.5 w-64 space-y-0.5 p-1 text-xs sm:w-72">
                <button
                  type="button"
                  onClick={() => {
                    setIsConvMenuOpen(false);
                    onNewChat();
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
                    !currentConversationId && !isLegacyView
                      ? "bg-brand-soft font-semibold text-brand"
                      : "text-foreground hover:bg-brand-quiet",
                  )}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>New Conversation</span>
                </button>

                {conversations.length > 0 && (
                  <div className="max-h-48 space-y-0.5 overflow-y-auto border-t border-border pt-1">
                    {conversations.map((c) => {
                      const isActive = c.id === currentConversationId;
                      return (
                        <div
                          key={c.id}
                          className={cn(
                            "group flex items-center justify-between gap-1.5 rounded-md px-2 py-1.5 transition-colors",
                            isActive
                              ? "bg-brand-soft font-semibold text-brand"
                              : "text-foreground hover:bg-brand-quiet",
                          )}
                          onClick={() => {
                            setIsConvMenuOpen(false);
                            onSelectConversation(c.id);
                          }}
                        >
                          <span className="flex-1 truncate text-xs">
                            {c.title || "Untitled Chat"}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            {isActive && (
                              <Check className="size-3.5 text-foreground" aria-hidden="true" />
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPendingDeleteId(c.id);
                                setConfirmAction("delete");
                              }}
                              title="Delete chat"
                              aria-label={`Delete ${c.title || "untitled chat"}`}
                              className="rounded p-1 text-muted-foreground opacity-100 transition-colors hover:text-danger focus-visible:opacity-100 motion-reduce:transition-none sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                            >
                              <Trash2 className="size-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {legacyConversations.length > 0 && (
                  <div className="space-y-0.5 border-t border-border pt-1">
                    <p className="px-2 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-warning">
                      Legacy history · read only
                    </p>
                    <div className="max-h-40 space-y-0.5 overflow-y-auto">
                      {legacyConversations.map((conversation) => {
                        const isActive =
                          conversation.id === activeLegacyConversationId;
                        return (
                          <button
                            key={conversation.id}
                            type="button"
                            onClick={() => {
                              setIsConvMenuOpen(false);
                              onSelectLegacyConversation(conversation.id);
                            }}
                            className={cn(
                              "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors motion-reduce:transition-none",
                              isActive
                                ? "bg-warning/10 font-semibold text-warning"
                                : "text-muted-foreground hover:bg-warning/10 hover:text-warning",
                            )}
                          >
                            <History className="size-3 shrink-0" aria-hidden="true" />
                            <span className="min-w-0 flex-1 truncate text-xs">
                              {conversation.title || "Untitled legacy chat"}
                            </span>
                            {isActive && (
                              <Check className="size-3.5 shrink-0" aria-hidden="true" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Header actions */}
        <div className="flex shrink-0 items-center gap-1.5">
          {!isLegacyView &&
            (currentConversationId || messages.length > 0) && (
            <button
              type="button"
              onClick={() => setConfirmAction("clear")}
              title="Clear all messages in this chat"
              aria-label="Clear chat messages"
              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-danger/30 hover:bg-danger/10 hover:text-danger motion-reduce:transition-none"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Clear</span>
            </button>
          )}

          <button
            type="button"
            onClick={onNewChat}
            aria-label="Start a new chat"
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-brand-soft/70 motion-reduce:transition-none"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">New Chat</span>
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="custom-scrollbar flex-1 space-y-3 overflow-y-auto p-3 sm:p-4"
        >
          {isLegacyView && (
            <div
              role="status"
              className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2.5 text-left text-[11px] text-warning"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">Legacy conversation · read only</p>
                  <p className="mt-0.5 leading-relaxed text-warning/90">
                    This history predates single-document isolation, so it
                    cannot be continued in place. Recover it into a new
                    conversation with one READY source.
                  </p>
                </div>
                {currentLegacyConv && (
                  <button
                    type="button"
                    onClick={() => setRecoveringLegacy(currentLegacyConv)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-warning/30 bg-surface px-2 py-1 font-medium text-foreground transition-colors hover:bg-brand-quiet motion-reduce:transition-none"
                  >
                    <ShieldAlert className="size-3" aria-hidden="true" />
                    <span>Recover</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {messages.length === 0 ? (
            isLegacyView ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-3 py-8 text-center">
                {isLegacyMessagesLoading ? (
                  <>
                    <span className="kairos-eyebrow">Loading legacy history</span>
                    <p className="text-[11px] text-muted-foreground">
                      Reading the preserved transcript…
                    </p>
                  </>
                ) : (
                  <>
                    <History className="size-5 text-warning" aria-hidden="true" />
                    <p className="text-xs font-semibold text-foreground">
                      No messages in this legacy conversation
                    </p>
                    <p className="max-w-sm text-[11px] text-muted-foreground">
                      The record is preserved as-is. Recover it only if you
                      want a new conversation grounded in one selected source.
                    </p>
                  </>
                )}
              </div>
            ) : (
            <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center gap-3 px-2 py-6 text-center">
              <KairosLogo size={36} showText={false} iconClassName="text-brand" />

              <div className="space-y-1">
                <span className="kairos-eyebrow">Grounded chat</span>
                <h3 className="kairos-section-title text-base text-foreground sm:text-lg">
                  Ask anything about your source
                </h3>
                <p className="mx-auto max-w-sm text-[11px] leading-relaxed text-muted-foreground">
                  Kairos retrieves relevant excerpts from the active source and
                  answers with source citations.
                </p>
              </div>

              {!activeSourceId && (
                <div
                  role="status"
                  className="w-full rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-left text-[11px] text-warning"
                >
                  <p className="font-medium">No active source</p>
                  <p className="mt-0.5 leading-relaxed">
                    Select exactly one source in the Sources panel to ground
                    this chat.
                  </p>
                  {onChooseSource && (
                    <button
                      type="button"
                      onClick={onChooseSource}
                      className="mt-2 inline-flex items-center gap-1 rounded-md border border-warning/30 bg-surface px-2 py-1 font-medium text-foreground transition-colors hover:bg-brand-quiet motion-reduce:transition-none"
                    >
                      <FileText className="size-3" aria-hidden="true" />
                      <span>Choose a source</span>
                    </button>
                  )}
                </div>
              )}

              <div className="w-full divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
                {STARTER_PROMPTS.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onSendMessage(item.prompt)}
                    disabled={!activeSourceId}
                    title={
                      activeSourceId
                        ? item.prompt
                        : "Select a source before asking questions"
                    }
                    className={cn(
                      "flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-brand-quiet motion-reduce:transition-none",
                      !activeSourceId &&
                        "cursor-not-allowed opacity-50 hover:bg-transparent",
                    )}
                  >
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-brand-quiet">
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11px] font-medium text-foreground">
                        {item.title}
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                        {item.desc}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
            )
          ) : (
            messages.map((message, index) => (
              <ChatMessage
                key={message.id || index}
                message={message}
                isLast={index === messages.length - 1}
                isStreaming={isStreaming}
              />
            ))
          )}

          <div ref={messagesEndRef} />
        </div>

        {showScrollTop && messages.length > 0 && (
          <button
            type="button"
            onClick={scrollToTop}
            title="Go to top"
            aria-label="Scroll to top of chat"
            className="absolute bottom-3 right-3 z-20 flex size-7 items-center justify-center rounded-md border border-border bg-panel text-brand transition-colors hover:bg-brand-soft motion-reduce:transition-none"
          >
            <ArrowUp className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {isLegacyView ? (
        <div className="border-t border-border bg-panel px-3 py-3 sm:px-4 sm:py-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/30 bg-warning/10 px-3 py-2.5 text-[11px] text-warning">
            <div>
              <p className="font-semibold">Read-only legacy history</p>
              <p className="mt-0.5 text-warning/90">
                Continue in a new source-bound conversation. The original
                record is preserved.
              </p>
            </div>
            {currentLegacyConv && (
              <button
                type="button"
                onClick={() => setRecoveringLegacy(currentLegacyConv)}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-warning/40 bg-surface px-3 text-xs font-semibold text-foreground transition-colors hover:bg-brand-quiet motion-reduce:transition-none"
              >
                <ShieldAlert className="size-3.5" aria-hidden="true" />
                Recover conversation
              </button>
            )}
          </div>
        </div>
      ) : (
        <ChatInput
          workspaceId={workspaceId}
          onSendMessage={onSendMessage}
          onStopStreaming={onStopStreaming}
          isStreaming={isStreaming}
          activeSourceId={activeSourceId}
          activeSourceTitle={activeSourceTitle}
          webSearchEnabled={webSearchEnabled}
          onToggleWebSearch={onToggleWebSearch}
        />
      )}

      {recoveringLegacy && (
        <LegacyConversationRecoveryDialog
          workspaceId={workspaceId}
          conversation={recoveringLegacy}
          readySources={readySources}
          hasUserMessages={hasUserMessages}
          isSubmitting={isRecoveringConversation}
          onClose={() => setRecoveringLegacy(null)}
          onRecover={onRecoverConversation}
        />
      )}

      <AlertDialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open) {
            closeConfirmDialog();
          }
        }}
      >
        <AlertDialogContent size="default" className="sm:max-w-md">
          <AlertDialogHeader className="text-left place-items-start">
            <AlertDialogTitle>
              {confirmAction === "delete"
                ? "Delete conversation?"
                : "Clear chat messages?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction === "delete"
                ? "This will permanently remove this conversation and all of its messages. This cannot be undone."
                : "All messages in this chat will be removed. The conversation will stay in your history so you can start fresh."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
            <AlertDialogAction
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmAction()}
            >
              {confirmAction === "delete" ? "Delete" : "Clear messages"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
