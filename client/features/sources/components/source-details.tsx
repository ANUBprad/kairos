"use client";

import React, { useState } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { ArrowLeft, Check, ExternalLink, RefreshCw, Layers, FileText, Download, Loader2 } from "lucide-react";
import { downloadImageFile } from "../lib/download-image";
import { ThemeLoader } from "@/components/ui/theme-loader";
import { CircularLoader } from "@/components/ui/circular-loader";
import {
  useReimportSource,
  useReprocessSource,
  useSource,
} from "../hooks/use-sources";
import { SOURCE_TYPE_LABELS } from "../lib/constants";
import { sourceRoutes } from "../lib/routes";
import { canReimportSource, canRetrySource } from "../lib/retry-eligibility";
import { describeSourceFailure } from "../lib/source-failure";
import {
  ACTIVE_SOURCE_PROCESSING_STAGES,
  SOURCE_PROCESSING_STAGE_LABELS,
  activeStageIndex,
  normalizeSourceProcessingStage,
} from "../lib/processing-stage";
import { MarkdownPreview } from "./markdown-preview";
import { SourceStatusBadge } from "./source-status-badge";
import { SourceTypeIcon } from "./source-type-icon";
import { cn } from "@/lib/utils";

interface SourceDetailProps {
  workspaceId: string;
  sourceId: string;
}

