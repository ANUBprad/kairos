"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";


import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
import { WorkspaceHeader } from "./workspace-header";
import {
  SourcesPanel,
  useSources,
  useUploadPdfSource,
  useImportWebsiteSource,
  useImportYoutubeSource,
  useCreateSource,
  useDeleteSource,
} from "@/features/sources";
import { ChatPanel, useChat } from "@/features/chat";
import { StudioPanel, useArtifacts } from "@/features/learn";
import { useWorkspace } from "../hooks/use-workspace";
import {
  parsePersistedSourceId,
  pruneSelectedSourceId,
  selectedSourceStorageKey,
} from "../lib/source-selection";
import { Layers, MessageSquare, Sparkles } from "lucide-react";
import { ThemeLoader } from "@/components/ui/theme-loader";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface WorkspaceLayoutProps {
  workspaceId: string;
}

type MobileTab = "overview" | "sources" | "chat" | "artifacts";

export function WorkspaceLayout({ workspaceId }: WorkspaceLayoutProps) {
  const [mobileTab, setMobileTab] = useState<MobileTab>("overview");
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const selectionWorkspaceRef = useRef<string | null>(null);

  const {
    workspace,
    isLoading: isWorkspaceLoading,
    updateWorkspace,
  } = useWorkspace(workspaceId);

  const sourcesQuery = useSources(workspaceId);
  const sources = useMemo(() => sourcesQuery.data || [], [sourcesQuery.data]);
  const isSourcesLoading = sourcesQuery.isLoading;

  // Only READY sources can be active. Pending/failed sources remain visible so
  // they can be retried or removed, but they must never become chat/artifact
  // context because the server would reject them and retrieval has no data.
  const readySourceIds = useMemo(
    () => sources.filter((s) => s.status === "READY").map((s) => s.id),
    [sources],
  );
  const readySourceIdSet = useMemo(
    () => new Set(readySourceIds),
    [readySourceIds],
  );
  const recoverySources = useMemo(
    () =>
      sources
        .filter((source) => source.status === "READY")
        .map((source) => ({ id: source.id, title: source.title })),
    [sources],
  );
  const storageKey = useMemo(
    () => selectedSourceStorageKey(workspaceId),
    [workspaceId],
  );

  // Never expose an id that is not part of the current workspace, even for the
  // single render between a workspace switch and the restore effect.
  const scopedActiveSourceId =
    activeSourceId !== null && readySourceIdSet.has(activeSourceId)
      ? activeSourceId
      : null;
  const activeSource = useMemo(
    () => sources.find((source) => source.id === scopedActiveSourceId) ?? null,
    [sources, scopedActiveSourceId],
  );

  const persistActiveSourceId = useCallback(
    (sourceId: string | null) => {
      if (typeof window === "undefined") return;
      try {
        if (sourceId === null) {
          localStorage.removeItem(storageKey);
        } else {
          localStorage.setItem(storageKey, JSON.stringify(sourceId));
        }
      } catch {}
    },
    [storageKey],
  );

  const applyActiveSourceId = useCallback(
    (sourceId: string | null) => {
      setActiveSourceId(sourceId);
      persistActiveSourceId(sourceId);
    },
    [persistActiveSourceId],
  );

  // Restore the one persisted id for this workspace, or leave the selection
  // empty. There is deliberately no "select the first source" fallback.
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
      persistActiveSourceId(next);
      return;
    }

    if (activeSourceId !== null && !readySourceIdSet.has(activeSourceId)) {
      setActiveSourceId(null);
      persistActiveSourceId(null);
    }
  }, [
    workspaceId,
    sourcesQuery.isLoading,
    readySourceIds,
    readySourceIdSet,
    activeSourceId,
    storageKey,
    persistActiveSourceId,
  ]);

  const uploadPdfMutation = useUploadPdfSource(workspaceId);
  const importWebsiteMutation = useImportWebsiteSource(workspaceId);
  const importYoutubeMutation = useImportYoutubeSource(workspaceId);
  const createSourceMutation = useCreateSource(workspaceId);
  const deleteSourceMutation = useDeleteSource(workspaceId);

  const selectSource = useCallback(
    (id: string) => {
      applyActiveSourceId(id);
    },
    [applyActiveSourceId],
  );

  const deselectSource = useCallback(
    (id: string) => {
      if (scopedActiveSourceId === id) {
        applyActiveSourceId(null);
      }
    },
    [applyActiveSourceId, scopedActiveSourceId],
  );

  const deleteSource = useCallback(
    async (id: string) => {
      await deleteSourceMutation.mutateAsync(id);
      if (scopedActiveSourceId === id) {
        applyActiveSourceId(null);
      }
    },
    [applyActiveSourceId, deleteSourceMutation, scopedActiveSourceId],
  );

  const {
    messages,
    isStreaming,
    sendMessage,
    stopStreaming,
    startNewChat,
    webSearchEnabled,
    setWebSearchEnabled,
    conversations,
    legacyConversations,
    legacyMessages,
    activeLegacyConversationId,
    isLegacyMessagesLoading,
    selectLegacyConversation,
    recoverLegacyConversation,
    isRecoveringLegacyConversation,
    currentConversationId,
    setCurrentConversationId,
    deleteConversation,
    clearConversation,
  } = useChat(workspaceId, scopedActiveSourceId);

  const {
    artifacts,
    legacyArtifacts,
    createArtifact,
    deleteArtifact,
    retryArtifact,
    recoverArtifact,
    isCreating: isArtifactCreating,
    isRetrying: isArtifactRetrying,
    isRecovering: isArtifactRecovering,
    retryingArtifactId,
    recoveringArtifactId,
  } = useArtifacts(workspaceId, scopedActiveSourceId);

  const displayedMessages = activeLegacyConversationId
    ? legacyMessages
    : messages;

  const recoverConversationIntoSource = useCallback(
    async (
      conversationId: string,
      sourceId: string,
      copyUserMessages: boolean,
    ) => {
      const recovered = await recoverLegacyConversation(
        conversationId,
        sourceId,
        copyUserMessages,
      );
      applyActiveSourceId(sourceId);
      return recovered;
    },
    [applyActiveSourceId, recoverLegacyConversation],
  );

  const recoverArtifactIntoSource = useCallback(
    async (artifactId: string, sourceId: string) => {
      const recovered = await recoverArtifact({ artifactId, sourceId });
      // The recovered artifact belongs to the explicitly selected source.
      // Switch to it so the new artifact is visible without rebinding the old
      // legacy artifact or changing its stored scope.
      applyActiveSourceId(sourceId);
      return recovered;
    },
    [applyActiveSourceId, recoverArtifact],
  );

  const mobileTabClass = (tab: MobileTab) =>
    cn(
      "flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors motion-reduce:transition-none",
      mobileTab === tab
        ? "bg-brand-soft text-brand"
        : "text-muted-foreground hover:bg-brand-quiet hover:text-foreground",
    );

  if (isWorkspaceLoading) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-background text-foreground">
        <ThemeLoader size={36} />
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-background font-sans text-foreground">
      {/* Workspace Header */}
      <WorkspaceHeader
        workspace={workspace || null}
        sourcesCount={sources.length}
        onUpdateTitle={(title) => updateWorkspace({ title })}
      />

      {/* Desktop / Tablet: 3-Column Resizable Split View */}
      <div className="hidden md:flex flex-1 min-h-0 w-full overflow-hidden">
        <ResizablePanelGroup direction="horizontal" className="h-full w-full">
          {/* Left Panel: Sources */}
          <ResizablePanel
            defaultSize="22%"
            minSize="15%"
            maxSize="35%"
            className="min-w-55"
          >
            <SourcesPanel
              workspaceId={workspaceId}
              sources={sources}
              activeSourceId={scopedActiveSourceId}
              onSelectSource={selectSource}
              onDeselectSource={deselectSource}
              onUploadPdf={(file, title) => uploadPdfMutation.mutateAsync({ file, title })}
              onImportWebsite={(url, title) => importWebsiteMutation.mutateAsync({ url, title })}
              onImportYoutube={(url, title) => importYoutubeMutation.mutateAsync({ url, title })}
              onCreateTextSource={(title, content) =>
                createSourceMutation.mutateAsync({ type: "TEXT", title, content })
              }
              onDeleteSource={deleteSource}
              isLoading={isSourcesLoading}
            />
          </ResizablePanel>

          {/* Draggable Handle */}
          <ResizableHandle withHandle />

          {/* Middle Panel: Chat Interface */}
          <ResizablePanel defaultSize="52%" minSize="30%">
            <ChatPanel
              workspaceId={workspaceId}
              messages={displayedMessages}
              isStreaming={isStreaming}
              onSendMessage={sendMessage}
              onStopStreaming={stopStreaming}
              onNewChat={startNewChat}
              activeSourceId={scopedActiveSourceId}
              activeSourceTitle={activeSource?.title ?? null}
              webSearchEnabled={webSearchEnabled}
              onToggleWebSearch={() => setWebSearchEnabled(!webSearchEnabled)}
              conversations={conversations}
              legacyConversations={legacyConversations}
              readySources={recoverySources}
              currentConversationId={currentConversationId}
              activeLegacyConversationId={activeLegacyConversationId}
              isLegacyMessagesLoading={isLegacyMessagesLoading}
              isRecoveringConversation={isRecoveringLegacyConversation}
              onSelectConversation={(id) => setCurrentConversationId(id || undefined)}
              onSelectLegacyConversation={selectLegacyConversation}
              onRecoverConversation={recoverConversationIntoSource}
              onDeleteConversation={deleteConversation}
              onClearConversation={clearConversation}
            />
          </ResizablePanel>

          {/* Draggable Handle */}
          <ResizableHandle withHandle />

          {/* Right Panel: Studio & Artifacts */}
          <ResizablePanel
            defaultSize="26%"
            minSize="18%"
            maxSize="40%"
            className="min-w-55"
          >
            <StudioPanel
              artifacts={artifacts}
              legacyArtifacts={legacyArtifacts}
              recoverySources={recoverySources}
              activeSourceId={scopedActiveSourceId}
              activeSourceTitle={activeSource?.title ?? null}
              onCreateArtifact={(type) => createArtifact({ type })}
              onDeleteArtifact={deleteArtifact}
              onRetryArtifact={retryArtifact}
              onRecoverArtifact={recoverArtifactIntoSource}
              isCreating={isArtifactCreating}
              isRetrying={isArtifactRetrying}
              isRecovering={isArtifactRecovering}
              retryingArtifactId={retryingArtifactId}
              recoveringArtifactId={recoveringArtifactId}
            />
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      {/* Mobile View: Single Panel with Compact Tab Bar */}
      <div className="flex md:hidden flex-1 flex-col min-h-0 overflow-hidden">
        <div className="min-h-0 flex-1 overflow-hidden p-2 pb-1 sm:p-3 sm:pb-2">
          <div className="h-full overflow-hidden rounded-xl border border-border bg-panel">
            {mobileTab === "overview" && (
              <div className="p-4">
                <h2 className="kairos-editorial-title text-xl font-semibold text-foreground mb-4">
                  Overview
                </h2>
                <p className="text-muted-foreground text-lg leading-relaxed">
                  {workspace?.description || "Start by uploading documents or importing sources to bring your knowledge into Kairos."}
                </p>
                {sources.length === 0 ? (
                  <p className="text-sm text-muted-foreground/60 mt-4">
                    No sources yet. Upload your first document to get started.
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground/60 mt-4">
                    {sources.length} source{sources.length !== 1 ? "s" : ""} imported
                  </p>
                )}
              </div>
            )}

            {mobileTab === "sources" && (
              <SourcesPanel
                workspaceId={workspaceId}
                sources={sources}
                activeSourceId={scopedActiveSourceId}
                onSelectSource={selectSource}
                onDeselectSource={deselectSource}
                onUploadPdf={(file, title) => uploadPdfMutation.mutateAsync({ file, title })}
                onImportWebsite={(url, title) => importWebsiteMutation.mutateAsync({ url, title })}
                onImportYoutube={(url, title) => importYoutubeMutation.mutateAsync({ url, title })}
                onCreateTextSource={(title, content) =>
                  createSourceMutation.mutateAsync({ type: "TEXT", title, content })
                }
                onDeleteSource={deleteSource}
                isLoading={isSourcesLoading}
              />
            )}

            {mobileTab === "chat" && (
              <ChatPanel
                workspaceId={workspaceId}
                messages={displayedMessages}
                isStreaming={isStreaming}
                onSendMessage={sendMessage}
                onStopStreaming={stopStreaming}
                onNewChat={startNewChat}
                activeSourceId={scopedActiveSourceId}
                activeSourceTitle={activeSource?.title ?? null}
                onChooseSource={() => setMobileTab("sources")}
                webSearchEnabled={webSearchEnabled}
                onToggleWebSearch={() => setWebSearchEnabled(!webSearchEnabled)}
                conversations={conversations}
                legacyConversations={legacyConversations}
                readySources={recoverySources}
                currentConversationId={currentConversationId}
                activeLegacyConversationId={activeLegacyConversationId}
                isLegacyMessagesLoading={isLegacyMessagesLoading}
                isRecoveringConversation={isRecoveringLegacyConversation}
                onSelectConversation={(id) => setCurrentConversationId(id || undefined)}
                onSelectLegacyConversation={selectLegacyConversation}
                onRecoverConversation={recoverConversationIntoSource}
                onDeleteConversation={deleteConversation}
                onClearConversation={clearConversation}
              />
            )}

            {mobileTab === "artifacts" && (
              <div className="p-4">
                <h2 className="kairos-editorial-title text-xl font-semibold text-foreground mb-4">
                  Generated Artifacts
                </h2>
                <p className="text-muted-foreground text-sm">
                  AI-generated summaries, flashcards, mind maps and other artifacts.
                </p>
                {artifacts.length === 0 ? (
                  <p className="text-sm text-muted-foreground/60">
                    No artifacts yet. Generate your first artifact by asking a question.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {artifacts.map((artifact) => (
                      <div
                        key={artifact.id}
                        className="flex items-center justify-between py-2 border-b border-border last:border-0"
                      >
                        <span className="font-medium text-foreground">
                          {artifact.type}
                        </span>
                        <span className="text-xs text-muted-foreground/60">
                          {artifact.status && artifact.status.includes("ready") ? "Ready" : "Generating"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="w-full mt-3 px-4 py-2 text-sm font-medium text-foreground hover:bg-brand-soft hover:text-brand"
                >
                  <Sparkles className="size-4 shrink-0" aria-hidden="true" />
                  Create Artifact
                </Button>
              </div>
            )}
          </div>
        </div>

        <nav
          aria-label="Workspace panels"
          className="z-20 flex h-12 shrink-0 items-stretch gap-1 border-t border-border bg-panel px-2 py-1"
        >
          <button
            type="button"
            onClick={() => setMobileTab("overview")}
            aria-pressed={mobileTab === "overview"}
            className={mobileTabClass("overview")}
          >
            <Layers className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Overview</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab("sources")}
            aria-pressed={mobileTab === "sources"}
            className={mobileTabClass("sources")}
          >
            <Layers className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Sources ({sources.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab("chat")}
            aria-pressed={mobileTab === "chat"}
            className={mobileTabClass("chat")}
          >
            <MessageSquare className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Chat</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab("artifacts")}
            aria-pressed={mobileTab === "artifacts"}
            className={mobileTabClass("artifacts")}
          >
            <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Artifacts ({artifacts.length})</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
