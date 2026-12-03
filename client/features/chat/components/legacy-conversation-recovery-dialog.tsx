"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Conversation, LegacyConversation } from "../types";
import { cn } from "@/lib/utils";

export type RecoverySourceOption = {
  id: string;
  title: string;
};

interface LegacyConversationRecoveryDialogProps {
  workspaceId: string;
  conversation: LegacyConversation;
  readySources: RecoverySourceOption[];
  hasUserMessages: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onRecover: (
    conversationId: string,
    sourceId: string,
    copyUserMessages: boolean,
  ) => Promise<Conversation>;
}

export function LegacyConversationRecoveryDialog({
  workspaceId,
  conversation,
  readySources,
  hasUserMessages,
  isSubmitting,
  onClose,
  onRecover,
}: LegacyConversationRecoveryDialogProps) {
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [copyUserMessages, setCopyUserMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRecover = async () => {
    if (!sourceId) {
      setError("Choose exactly one READY source.");
      return;
    }

    setError(null);
    try {
      await onRecover(conversation.id, sourceId, copyUserMessages);
      onClose();
    } catch (cause: unknown) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not recover this conversation.",
      );
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="kairos-panel max-h-[90vh] overflow-y-auto bg-surface text-foreground sm:max-w-lg"
        aria-describedby="legacy-conversation-recovery-description"
      >
        <DialogHeader>
          <DialogTitle className="kairos-section-title text-xl">
            Recover legacy conversation
          </DialogTitle>
          <DialogDescription
            id="legacy-conversation-recovery-description"
            className="text-xs leading-relaxed text-muted-foreground"
          >
            This conversation was created before single-document isolation, so
            Kairos cannot tell which document grounded it. Recovery creates a
            NEW conversation bound to one READY source. The original stays
            unchanged and remains available in legacy history.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-warning">
          <p className="font-semibold">
            {conversation.title || "Untitled conversation"}
          </p>
          <p className="mt-1">
            Previous answers, citations, and document evidence will not be
            copied. Only an explicit question-copy option below can carry your
            own user questions.
          </p>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-foreground">
            Choose one READY source
          </legend>
          {readySources.length === 0 ? (
            <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-[11px] text-warning">
              No READY source is available. Finish processing a source, then
              try again.
            </p>
          ) : (
            <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
              {readySources.map((source) => {
                const inputId = `legacy-conversation-source-${source.id}`;
                return (
                  <label
                    key={source.id}
                    htmlFor={inputId}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors motion-reduce:transition-none",
                      sourceId === source.id
                        ? "border-brand/50 bg-brand-soft text-foreground"
                        : "border-border bg-surface text-muted-foreground hover:bg-brand-quiet",
                    )}
                  >
                    <input
                      id={inputId}
                      type="radio"
                      name={`legacy-conversation-source-${workspaceId}`}
                      value={source.id}
                      checked={sourceId === source.id}
                      onChange={() => {
                        setSourceId(source.id);
                        setError(null);
                      }}
                      className="size-3.5 accent-current"
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {source.title}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>

        {hasUserMessages && (
          <label className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={copyUserMessages}
              onChange={(event) =>
                setCopyUserMessages(event.currentTarget.checked)
              }
              className="mt-0.5 size-3.5 accent-current"
            />
            <span>
              Copy my previous questions into the new conversation. Assistant
              answers, citations, and retrieved evidence are never copied.
            </span>
          </label>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[11px] text-danger"
          >
            {error}
          </p>
        )}

        <DialogFooter>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="inline-flex h-8 items-center justify-center rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:bg-brand-quiet disabled:opacity-50 motion-reduce:transition-none"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleRecover()}
            disabled={isSubmitting || !sourceId || readySources.length === 0}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-brand/40 bg-brand-soft px-3 text-xs font-semibold text-brand transition-colors hover:bg-brand/15 disabled:opacity-50 motion-reduce:transition-none"
          >
            {isSubmitting ? "Creating…" : "Create new conversation"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
