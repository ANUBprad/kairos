"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type WorkspaceChatPrefs = {
    webSearch: boolean;
};

export type ChatPreferencesState = {
    byWorkspace: Record<string, WorkspaceChatPrefs>;
    getPrefs: (workspaceId: string) => WorkspaceChatPrefs;
    setWebSearch: (workspaceId: string, enabled: boolean) => void;
};

/**
 * Chat model selection is intentionally client-free: the backend resolves the
 * active provider/model centrally. Persisted model ids are ignored so stale
 * labels or IDs can never be sent as the model for a chat request.
 */
export const useChatPreferences = create<ChatPreferencesState>()(
    persist(
        (set, get) => ({
            byWorkspace: {},
            getPrefs: (workspaceId) => {
                const existing = get().byWorkspace[workspaceId];
                return { webSearch: existing?.webSearch ?? false };
            },
            setWebSearch: (workspaceId, webSearch) =>
                set((state) => ({
                    byWorkspace: {
                        ...state.byWorkspace,
                        [workspaceId]: {
                            ...state.getPrefs(workspaceId),
                            webSearch,
                        },
                    },
                })),
        }),
        {
            name: "kairos-chat-preferences",
            partialize: (state) => ({
                byWorkspace: Object.fromEntries(
                    Object.entries(state.byWorkspace).map(([workspaceId, prefs]) => [
                        workspaceId,
                        { webSearch: prefs.webSearch },
                    ]),
                ),
            }),
        },
    ),
);
