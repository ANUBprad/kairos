"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaces, Workspace } from "@/hooks/use-workspaces";
import { ThemeLoader } from "@/components/ui/theme-loader";
import { CreateWorkspaceModal } from "@/features/dashboard";
import { EditWorkspaceModal } from "@/features/dashboard";

export default function DashboardPage() {
  const router = useRouter();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingWorkspace, setEditingWorkspace] = useState<Workspace | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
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
      // TODO: Call server to delete workspace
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

  const showWelcome = workspaces.length === 0;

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
      {/* 1. Dashboard Header */}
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
        <div className="flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
          {/* 2. Welcome / Introduction Area */}
          {showWelcome && (
            <div className="mb-8 animate-in fade-in">
              <p className="kairos-kicker text-sm text-stone-500 dark:text-stone-400">
                Your knowledge, organised
              </p>
              <h2 className="mt-2 text-2xl sm:text-3xl lg:text-4xl font-normal leading-tight tracking-tight">
                Create a workspace to bring together your documents, research and ideas.
              </h2>
              <p className="mt-4 text-base sm:text-lg lg:text-xl text-stone-600 dark:text-stone-400 font-normal">
                Ask questions, explore insights and turn your sources into useful work.
              </p>
            </div>
          )}

          {/* 3. Primary Action - Always Visible */}
          <div className="mb-6">
            <button
              onClick={() => handleOpenCreateModal()}
              className="kairos-button kairos-button-primary w-full sm:w-max rounded-2xl px-6 py-3 text-lg font-medium text-background hover:bg-primary/50 focus-visible:outline focus-visible:outline-2 focus-visible:offset-2 focus-visible:offset-primary/5 transition-colors"
              aria-label="Create new workspace"
            >
              Create your first workspace
            </button>
          </div>

          {/* 4. Search */}
          <div className="mb-6">
            <div className="relative">
              <svg
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-secondary"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M21 21l-5.3-5.3a.75.75 0 0 0-1.06 1.06L19 17H5v-2h14a.75.75 0 0 0 .75-.75l-5.3-5.3a.75.75 0 0 0-1.06 1.06L21 21zM5 10a.75.75 0 0 1 .75.75v2.357l5.905-5.857.998.998L6.707 11H5a.75.75 0 0 1-.75-.75zM10 5a.75.75 0 0 1 .75.75v5.15l-5.796 5.76.998.998L11.707 12H10a.75.75 0 0 1-.75-.75zM15 10a.75.75 0 0 1 .75.75v6.443l-5.281 5.256.998.998L16.707 16H15a.75.75 0 0 1-.75-.75z" />
              </svg>
              <input
                type="text"
                placeholder="Search workspaces..."
                className="w-full pl-10 py-3 rounded-xl border-border bg-surface text-foreground focus:border-primary/50 focus:outline-none transition-colors"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search workspaces"
              />
            </div>
          </div>
        </div>
      </main>

      {/* 5. Workspace Listing */}
      <div className="space-y-6">
        {workspaces.length === 0 && !showWelcome ? (
          <p className="text-text-muted-foreground text-center">
            Start with your first workspace.
          </p>
        ) : workspaces.length > 0 ? (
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
        ) : null}
      </div>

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