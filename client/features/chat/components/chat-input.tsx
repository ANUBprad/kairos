"use client";

import React, { useState, useRef, useEffect } from "react";
import { AlertCircle, ArrowUp, FileText, Globe, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CircularLoader } from "@/components/ui/circular-loader";
import {
  CREDIT_COSTS,
  formatUtcInstant,
  useUsage,
  useUpgradeModal,
} from "@/features/billing";
import { enhanceChatPrompt } from "../lib/api";
import { ApiError } from "@/shared/lib/api";
import { toast } from "@/components/ui/toast";

interface ChatInputProps {
  workspaceId: string;
  onSendMessage: (message: string) => void;
  onStopStreaming?: () => void;
  isStreaming: boolean;
  activeSourceId: string | null;
  activeSourceTitle?: string | null;
  webSearchEnabled: boolean;
  onToggleWebSearch: () => void;
}

export function ChatInput({
  workspaceId,
  onSendMessage,
  onStopStreaming,
  isStreaming,
  activeSourceId,
  activeSourceTitle,
  webSearchEnabled,
  onToggleWebSearch,
}: ChatInputProps) {
  const [input, setInput] = useState("");
  const [isEnhancing, setIsEnhancing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputRef = useRef("");
  const enhanceRequestRef = useRef(0);
  const {
    credits,
    windowCredits,
    paidCredits,
    nextCreditResetAt,
    bypassCredits,
  } = useUsage();
  const { openUpgradeModal } = useUpgradeModal();

  const isOutOfCredits =
    !bypassCredits && credits < CREDIT_COSTS.CHAT_MESSAGE;

  const updateInput = (value: string) => {
    inputRef.current = value;
    setInput(value);
  };

  // Auto-grow without a hard cap so longer queries remain fully visible.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.max(56, textarea.scrollHeight)}px`;
  }, [input]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (
      !input.trim() ||
      isStreaming ||
      isOutOfCredits ||
      isEnhancing ||
      !activeSourceId
    ) {
      return;
    }

    if (isOutOfCredits) {
      const resetHint = nextCreditResetAt
        ? ` The next free-window reset is ${formatUtcInstant(nextCreditResetAt)}; paid top-ups never expire.`
        : " Paid top-ups never expire.";
      openUpgradeModal({
        reason: `You need at least ${CREDIT_COSTS.CHAT_MESSAGE} credit to send a chat message.${resetHint}`,
        limitType: "credits",
        requiredCredits: CREDIT_COSTS.CHAT_MESSAGE,
        currentCredits: credits,
      });
      return;
    }

    onSendMessage(input);
    updateInput("");
  };

  const handleEnhance = async () => {
    const current = input.trim();
    if (
      !current ||
      isEnhancing ||
      isStreaming ||
      isOutOfCredits ||
      !activeSourceId
    ) {
      return;
    }

    const requestId = ++enhanceRequestRef.current;
    setIsEnhancing(true);

    try {
      const { enhanced } = await enhanceChatPrompt(
        workspaceId,
        current,
        activeSourceId,
      );

      // Never replace text the user changed while the request was in flight.
      if (
        requestId !== enhanceRequestRef.current ||
        inputRef.current.trim() !== current
      ) {
        return;
      }
      updateInput(enhanced);
    } catch (err) {
      if (requestId !== enhanceRequestRef.current) return;
      const rateLimited = err instanceof ApiError && err.status === 429;
      toast.add({
        title: rateLimited ? "Enhancement is rate limited" : "Could not enhance query",
        description: rateLimited
          ? "Please wait a moment and try again. Your query is unchanged."
          : err instanceof Error && err.message
            ? err.message
            : "Enhancement is unavailable right now. Your query is unchanged.",
        type: "error",
      });
    } finally {
      if (requestId === enhanceRequestRef.current) {
        setIsEnhancing(false);
      }
    }
  };

  const canEnhance =
    input.trim().length > 0 &&
    !isStreaming &&
    !isOutOfCredits &&
    Boolean(activeSourceId);
  const showEnhanceAction = canEnhance && !isEnhancing;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="border-t border-border bg-panel px-3 pb-3 pt-3 sm:px-4 sm:pb-4 sm:pt-4">
      <div
        role={activeSourceId ? undefined : "status"}
        className={cn(
          "mb-2 flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]",
          activeSourceId
            ? "border-border bg-muted/40 text-muted-foreground"
            : "border-warning/30 bg-warning/10 text-warning",
        )}
      >
        {activeSourceId ? (
          <FileText className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
        ) : (
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="min-w-0 truncate">
          {activeSourceId ? (
            <>
              <span className="font-medium text-foreground">Active source:</span>{" "}
              {activeSourceTitle || "Selected source"}
            </>
          ) : (
            "Select a source in the Sources panel to start chatting."
          )}
        </span>
      </div>

      {isOutOfCredits && (
        <div
          role="status"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/25 bg-warning/5 px-3 py-2 text-[11px] leading-relaxed text-foreground"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Zap className="size-3.5 shrink-0 text-warning" aria-hidden="true" />
            <span className="min-w-0">
              No credits left ({windowCredits} free-window, {paidCredits} paid).
              Chats cost {CREDIT_COSTS.CHAT_MESSAGE} credit
              {nextCreditResetAt
                ? `; next reset ${formatUtcInstant(nextCreditResetAt)}`
                : ""}
              .
            </span>
          </div>
          <Button
            type="button"
            size="xs"
            variant="default"
            onClick={() =>
              openUpgradeModal({
                reason: `You need credits to send chat messages.${
                  nextCreditResetAt
                    ? ` Next free-window reset: ${formatUtcInstant(nextCreditResetAt)}.`
                    : ""
                } Paid top-ups never expire.`,
                limitType: "credits",
                requiredCredits: CREDIT_COSTS.CHAT_MESSAGE,
                currentCredits: credits,
              })
            }
            className="shrink-0 gap-1"
          >
            Top Up Credits
          </Button>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-border bg-surface p-1 shadow-[var(--shadow-panel)] transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15 motion-reduce:transition-none"
      >
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => updateInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            isOutOfCredits
              ? "Top up your credits to send messages..."
              : activeSourceId
                ? activeSourceTitle
                  ? `Ask a question about "${activeSourceTitle}"...`
                  : "Ask a question about the active source..."
                : "Select a source to start chatting..."
          }
          rows={1}
          disabled={isStreaming || isOutOfCredits || !activeSourceId}
          aria-label="Chat message"
          className="block min-h-14 w-full resize-none bg-transparent px-3.5 pb-2 pt-3.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:px-4 sm:pt-4"
        />

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-2.5 pb-2 pt-1 sm:px-3.5">
          <div className="flex min-w-0 items-center">
            <button
              type="button"
              onClick={onToggleWebSearch}
              title="Toggle Tavily live web search"
              aria-pressed={webSearchEnabled}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium transition-colors motion-reduce:transition-none",
                webSearchEnabled
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-brand-quiet hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              )}
            >
              <Globe className="size-3.5" aria-hidden="true" />
              <span>Web search</span>
            </button>
          </div>

          <div className="ml-auto flex items-center gap-3">
            {showEnhanceAction && (
              <button
                type="button"
                onClick={() => void handleEnhance()}
                disabled={isEnhancing}
                title="Improve clarity while preserving your meaning"
                className="rounded-sm text-[12px] font-normal italic text-muted-foreground underline-offset-4 transition-colors hover:text-brand hover:underline focus-visible:outline-none focus-visible:text-brand focus-visible:ring-2 focus-visible:ring-ring/40 motion-reduce:transition-none"
              >
                Enhance with AI
              </button>
            )}

            {canEnhance && isEnhancing && (
              <span
                role="status"
                aria-live="polite"
                aria-label="Enhancing query"
                className="inline-flex items-center gap-1.5 text-[11px] italic text-muted-foreground"
              >
                <CircularLoader
                  size={12}
                  className="motion-reduce:animate-none"
                />
                Enhancing
              </span>
            )}

            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                title="Stop generating"
                aria-label="Stop generating"
                className="flex size-9 items-center justify-center rounded-xl bg-foreground text-background transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 motion-reduce:transition-none"
              >
                <span
                  className="size-2.5 rounded-sm bg-background"
                  aria-hidden="true"
                />
              </button>
            ) : (
              <button
                type="submit"
                disabled={
                  !input.trim() ||
                  isOutOfCredits ||
                  isEnhancing ||
                  !activeSourceId
                }
                title={
                  !activeSourceId
                    ? "Select a source first"
                    : isOutOfCredits
                      ? "Top up credits to send messages"
                      : `Send message (${CREDIT_COSTS.CHAT_MESSAGE} credit)`
                }
                aria-label="Send message"
                className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
              >
                <ArrowUp className="size-4 stroke-[2.5]" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
