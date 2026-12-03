"use client";

import React, { use, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, FileText, Sparkles } from "lucide-react";
import { KairosLogo } from "@/components/brand/kairos-logo";
import { ThemeLoader } from "@/components/ui/theme-loader";
import { StudioPanel, useArtifacts } from "@/features/learn";
import { useSources } from "@/features/sources";
import {
  parsePersistedSourceId,
  pruneSelectedSourceId,
  selectedSourceStorageKey,
} from "@/features/workspaces/lib/source-selection";

interface WorkspaceLearnPageProps {
  params: Promise<{
    workspaceId: string;
  }>;
}

export default function WorkspaceLearnPage({
  params,
}: WorkspaceLearnPageProps) {
  const { workspaceId } = use(params);

  const sourcesQuery = useSources(workspaceId);
  const sources = useMemo(() => sourcesQuery.data || [], [sourcesQuery.data]);
  const readySourceIds = useMemo(
    () => sources.filter((source) => source.status === "READY").map((source) => source.id),
    [sources],
  );
  const storageKey = useMemo(
    () => selectedSourceStorageKey(workspaceId),
    [workspaceId],
  );

  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const selectionWorkspaceRef = useRef<string | null>(null);

  // Restore the same workspace-scoped single source the workspace uses. Never
  // auto-select the first source; without an explicit choice, prompt instead.
  useEffect(() => {
    if (sourcesQuery.isLoading) return;

    if (selectionWorkspaceRef.current !== workspaceId) {
      selectionWorkspaceRef.current = workspaceId;
      let saved: string | null = null;
      if (typeof window !== "undefined") {
        try {
          saved = localStorage.getItem(storageKey);
        } catch {}
      }
      const next = pruneSelectedSourceId(
        parsePersistedSourceId(saved),
        readySourceIds,
      );
      setActiveSourceId(next);
      if (typeof window !== "undefined") {
        try {
          if (next === null) {
            localStorage.removeItem(storageKey);
          } else {
            localStorage.setItem(storageKey, JSON.stringify(next));
          }
        } catch {}
      }
      return;
    }

    if (activeSourceId !== null && !readySourceIds.includes(activeSourceId)) {
      setActiveSourceId(null);
      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem(storageKey);
        } catch {}
      }
    }
  }, [
    workspaceId,
    sourcesQuery.isLoading,
    readySourceIds,
    activeSourceId,
    storageKey,
  ]);

  const activeSource =
    sources.find((source) => source.id === activeSourceId) ?? null;

  const {
    artifacts,
    legacyArtifacts,
    createArtifact,
    deleteArtifact,
    retryArtifact,
    recoverArtifact,
    isCreating,
    isRetrying,
    isRecovering,
    retryingArtifactId,
    recoveringArtifactId,
    isLoading,
    isError,
    error,
  } = useArtifacts(workspaceId, activeSourceId);

  const hasActiveSource = Boolean(activeSourceId);
  const recoverySources = sources
    .filter((source) => source.status === "READY")
    .map((source) => ({ id: source.id, title: source.title }));

  // The recovered artifact is bound to the source the user explicitly chose.
  // Switch this studio to that source so the new artifact is visible there
  // without silently binding the old artifact or changing its stored scope.
  const recoverArtifactIntoSource = async (
    artifactId: string,
    sourceId: string,
  ) => {
    const recovered = await recoverArtifact({ artifactId, sourceId });
    setActiveSourceId(sourceId);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(storageKey, JSON.stringify(sourceId));
      } catch {}
    }
    return recovered;
  };

  return (
    <div className="kairos-aurora min-h-screen bg-background text-foreground">
      <div className="kairos-grid pointer-events-none fixed inset-x-0 top-0 h-80 opacity-40" />

      <header className="sticky top-0 z-20 border-b border-border bg-panel/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <Link
            href={`/workspace/${workspaceId}`}
            className="group inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-brand-soft hover:text-foreground"
          >
            <ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0" />
            <span>Back to workspace chat</span>
          </Link>

          <KairosLogo
            size={20}
            textSize="text-base"
            subtitle="Study studio"
            className="text-foreground"
          />
        </div>
      </header>

      <main className="relative mx-auto w-full max-w-6xl px-5 pb-10 pt-8 sm:px-8 sm:pt-10">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="kairos-eyebrow flex items-center gap-2">
              <Sparkles className="size-3.5" />
              Learning studio
            </p>
            <h1 className="kairos-display mt-2 text-[28px] sm:text-[36px]">
              Turn a source into study material.
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
              Generate artifacts from the source you selected in the workspace,
              then open any one to review it without losing your place.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasActiveSource ? (
              <span
                title={activeSource?.title ?? "Selected source"}
                className="kairos-tag min-w-0 max-w-56"
              >
                <FileText className="size-3 shrink-0 text-brand" aria-hidden="true" />
                <span className="truncate font-medium text-foreground">
                  {activeSource?.title ?? "Selected source"}
                </span>
              </span>
            ) : (
              <span className="rounded-full border border-warning/30 bg-warning/10 px-2.5 py-1 text-[11px] font-medium text-warning">
                No active source
              </span>
            )}
            <span className="kairos-tag">
              <span className="kairos-status-dot" />
              {sources.length} {sources.length === 1 ? "source" : "sources"} in
              library
            </span>
          </div>
        </div>

        {!sourcesQuery.isLoading && !hasActiveSource && (
          <div
            role="status"
            className="mb-5 rounded-2xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning"
          >
            <p className="font-semibold">No active source selected</p>
            <p className="mt-1 leading-relaxed text-warning/90">
              Artifacts are generated from exactly one source. Open the
              workspace, select one source in the Sources panel, then return
              here.
            </p>
            <Link
              href={`/workspace/${workspaceId}`}
              className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-surface px-3 py-1.5 font-medium text-foreground transition-colors hover:bg-brand-quiet"
            >
              <FileText className="size-3.5" aria-hidden="true" />
              <span>Choose a source</span>
            </Link>
          </div>
        )}

        {isError && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger/10 p-4 text-xs text-danger"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-semibold">Couldn’t refresh studio artifacts</p>
              <p className="mt-1 text-danger/90">
                {error instanceof Error
                  ? error.message
                  : "Check your connection and try again later."}
              </p>
            </div>
          </div>
        )}

        {isLoading && (
          <div className="mb-5 flex items-center gap-2 rounded-2xl border border-border bg-panel px-4 py-3 text-xs text-muted-foreground shadow-[var(--shadow-panel)]">
            <ThemeLoader size={16} />
            <span>Loading your studio…</span>
          </div>
        )}

        <div className="kairos-panel overflow-hidden">
          <StudioPanel
            artifacts={artifacts}
            legacyArtifacts={legacyArtifacts}
            recoverySources={recoverySources}
            activeSourceId={activeSourceId}
            activeSourceTitle={activeSource?.title ?? null}
            onCreateArtifact={(type) => createArtifact({ type })}
            onDeleteArtifact={deleteArtifact}
            onRetryArtifact={retryArtifact}
            onRecoverArtifact={recoverArtifactIntoSource}
            isCreating={isCreating}
            isRetrying={isRetrying}
            isRecovering={isRecovering}
            retryingArtifactId={retryingArtifactId}
            recoveringArtifactId={recoveringArtifactId}
          />
        </div>
      </main>
    </div>
  );
}
