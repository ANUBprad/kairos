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
import type { LegacyArtifact } from "../types";
import { cn } from "@/lib/utils";

export type RecoverySourceOption = {
  id: string;
  title: string;
};

interface LegacyArtifactRecoveryDialogProps {
  artifact: LegacyArtifact;
  readySources: RecoverySourceOption[];
  isSubmitting: boolean;
  onClose: () => void;
  onRecover: (artifactId: string, sourceId: string) => Promise<unknown>;
}

export function LegacyArtifactRecoveryDialog({
  artifact,
  readySources,
  isSubmitting,
  onClose,
  onRecover,
}: LegacyArtifactRecoveryDialogProps) {
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRecover = async () => {
    if (!sourceId) {
      setError("Choose exactly one READY source.");
      return;
    }

    setError(null);
    try {
      await onRecover(artifact.id, sourceId);
      onClose();
    } catch (cause: unknown) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not recover this artifact.",
      );
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="kairos-panel max-h-[90vh] overflow-y-auto bg-surface text-foreground sm:max-w-lg"
        aria-describedby="legacy-artifact-recovery-description"
      >
        <DialogHeader>
          <DialogTitle className="kairos-section-title text-xl">
            Recover legacy artifact
          </DialogTitle>
          <DialogDescription
            id="legacy-artifact-recovery-description"
            className="text-xs leading-relaxed text-muted-foreground"
          >
            This artifact cannot be regenerated because its original document
            context is ambiguous. Recovery creates a NEW artifact from exactly
            one READY source. The old artifact stays unchanged and remains
            available for historical reference.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-warning">
          <p className="font-semibold">{artifact.title}</p>
          <p className="mt-1">
            Existing content and citations are never copied into the new
            generation. The normal artifact charge, quota checks, and durable
            job path still apply.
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
                const inputId = `legacy-artifact-source-${source.id}`;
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
                      name={`legacy-artifact-source-${artifact.id}`}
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
            {isSubmitting ? "Creating…" : "Create new artifact"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
