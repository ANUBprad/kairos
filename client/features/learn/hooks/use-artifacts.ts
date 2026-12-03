"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import {
  LearningArtifact,
  ArtifactType,
  LegacyArtifact,
} from "../types";
import { useUpgradeModal } from "@/features/billing";

function handleArtifactLimitError(error: Error) {
  if (
    error.message?.includes("limit") ||
    error.message?.includes("Free tier") ||
    error.message?.includes("plan limit") ||
    error.message?.includes("403")
  ) {
    useUpgradeModal.getState().openUpgradeModal({
      reason:
        error.message ||
        "Artifact limit reached. Upgrade your plan for more learning artifacts.",
      limitType: "artifacts",
    });
  }
}

function artifactSourceIds(artifact: LearningArtifact): string[] {
  const ids = new Set<string>();
  if (artifact.sourceId) ids.add(artifact.sourceId);
  for (const id of artifact.sourceIds ?? []) ids.add(id);
  return [...ids];
}

function isBoundToSource(artifact: LearningArtifact, sourceId: string): boolean {
  return artifactSourceIds(artifact).includes(sourceId);
}

/**
 * Loads artifacts for exactly one active source.
 *
 * - `activeSourceId` a string: only that source's artifacts.
 * - `null`: no active source, so the list is empty.
 * - `undefined`: unfiltered workspace list (used by the artifact detail page to
 *   resolve an artifact by id without requiring an active selection).
 */
export function useArtifacts(
  workspaceId: string,
  activeSourceId?: string | null,
) {
  const queryClient = useQueryClient();
  const isUnfiltered = activeSourceId === undefined;
  const hasActiveSource =
    typeof activeSourceId === "string" && activeSourceId.length > 0;
  const scope = isUnfiltered ? "all" : activeSourceId;

  const artifactsQuery = useQuery({
    queryKey: ["artifacts", workspaceId, scope],
    queryFn: async () => {
      if (!workspaceId) return [];
      if (activeSourceId === null) return [];

      const res = await apiClient<LearningArtifact[] | { data: LearningArtifact[] }>(
        `/api/workspaces/${workspaceId}/artifacts`
      );
      const artifacts = Array.isArray(res) ? res : res.data || [];

      if (isUnfiltered) return artifacts;
      return artifacts.filter((artifact) =>
        isBoundToSource(artifact, activeSourceId),
      );
    },
    enabled: !!workspaceId && activeSourceId !== null,
    refetchInterval: (query) => {
      // Auto-poll if any artifact is pending or processing
      const hasProcessing = query.state.data?.some(
        (a) => a.status === "PENDING" || a.status === "PROCESSING"
      );
      return hasProcessing ? 3000 : false;
    },
    retry: 2,
  });

  // Legacy artifacts are workspace-level because their stored source binding
  // is ambiguous. They are view-only until explicitly recovered.
  const legacyArtifactsQuery = useQuery({
    queryKey: ["artifacts", workspaceId, "legacy"],
    queryFn: async () => {
      if (!workspaceId) return [];
      const res = await apiClient<LegacyArtifact[] | { data: LegacyArtifact[] }>(
        `/api/workspaces/${workspaceId}/artifacts/legacy`,
      );
      return Array.isArray(res) ? res : res.data || [];
    },
    enabled: !!workspaceId,
    retry: 2,
  });

  const createArtifactMutation = useMutation({
    mutationFn: async ({
      type,
      title,
    }: {
      type: ArtifactType;
      title?: string;
    }) => {
      // Artifacts are always generated from exactly one explicit source.
      if (!hasActiveSource || typeof activeSourceId !== "string") {
        throw new Error("Select a source before generating an artifact.");
      }

      return await apiClient<LearningArtifact>(
        `/api/workspaces/${workspaceId}/artifacts`,
        {
          method: "POST",
          body: JSON.stringify({ type, title, sourceId: activeSourceId }),
        }
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["artifacts", workspaceId] });
      queryClient.invalidateQueries({ queryKey: ["user-usage"] });
    },
    onError: handleArtifactLimitError,
  });


  const deleteArtifactMutation = useMutation({
    mutationFn: async (artifactId: string) => {
      return await apiClient(
        `/api/workspaces/${workspaceId}/artifacts/${artifactId}`,
        {
          method: "DELETE",
        }
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["artifacts", workspaceId] });
    },
  });

  // Retry stays bound to the artifact's own single source; the server resolves
  // it from the artifact id, so no source is sent here.
  const retryArtifactMutation = useMutation({
    mutationFn: async (artifactId: string) => {
      return await apiClient<LearningArtifact>(
        `/api/workspaces/${workspaceId}/artifacts/${artifactId}/retry`,
        { method: "POST" }
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["artifacts", workspaceId] });
    },
  });

  // A legacy artifact always recovers into a NEW artifact. The server owns the
  // single-source validation, charge, and durable job; the client only sends
  // the explicitly selected source.
  const recoverArtifactMutation = useMutation({
    mutationFn: async ({
      artifactId,
      sourceId,
    }: {
      artifactId: string;
      sourceId: string;
    }) => {
      return await apiClient<LearningArtifact>(
        `/api/workspaces/${workspaceId}/artifacts/${artifactId}/recover`,
        {
          method: "POST",
          body: JSON.stringify({ sourceId }),
        },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["artifacts", workspaceId] });
      queryClient.invalidateQueries({ queryKey: ["user-usage"] });
    },
    onError: handleArtifactLimitError,
  });

  return {
    artifacts: artifactsQuery.data || [],
    legacyArtifacts: legacyArtifactsQuery.data || [],
    isLoading: artifactsQuery.isLoading,
    isLegacyLoading: legacyArtifactsQuery.isLoading,
    isError: artifactsQuery.isError,
    error: artifactsQuery.error,
    refetch: artifactsQuery.refetch,
    createArtifact: createArtifactMutation.mutateAsync,
    isCreating: createArtifactMutation.isPending,
    deleteArtifact: deleteArtifactMutation.mutateAsync,
    isDeleting: deleteArtifactMutation.isPending,
    retryArtifact: retryArtifactMutation.mutateAsync,
    isRetrying: retryArtifactMutation.isPending,
    retryingArtifactId: retryArtifactMutation.variables,
    recoverArtifact: recoverArtifactMutation.mutateAsync,
    isRecovering: recoverArtifactMutation.isPending,
    recoveringArtifactId: recoverArtifactMutation.variables?.artifactId,
  };
}