export function SourceDetail({ workspaceId, sourceId }: SourceDetailProps) {
  const { data: source, isLoading, error } = useSource(workspaceId, sourceId);
  const reprocessMutation = useReprocessSource(workspaceId);
  const reimportMutation = useReimportSource(workspaceId);
  const [isDownloadingImage, setIsDownloadingImage] = useState(false);

  if (isLoading) {
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center gap-3 p-12 text-muted-foreground"
        role="status"
        aria-label="Loading source details"
      >
        <ThemeLoader size={32} />
        <span className="text-xs">Loading source details...</span>
      </div>
    );
  }

  if (error || !source) {
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center gap-3 p-12 text-center"
        role="alert"
      >
        <p className="kairos-section-title text-sm text-destructive">
          Could not load source
        </p>
        <Link
          href={sourceRoutes.list(workspaceId)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand/30 hover:bg-brand-quiet hover:text-brand motion-reduce:transition-none"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to library
        </Link>
      </div>
    );
  }

  const metadata = source.metadata || {};
  const fileUrl = typeof metadata.fileUrl === "string" ? metadata.fileUrl : null;
  const fileName = typeof metadata.fileName === "string" ? metadata.fileName : null;
  const chunkCount = typeof metadata.chunkCount === "number" ? metadata.chunkCount : null;
  const failure = describeSourceFailure(source);
  const reportedStage = normalizeSourceProcessingStage(
    source.processingStage ?? metadata.processingStage,
  );
  const currentStageIndex = activeStageIndex(reportedStage);
  const isProcessing = source.status === "PENDING" || source.status === "PROCESSING";
  const canRetry = canRetrySource(source);
  const canReimport = canReimportSource(source);
  const actionError = reprocessMutation.error ?? reimportMutation.error;
  const hasActionError = Boolean(actionError);
  const actionMessage =
    actionError instanceof Error && actionError.message
      ? actionError.message
      : "The source action could not be completed. Try again.";

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5 p-4 pb-10 sm:p-6 md:p-8">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <Link
            href={sourceRoutes.list(workspaceId)}
            aria-label="Back to source library"
            className="shrink-0 rounded-lg border border-border bg-card p-2 text-muted-foreground transition-colors hover:border-brand/30 hover:bg-brand-quiet hover:text-brand motion-reduce:transition-none"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
          </Link>

          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex size-6 items-center justify-center rounded-md border border-border bg-brand-quiet">
                <SourceTypeIcon type={source.type} source={source} />
              </div>
              <h2 className="kairos-section-title truncate text-lg text-primary">
                {source.title}
              </h2>
              <SourceStatusBadge status={source.status} />
            </div>

            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{SOURCE_TYPE_LABELS[source.type]}</span>
              <span>·</span>
              <span>
                Added {formatDistanceToNow(new Date(source.createdAt), { addSuffix: true })}
              </span>
              {chunkCount !== null && (
                <>
                  <span>·</span>
                  <span className="flex items-center gap-1">
                    <Layers className="size-3" aria-hidden="true" />
                    {chunkCount} chunks indexed
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        {canRetry ? (
          <button
            type="button"
            onClick={() => reprocessMutation.mutate(source.id)}
            disabled={reprocessMutation.isPending || reimportMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand/30 hover:bg-brand-quiet hover:text-brand disabled:opacity-50 motion-reduce:transition-none"
          >
            <RefreshCw
              className={cn(
                "size-3.5",
                reprocessMutation.isPending && "motion-safe:animate-spin"
              )}
              aria-hidden="true"
            />
            {reprocessMutation.isPending ? "Retrying…" : "Retry"}
          </button>
        ) : canReimport ? (
          <button
            type="button"
            onClick={() => reimportMutation.mutate(source.id)}
            disabled={reprocessMutation.isPending || reimportMutation.isPending}
            title={failure?.message}
            className="inline-flex items-center gap-1.5 rounded-lg border border-warning/30 bg-warning/10 px-3 py-1.5 text-xs font-medium text-warning transition-colors hover:bg-warning/20 disabled:opacity-50 motion-reduce:transition-none"
          >
            <RefreshCw
              className={cn(
                "size-3.5",
                reimportMutation.isPending && "motion-safe:animate-spin"
              )}
              aria-hidden="true"
            />
            {reimportMutation.isPending ? "Re-importing…" : "Re-import"}
          </button>
        ) : null}
      </div>

      {hasActionError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
        >
          {actionMessage}
        </div>
      )}

      {/* External URL if present */}
      {source.url && source.type !== "IMAGE" && (
        <div className="kairos-inset flex items-center gap-2 rounded-lg p-3 text-xs text-muted-foreground">
          <ExternalLink className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
          <span className="shrink-0">URL:</span>
          <a
            href={source.url}
            target="_blank"
            rel="noreferrer"
            className="truncate text-brand underline underline-offset-4 hover:no-underline"
          >
            {source.url}
          </a>
        </div>
      )}

      {/* PDF file info */}
      {source.type === "PDF" && fileUrl && (
        <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4 text-xs shadow-[var(--shadow-panel)]">
          <div className="flex items-center gap-2">
            <FileText className="size-4 text-brand" aria-hidden="true" />
            <div>
              <p className="font-medium text-primary">{fileName || "Uploaded PDF"}</p>
              <p className="text-[11px] text-muted-foreground">
                Ready for grounded queries
              </p>
            </div>
          </div>
          <a
            href={fileUrl}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-brand/30 bg-brand-soft px-3 py-1.5 font-medium text-brand transition-colors hover:bg-brand-soft/70 motion-reduce:transition-none"
          >
            Open PDF
          </a>
        </div>
      )}

      {source.type === "IMAGE" && fileUrl && (
        <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-panel)]">
          <div className="flex items-center justify-between gap-2 text-xs">
            <p className="font-medium text-primary">{fileName || "Uploaded image"}</p>
            <button
              type="button"
              disabled={isDownloadingImage}
              onClick={async () => {
                setIsDownloadingImage(true);
                try {
                  await downloadImageFile(
                    fileUrl,
                    fileName || source.title,
                  );
                } catch {
                  window.open(fileUrl, "_blank", "noopener,noreferrer");
                } finally {
                  setIsDownloadingImage(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand/30 bg-brand-soft px-3 py-1.5 font-medium text-brand transition-colors hover:bg-brand-soft/70 disabled:opacity-50 motion-reduce:transition-none"
            >
              {isDownloadingImage ? (
                <Loader2
                  className="size-3.5 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <Download className="size-3.5" aria-hidden="true" />
              )}
              Download image
            </button>
          </div>
          <img
            src={fileUrl}
            alt={source.title}
            className="max-h-80 w-full rounded-lg border border-border bg-brand-quiet object-contain"
          />
        </div>
      )}

      {/* Main Content / Status State */}
      {isProcessing ? (
        <div
          className="space-y-4 rounded-2xl border border-dashed border-border bg-brand-quiet p-6 text-center sm:p-12"
          role="status"
        >
          <CircularLoader size={36} className="mx-auto text-brand" />
          <p className="kairos-section-title text-sm text-primary">
            Processing source
          </p>
          {currentStageIndex >= 0 ? (
            <ol
              className="mx-auto flex max-w-xl flex-wrap items-center justify-center gap-2"
              aria-label="Processing stages"
            >
              {ACTIVE_SOURCE_PROCESSING_STAGES.map((stage, index) => {
                const complete = index < currentStageIndex;
                const current = index === currentStageIndex;
                return (
                  <li
                    key={stage}
                    aria-current={current ? "step" : undefined}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px]",
                      complete && "border-success/30 bg-success/10 text-success",
                      current && "border-brand/40 bg-brand-soft text-brand",
                      !complete && !current && "border-border bg-surface text-muted-foreground",
                    )}
                  >
                    <span
                      className="flex size-4 items-center justify-center rounded-full border border-current text-[9px]"
                      aria-hidden="true"
                    >
                      {complete ? <Check className="size-2.5" /> : index + 1}
                    </span>
                    {SOURCE_PROCESSING_STAGE_LABELS[stage]}
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Waiting for the worker to report its current step.
            </p>
          )}
          <p className="text-[11px] text-muted-foreground">
            Stages come from the processing worker. This page refreshes automatically while work is running.
          </p>
        </div>
      ) : source.status === "FAILED" ? (
        <div
          className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-xs text-destructive"
          role="alert"
        >
          <p className="font-semibold">Processing failed</p>
          <p className="text-muted-foreground">
            {failure?.message ??
              "Processing stopped before this source was ready for grounded answers."}
          </p>
        </div>
      ) : source.content ? (
        <div className="space-y-2">
          <h3 className="kairos-eyebrow">Extracted content</h3>
          <MarkdownPreview content={source.content} />
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border bg-brand-quiet p-8 text-center text-xs text-muted-foreground">
          No extracted content available for this source.
        </div>
      )}
    </div>
  );
}
