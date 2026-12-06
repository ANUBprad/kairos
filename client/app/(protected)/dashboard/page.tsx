"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaces, Workspace } from "@/hooks/use-workspaces";
import { ThemeLoader } from "@/components/ui/theme-loader";
import {
  DashboardHeader,
  DashboardBanner,
  WorkspacesGrid,
  CreateWorkspaceModal,
  EditWorkspaceModal,
} from "@/features/dashboard";

export default function DashboardPage() {
  const router = useRouter();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingWorkspace, setEditingWorkspace] = useState<Workspace | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  // Pinned workspaces state (persisted in localStorage). Reading storage in
  // the lazy initializer avoids a synchronous setState inside an effect.
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem("pinned_notebooks");
      const parsed = stored ? JSON.parse(stored) : null;
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === "string")
        : [];
    } catch {
      return [];
    }
  });

  const [searchQuery, setSearchQuery] = useState("");

  const togglePin = (workspaceId: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setPinnedIds((prev) => {
      const next = prev.includes(workspaceId)
        ? prev.filter((id) => id !== workspaceId)
        : [workspaceId, ...prev];
      try {
        localStorage.setItem("pinned_notebooks", JSON.stringify(next));
      } catch {}
      return next;
    });
    setMenuOpenId(null);
  };

  const handleOpenCreateModal = () => {
    setIsCreateOpen(true);
  };

  const handleCreateWorkspace = async (title: string, description: string, icon: string) => {
    setIsCreateOpen(false);
    // Create workspace - anonymous identity is handled on the server
    // For now, just open the create modal
    setIsCreateOpen(true);
  };

  const handleEditWorkspace = async (id: string, title: string, description: string, icon: string) => {
    setEditingWorkspace(null);
  };

  const handleDeleteWorkspace = (ws: Workspace, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpenId(null);
    if (confirm(`Delete notebook "${ws.title}"?`)) {
      // Delete workspace - anonymous identity is handled on the server
    }
  };

  const handleOpenEdit = (ws: Workspace, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setEditingWorkspace(ws);
    setMenuOpenId(null);
  };

  const {
    workspaces,
    isLoading: isWorkspacesLoading,
    refetch,
  } = useWorkspaces();

  // Filter & sort: Pinned workspaces come first
  const filteredWorkspaces = [...workspaces]
    .filter(
      (ws) =>
        ws.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (ws.description &&
          ws.description.toLowerCase().includes(searchQuery.toLowerCase()))
    )
    .sort((a, b) => {
      const aPinned = pinnedIds.includes(a.id);
      const bPinned = pinnedIds.includes(b.id);
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;
      return (
        new Date(b.updatedAt || b.createdAt).getTime() -
        new Date(a.updatedAt || a.createdAt).getTime()
      );
    });

  return (
    <div className="flex min-h-screen flex-col bg-background font-sans text-foreground">
      {/* 1. Header Bar */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border bg-background/85 px-4 backdrop-blur-md sm:px-6">
        <div className="flex items-center gap-2">
          <a href="/dashboard" aria-label="Kairos dashboard" className="flex items-center gap-2">
            <svg
              className="h-26 w-26 text-primary"
              viewBox="0 0 24 24"
              fill="currentColor"
            >
              <path d="M3 12l2-2h2L15 12l2 2L3 12zM3 20l2-2h2L15 20l2-2L3 20zM3 8l2-2h2l2 2L3 8z" />
            </svg>
            <span className="text-xl font-bold">Kairos</span>
          </a>
          <div className="hidden gap-2 items-center">
            <button onClick={() => {}} className="rounded-full p-2 hover:bg-surface hover:text-foreground transition-colors">
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 2L3 6v14c-1 0-2 1-2 2v2a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2c0-1-1-2-2-2h-1zm-5 12v-2h14v2h-14zm10-4h-2v8h2v-8zm-7-8v2h2v-8H7zm-4 12-5-5 5-5H11z" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <div className="px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
          <div className="space-y-8">
            {/* Welcome Banner & Search */}
            <div className="mb-6">
              <input
                type="text"
                placeholder="Search workspaces..."
                className="w-full rounded-xl border-border px-4 py-3 bg-surface text-foreground focus:border-primary/50 focus:outline-none transition-colors"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search workspaces"
              />
            </div>

            {/* Workspaces Grid */}
            <div className="space-y-6">
              {workspaces.length === 0 ? (
                <p className="text-text-muted-foreground text-center">
                  No workspaces yet. Create one below.
                </p>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {workspaces.map((ws) => {
                    const isCurrent = pinnedIds.includes(ws.id);
                    return (
                      <div
                        key={ws.id}
                        className={`p-4 rounded-lg border transition-colors ${isCurrent ? "border-primary/20 bg-primary/5 text-primary-foreground" : "border-border hover:border-primary/20"}`}
                      >
                        <div className="flex items-center gap-2">
                          <svg
                            className={`h-5 w-5 ${isCurrent ? "text-primary" : "text-text-secondary"}`}
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M3 12l2-2h2L15 12l2 2L3 12zM3 20l2-2h2L15 20l2-2L3 20zM3 8l2-2h2l2 2L3 8z" />
                          </svg>
                          <span className="font-medium truncate">{ws.title}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* 3. Create Workspace Modal */}
      <CreateWorkspaceModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSubmit={handleCreateWorkspace}
        isCreating={false}
      />

      {/* 4. Edit Workspace Modal */}
      <EditWorkspaceModal
        key={editingWorkspace?.id ?? "closed"}
        workspace={editingWorkspace}
        onClose={() => setEditingWorkspace(null)}
        onSubmit={handleEditWorkspace}
        isUpdating={false}
      />
    </div>
  );
}