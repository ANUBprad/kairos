"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Upload,
  ImageIcon,
  Globe,
  FileText,
  X,
  Search,
  Check,
  AlertCircle,
  HelpCircle,
  GitFork,
  Lock,
  Star,
  RefreshCw,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { GithubIcon } from "@/components/ui/github-icon";

import { YoutubeIcon } from "@/components/ui/youtube-icon";
import { ThemeLoader } from "@/components/ui/theme-loader";
import { cn } from "@/lib/utils";
import { dismissOnBackdropClick } from "@/lib/modal";
import {
  useCreateSource,
  useImportWebsiteSource,
  useImportYoutubeSource,
  useUploadPdfSource,
  useUploadImageSource,
  useImportGoogleDriveSource,
  useImportNotionSource,
  useImportGithubSource,
} from "../hooks/use-sources";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, apiClient } from "@/lib/api-client";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { NotionTokenGuideModal } from "./notion-token-guide-modal";
import {
  GoogleDriveIcon,
  NotionIcon,
} from "@/components/ui/integration-brand-icons";
import { integrationErrorFromQuery } from "@/features/integrations/lib/integration-callback";
import { getGithubConnectionIssue } from "../lib/github-connection-issue";
import {
  clearAddSourceDraft,
  hasDraftContent,
  readAddSourceDraft,
  writeAddSourceDraft,
  type AddSourceStage,
  type AddSourceTab,
} from "../lib/add-source-draft";


export interface AddSourceDialogProps {
  isOpen?: boolean;
  onClose?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  workspaceId?: string;
  onUploadPdf?: (file: File, title?: string) => Promise<unknown>;
  onImportWebsite?: (url: string, title?: string) => Promise<unknown>;
  onImportYoutube?: (url: string, title?: string) => Promise<unknown>;
  onCreateTextSource?: (title: string, content: string) => Promise<unknown>;
}

const FORM_CONTROL_CLASSNAME =
  "kairos-inset w-full px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand";
const IMAGE_ACCEPT =
  "image/png,image/jpeg,image/gif,image/webp,image/bmp,image/tiff,image/heic,image/heif,.png,.jpg,.jpeg,.gif,.webp,.bmp,.tif,.tiff,.heic,.heif";

const SOURCE_TABS: Array<{ id: AddSourceTab; label: string; icon: React.ReactNode }> = [
  { id: "pdf", label: "PDF", icon: <Upload className="size-5" /> },
  { id: "image", label: "Image", icon: <ImageIcon className="size-5" /> },
  {
    id: "google-drive",
    label: "Google Drive",
    icon: <GoogleDriveIcon size={20} className="scale-[2.25]" />,
  },
  {
    id: "notion",
    label: "Notion",
    icon: <NotionIcon size={20} className="scale-[1.55]" />,
  },
  { id: "website", label: "Web URL", icon: <Globe className="size-5" /> },
  { id: "youtube", label: "YouTube", icon: <YoutubeIcon size={20} /> },
  { id: "markdown", label: "Markdown", icon: <FileText className="size-5" /> },
  { id: "github", label: "GitHub", icon: <GithubIcon size={20} /> },
];

interface IntegrationsStatus {
  googleDrive: {
    connected: boolean;
    needsReconnect?: boolean;
    account?: { metadata?: { email?: string; name?: string } } | null;
  };
  notion: {
    connected: boolean;
    needsReconnect?: boolean;
    account?: { metadata?: { workspaceName?: string } } | null;
  };
  github: {
    connected: boolean;
    needsReconnect?: boolean;
    account?: { metadata?: { login?: string; name?: string } } | null;
  };
}

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size: number | null;
  type: "GOOGLE_DOC" | "PDF" | "TEXT" | "MARKDOWN" | "IMAGE" | "UNSUPPORTED";
  kind: string;
  label: string;
  supported: boolean;
  canImport: boolean;
  reason: string | null;
  modifiedTime: string | null;
}

interface DriveFilesPage {
  files: DriveFile[];
  nextPageToken: string | null;
}

interface GithubRepo {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  htmlUrl: string;
  description: string | null;
  isPrivate: boolean;
  defaultBranch: string;
  language: string | null;
  stargazersCount: number;
  updatedAt: string;
}

interface GithubReposPage {
  repos: GithubRepo[];
  nextPage: number | null;
  hasMore: boolean;
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

/** Provider authorization/configuration failures must stop automatic Drive polls. */
function getDriveConnectionIssue(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const action = (error.details as { action?: unknown } | null)?.action;
  const requiresAttention =
    error.status === 403 || action === "reconnect" || action === "enable_api";
  return requiresAttention ? getErrorMessage(error, "Google Drive needs attention.") : null;
}

/** Returns to the current workspace without replaying a stale OAuth result. */
function currentReturnPath(): string {
  if (typeof window === "undefined") return "/dashboard";
  const url = new URL(window.location.href);
  for (const key of ["google_drive_error", "github_error", "error", "connected"]) {
    url.searchParams.delete(key);
  }
  return `${url.pathname}${url.search}`;
}

/** Keeps integration-dependent tabs from flashing a "connect" state while status loads. */
function IntegrationStatusGate({
  label,
  isLoading,
  isError,
  error,
  onRetry,
  children,
}: {
  label: string;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  children: React.ReactNode;
}) {
  if (isLoading) {
    return (
      <div
        role="status"
        className="kairos-inset flex flex-col items-center gap-2 p-6 text-center text-xs text-muted-foreground"
      >
        <ThemeLoader size={20} />
        <span>Checking your {label} connection…</span>
      </div>
    );
  }

  if (isError) {
    return (
      <div role="alert" className="kairos-inset space-y-2 p-4 text-center">
        <AlertCircle className="mx-auto size-5 text-danger" aria-hidden="true" />
        <p className="text-xs font-medium text-foreground">
          Couldn&apos;t check your {label} connection.
        </p>
        <p className="text-[11px] text-muted-foreground">
          {getErrorMessage(error, "The provider rejected the request.")}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mx-auto flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-brand-quiet motion-reduce:transition-none"
        >
          <RefreshCw className="size-3" aria-hidden="true" />
          Retry
        </button>
      </div>
    );
  }

  return <>{children}</>;
}

/** Semantic, theme-aware connection state that distinguishes stale rows. */
function ConnectionState({
  connected,
  needsReconnect,
}: {
  connected: boolean | undefined;
  needsReconnect: boolean | undefined;
}) {
  const state = connected
    ? "Connected"
    : needsReconnect
      ? "Reconnect needed"
      : "Not connected";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px]",
        connected
          ? "border-success/30 bg-success/10 text-success"
          : needsReconnect
            ? "border-warning/30 bg-warning/10 text-warning"
            : "border-border bg-muted/50 text-muted-foreground",
      )}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {state}
    </span>
  );
}

export function AddSourceDialog({
  isOpen,
  onClose,
  open,
  onOpenChange,
  workspaceId,
  onUploadPdf,
  onImportWebsite,
  onImportYoutube,
  onCreateTextSource,
}: AddSourceDialogProps) {
  const isDialogOpen = open !== undefined ? open : (isOpen || false);
  const [restoredDraft] = useState(() => readAddSourceDraft(workspaceId));
  const hasRestoredDraft = hasDraftContent(restoredDraft);

  const [stage, setStage] = useState<AddSourceStage>(restoredDraft.stage);
  const [activeTab, setActiveTab] = useState<AddSourceTab>(restoredDraft.activeTab);
  const selectedSourceLabel =
    SOURCE_TABS.find((tab) => tab.id === activeTab)?.label ?? "Source";
  const reduceMotion = useReducedMotion();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [callbackError, setCallbackError] = useState(() =>
    typeof window === "undefined"
      ? null
      : integrationErrorFromQuery(new URLSearchParams(window.location.search)),
  );

  // Hook-based mutations
  const uploadPdfMutation = useUploadPdfSource(workspaceId || "");
  const uploadImageMutation = useUploadImageSource(workspaceId || "");
  const importWebsiteMutation = useImportWebsiteSource(workspaceId || "");
  const importYoutubeMutation = useImportYoutubeSource(workspaceId || "");
  const createSourceMutation = useCreateSource(workspaceId || "");
  const importGoogleDriveMutation = useImportGoogleDriveSource(workspaceId || "");
  const importNotionMutation = useImportNotionSource(workspaceId || "");
  const importGithubMutation = useImportGithubSource(workspaceId || "");

  // Form states — restored from session storage after an OAuth redirect.
  // File objects and the Notion token are intentionally never persisted.
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfTitle, setPdfTitle] = useState(restoredDraft.pdfTitle);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageTitle, setImageTitle] = useState(restoredDraft.imageTitle);
  const [webUrl, setWebUrl] = useState(restoredDraft.webUrl);
  const [webTitle, setWebTitle] = useState(restoredDraft.webTitle);
  const [youtubeUrl, setYoutubeUrl] = useState(restoredDraft.youtubeUrl);
  const [youtubeTitle, setYoutubeTitle] = useState(restoredDraft.youtubeTitle);
  const [markdownTitle, setMarkdownTitle] = useState(restoredDraft.markdownTitle);
  const [markdownContent, setMarkdownContent] = useState(restoredDraft.markdownContent);

  // Integration specific states
  const [driveSearch, setDriveSearch] = useState(restoredDraft.driveSearch);
  const [selectedDriveFileId, setSelectedDriveFileId] = useState<string | null>(
    restoredDraft.selectedDriveFileId,
  );
  const [notionSearch, setNotionSearch] = useState(restoredDraft.notionSearch);
  const [selectedNotionPageId, setSelectedNotionPageId] = useState<string | null>(
    restoredDraft.selectedNotionPageId,
  );
  const [notionTokenInput, setNotionTokenInput] = useState("");
  const [isConnectingNotion, setIsConnectingNotion] = useState(false);
  const [showNotionHelp, setShowNotionHelp] = useState(false);
  const [githubUrl, setGithubUrl] = useState(restoredDraft.githubUrl);
  const [githubTitle, setGithubTitle] = useState(restoredDraft.githubTitle);
  const [githubSearch, setGithubSearch] = useState(restoredDraft.githubSearch);
  const [selectedGithubRepoUrl, setSelectedGithubRepoUrl] = useState<string | null>(
    restoredDraft.selectedGithubRepoUrl,
  );
  const [isManualGithubUrl, setIsManualGithubUrl] = useState(
    restoredDraft.isManualGithubUrl,
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isDialogOpen) return;
    writeAddSourceDraft(workspaceId, {
      stage,
      activeTab,
      pdfTitle,
      imageTitle,
      webUrl,
      webTitle,
      youtubeUrl,
      youtubeTitle,
      markdownTitle,
      markdownContent,
      driveSearch,
      selectedDriveFileId,
      notionSearch,
      selectedNotionPageId,
      githubUrl,
      githubTitle,
      githubSearch,
      selectedGithubRepoUrl,
      isManualGithubUrl,
    });
  }, [
    workspaceId,
    isDialogOpen,
    stage,
    activeTab,
    pdfTitle,
    imageTitle,
    webUrl,
    webTitle,
    youtubeUrl,
    youtubeTitle,
    markdownTitle,
    markdownContent,
    driveSearch,
    selectedDriveFileId,
    notionSearch,
    selectedNotionPageId,
    githubUrl,
    githubTitle,
    githubSearch,
    selectedGithubRepoUrl,
    isManualGithubUrl,
  ]);

  // Query connected integrations
  const {
    data: integrations,
    isLoading: isLoadingIntegrations,
    isError: isIntegrationsError,
    error: integrationsError,
    refetch: refetchIntegrations,
  } = useQuery<IntegrationsStatus>({
    queryKey: ["connected-integrations"],
    queryFn: () => apiClient<IntegrationsStatus>("/api/integrations"),
    enabled: isDialogOpen,
  });

  // Debounce keystrokes and abort superseded requests instead of firing one
  // provider call per character.
  const debouncedDriveSearch = useDebouncedValue(driveSearch, 300);
  const queryClient = useQueryClient();
  // Any cached Drive failure disables future polls for this provider until an
  // explicit recovery action clears it, including after changing the search.
  const driveConnectionIssue =
    queryClient
      .getQueryCache()
      .findAll({ queryKey: ["google-drive-files"] })
      .map((query) => getDriveConnectionIssue(query.state.error))
      .find((issue): issue is string => issue !== null) ?? null;
  const driveFilesQuery = useInfiniteQuery<DriveFilesPage>({
    queryKey: ["google-drive-files", debouncedDriveSearch],
    queryFn: ({ pageParam, signal }) =>
      apiClient<DriveFilesPage>("/api/integrations/google-drive/files", {
        params: {
          search: debouncedDriveSearch || undefined,
          pageToken: typeof pageParam === "string" ? pageParam : undefined,
        },
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextPageToken ?? undefined,
    enabled:
      isDialogOpen &&
      activeTab === "google-drive" &&
      !!integrations?.googleDrive?.connected &&
      !driveConnectionIssue,
    retry: (failureCount, error) =>
      getDriveConnectionIssue(error) === null ? failureCount < 2 : false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
  });
  const driveFiles = driveFilesQuery.data?.pages.flatMap((page) => page.files) ?? [];

  const driveConnectedForUi =
    !!integrations?.googleDrive?.connected && !driveConnectionIssue;
  const driveNeedsReconnectForUi =
    !!integrations?.googleDrive?.needsReconnect || Boolean(driveConnectionIssue);

  // Query Notion pages when Notion tab is active and connected
  const {
    data: notionPagesData,
    isLoading: isLoadingNotionPages,
    isError: isNotionPagesError,
    error: notionPagesError,
    refetch: refetchNotionPages,
  } = useQuery<{
    pages: Array<{
      id: string;
      title: string;
      icon: string | null;
      lastEditedTime: string;
    }>;
  }>({
    queryKey: ["notion-pages", notionSearch],
    queryFn: () =>
      apiClient(`/api/integrations/notion/pages?search=${encodeURIComponent(notionSearch)}`),
    enabled: isDialogOpen && activeTab === "notion" && !!integrations?.notion?.connected,
  });

  // GitHub repository browsing query (state restored above).
  const debouncedGithubSearch = useDebouncedValue(githubSearch, 300);
  // Any cached GitHub failure disables future polls for this provider until an
  // explicit recovery action clears it, including after changing the search.
  const githubConnectionIssue =
    queryClient
      .getQueryCache()
      .findAll({ queryKey: ["github-repos"] })
      .map((query) => getGithubConnectionIssue(query.state.error))
      .find((issue): issue is string => issue !== null) ?? null;

  const githubReposQuery = useInfiniteQuery<GithubReposPage>({
    queryKey: ["github-repos", debouncedGithubSearch],
    queryFn: ({ pageParam, signal }) =>
      apiClient<GithubReposPage>("/api/integrations/github/repos", {
        params: {
          search: debouncedGithubSearch || undefined,
          page: typeof pageParam === "number" ? pageParam : undefined,
        },
        signal,
      }),
    initialPageParam: 1 as number,
    getNextPageParam: (lastPage) => lastPage.nextPage ?? undefined,
    enabled:
      isDialogOpen &&
      activeTab === "github" &&
      !!integrations?.github?.connected &&
      !githubConnectionIssue,
    retry: (failureCount, error) =>
      getGithubConnectionIssue(error) === null ? failureCount < 2 : false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
  });
  const githubRepos = githubReposQuery.data?.pages.flatMap((page) => page.repos) ?? [];

  const githubConnectedForUi =
    !!integrations?.github?.connected && !githubConnectionIssue;
  const githubNeedsReconnectForUi =
    !!integrations?.github?.needsReconnect || Boolean(githubConnectionIssue);

  const resetForm = () => {
    setStage("select");
    setActiveTab("pdf");
    setPdfFile(null);
    setPdfTitle("");
    setImageFile(null);
    setImageTitle("");
    setWebUrl("");
    setWebTitle("");
    setYoutubeUrl("");
    setYoutubeTitle("");
    setMarkdownTitle("");
    setMarkdownContent("");
    setDriveSearch("");
    setSelectedDriveFileId(null);
    setNotionSearch("");
    setSelectedNotionPageId(null);
    setNotionTokenInput("");
    setGithubUrl("");
    setGithubTitle("");
    setGithubSearch("");
    setSelectedGithubRepoUrl(null);
    setIsManualGithubUrl(false);
    setError(null);
    setCallbackError(null);
  };

  /** Closing keeps the recoverable draft; only an explicit reset clears it. */
  const handleClose = useCallback(() => {
    setError(null);
    setCallbackError(null);
    if (onOpenChange) onOpenChange(false);
    if (onClose) onClose();
  }, [onClose, onOpenChange]);

  const handleClearDraft = () => {
    clearAddSourceDraft(workspaceId);
    resetForm();
  };

  const handleBack = () => {
    setError(null);
    setStage("select");
  };

  // Escape steps back to the source picker before it closes the dialog. This
  // keeps keyboard and mobile users from losing a half-filled source form.
  useEffect(() => {
    if (!isDialogOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (stage === "configure") setStage("select");
      else handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleClose, isDialogOpen, stage]);

  if (!isDialogOpen) return null;

  const handleConnectGoogleDrive = async () => {
    setError(null);
    setCallbackError(null);
    try {
      const returnTo = currentReturnPath();
      const res = await apiClient<{ url: string }>(
        `/api/integrations/google-drive/auth-url?returnTo=${encodeURIComponent(returnTo)}`,
      );
      if (res.url) {
        window.location.href = res.url;
      }
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to get Google Drive auth URL."));
    }
  };

  const handleConnectGithub = async () => {
    setError(null);
    setCallbackError(null);
    try {
      const returnTo = currentReturnPath();
      const res = await apiClient<{ url: string }>(
        `/api/integrations/github/auth-url?returnTo=${encodeURIComponent(returnTo)}`,
      );
      if (res.url) {
        window.location.href = res.url;
      }
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to get GitHub auth URL."));
    }
  };

  const handleConnectNotionToken = async () => {
    if (!notionTokenInput.trim()) {
      setError("Please enter a Notion internal integration token.");
      return;
    }
    setIsConnectingNotion(true);
    setError(null);
    try {
      await apiClient("/api/integrations/notion/connect", {
        method: "POST",
        body: JSON.stringify({ token: notionTokenInput.trim() }),
      });
      setNotionTokenInput("");
      await refetchIntegrations();
      await refetchNotionPages();
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to connect Notion token."));
    } finally {
      setIsConnectingNotion(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const title = (value: string) => value.trim() || undefined;

    if (activeTab === "pdf" && !pdfFile) return setError("Please select a PDF file.");
    if (activeTab === "image" && !imageFile) return setError("Please select an image file.");
    if (activeTab === "website" && !webUrl.trim()) return setError("Please enter a valid website URL.");
    if (activeTab === "youtube" && !youtubeUrl.trim()) return setError("Please enter a valid YouTube video URL.");
    if (
      activeTab === "markdown" &&
      (!markdownTitle.trim() || !markdownContent.trim())
    ) {
      return setError("Please enter both a title and Markdown content.");
    }
    if (activeTab === "google-drive" && !selectedDriveFileId) {
      return setError("Please select a supported file from the list.");
    }
    if (activeTab === "notion" && !selectedNotionPageId) {
      return setError("Please select a Notion page from the list.");
    }
    if (activeTab === "github" && !githubUrl.trim()) {
      return setError("Please enter a valid GitHub repository URL.");
    }

    setIsLoading(true);
    try {
      switch (activeTab) {
        case "pdf":
          await (onUploadPdf
            ? onUploadPdf(pdfFile!, title(pdfTitle))
            : uploadPdfMutation.mutateAsync({ file: pdfFile!, title: title(pdfTitle) }));
          break;
        case "image":
          await uploadImageMutation.mutateAsync({
            file: imageFile!,
            title: title(imageTitle),
          });
          break;
        case "website":
          await (onImportWebsite
            ? onImportWebsite(webUrl.trim(), title(webTitle))
            : importWebsiteMutation.mutateAsync({ url: webUrl.trim(), title: title(webTitle) }));
          break;
        case "youtube":
          await (onImportYoutube
            ? onImportYoutube(youtubeUrl.trim(), title(youtubeTitle))
            : importYoutubeMutation.mutateAsync({ url: youtubeUrl.trim(), title: title(youtubeTitle) }));
          break;
        case "markdown":
          await (onCreateTextSource
            ? onCreateTextSource(markdownTitle.trim(), markdownContent.trim())
            : createSourceMutation.mutateAsync({
                type: "MARKDOWN",
                title: markdownTitle.trim(),
                content: markdownContent.trim(),
              }));
          break;
        case "google-drive":
          await importGoogleDriveMutation.mutateAsync(selectedDriveFileId!);
          break;
        case "notion":
          await importNotionMutation.mutateAsync(selectedNotionPageId!);
          break;
        case "github":
          await importGithubMutation.mutateAsync({
            url: githubUrl.trim(),
            title: title(githubTitle),
          });
          break;
      }
      clearAddSourceDraft(workspaceId);
      resetForm();
      handleClose();
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to add source. Please try again."));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-2 backdrop-blur-xs sm:p-4"
      onMouseDown={(e) => dismissOnBackdropClick(e, handleClose)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-source-dialog-title"
        className="kairos-panel max-h-[calc(100dvh-1rem)] w-full max-w-2xl animate-fadeIn overflow-y-auto text-foreground shadow-[var(--shadow-lift)] motion-reduce:animate-none sm:max-h-[calc(100vh-2rem)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border bg-surface px-6 py-4">
          <div className="min-w-0 space-y-0.5">
            <p className="kairos-eyebrow">Add knowledge</p>
            <h2
              id="add-source-dialog-title"
              className="kairos-section-title text-base text-primary"
            >
              Add source to Kairos
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close add source dialog"
            className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-brand-quiet hover:text-brand motion-reduce:transition-none"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {callbackError && (
          <div
            className="m-4 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-warning"
            role="alert"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="font-medium">Connection needs attention</p>
                <p>{callbackError.message}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCallbackError(null);
                      void refetchIntegrations();
                    }}
                    className="cursor-pointer rounded-lg border border-warning/30 px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-warning/10 motion-reduce:transition-none"
                  >
                    Retry connection check
                  </button>
                  <button
                    type="button"
                    onClick={() => setCallbackError(null)}
                    className="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground motion-reduce:transition-none"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <AnimatePresence mode="wait" initial={false}>
          {stage === "select" ? (
            <motion.div
              key="select"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -18 }}
              transition={{ duration: reduceMotion ? 0 : 0.18 }}
              className="select-none border-b border-border bg-brand-quiet px-4 py-4"
            >
              <p className="mb-3 text-center text-[11px] text-muted-foreground">
                Choose what you want to add to this workspace.
              </p>
              <div role="group" aria-label="Source type" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {SOURCE_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      setStage("configure");
                      setError(null);
                    }}
                    aria-pressed={activeTab === tab.id}
                    className={cn(
                      "flex min-h-[4.25rem] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2.5 text-[11px] font-medium transition-colors motion-reduce:transition-none",
                      activeTab === tab.id
                        ? "border-brand/40 bg-brand-soft text-brand"
                        : "border-border bg-surface text-muted-foreground hover:border-brand/30 hover:bg-brand-quiet hover:text-foreground",
                    )}
                  >
                    <span
                      className="flex size-5 shrink-0 items-center justify-center overflow-visible [&_svg]:size-5"
                      aria-hidden="true"
                    >
                      {tab.icon}
                    </span>
                    <span className="text-center leading-snug line-clamp-2">
                      {tab.label}
                    </span>
                  </button>
                ))}
              </div>
            </motion.div>
          ) : (
            <motion.form
              key={`configure-${activeTab}`}
              onSubmit={handleSubmit}
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 18 }}
              transition={{ duration: reduceMotion ? 0 : 0.18 }}
              className="space-y-4 p-4 sm:p-6"
            >
              <div className="flex items-center gap-2 pb-1">
                <button
                  type="button"
                  onClick={handleBack}
                  aria-label="Back to source types"
                  className="flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-brand-quiet hover:text-brand motion-reduce:transition-none"
                >
                  <ArrowLeft className="size-3.5" aria-hidden="true" />
                  Back
                </button>
                <span className="text-[11px] font-medium text-foreground">
                  {selectedSourceLabel}
                </span>
              </div>

          {error && (
            <div
              className="rounded-xl border border-destructive/20 bg-destructive/10 p-3 text-xs text-destructive"
              role="alert"
            >
              {error}
            </div>
          )}

          {hasRestoredDraft && !callbackError && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-brand/20 bg-brand-quiet px-3 py-2 text-[11px] text-muted-foreground">
              <span>We restored your previous details after reconnecting.</span>
              <button
                type="button"
                onClick={handleClearDraft}
                className="cursor-pointer shrink-0 font-medium text-brand hover:underline"
              >
                Clear draft
              </button>
            </div>
          )}

          {/* 1. PDF Upload */}
          {activeTab === "pdf" && (
            <div className="space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setPdfFile(file);
                    if (!pdfTitle) setPdfTitle(file.name.replace(/\.[^/.]+$/, ""));
                  }
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  "flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-colors motion-reduce:transition-none",
                  pdfFile
                    ? "border-brand bg-brand-quiet text-brand"
                    : "border-border hover:border-brand/50 hover:bg-brand-quiet"
                )}
              >
                <Upload className="size-8 text-brand" aria-hidden="true" />
                <span className="block text-xs font-medium text-primary">
                  {pdfFile ? pdfFile.name : "Click to browse or drop a PDF here"}
                </span>
                <span className="block text-[11px] text-muted-foreground">Up to 25 MB</span>
              </button>

              <div>
                <label htmlFor="pdf-title" className="mb-1 block text-xs font-medium text-foreground">
                  Source Title (Optional)
                </label>
                <input
                  id="pdf-title"
                  type="text"
                  placeholder="e.g. Research Paper"
                  value={pdfTitle}
                  onChange={(e) => setPdfTitle(e.target.value)}
                  className={FORM_CONTROL_CLASSNAME}
                />
              </div>
            </div>
          )}

          {activeTab === "image" && (
            <div className="space-y-4">
              <input
                ref={imageInputRef}
                type="file"
                accept={IMAGE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setImageFile(file);
                    if (!imageTitle) {
                      setImageTitle(file.name.replace(/\.[^/.]+$/, ""));
                    }
                  }
                }}
              />
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className={cn(
                  "flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-colors motion-reduce:transition-none",
                  imageFile
                    ? "border-brand bg-brand-quiet text-brand"
                    : "border-border hover:border-brand/50 hover:bg-brand-quiet"
                )}
              >
                <ImageIcon className="size-8 text-brand" aria-hidden="true" />
                <span className="block text-xs font-medium text-primary">
                  {imageFile ? imageFile.name : "Upload a photo, scan, or screenshot"}
                </span>
                <span className="block text-[11px] text-muted-foreground max-w-sm">
                  Supports PNG, JPG, WEBP, GIF, and more — up to 15MB.
                </span>
              </button>

              <div>
                <label htmlFor="image-title" className="mb-1 block text-xs font-medium text-foreground">
                  Source Title (Optional)
                </label>
                <input
                  id="image-title"
                  type="text"
                  placeholder="e.g. Lecture slide photo"
                  value={imageTitle}
                  onChange={(e) => setImageTitle(e.target.value)}
                  className={FORM_CONTROL_CLASSNAME}
                />
              </div>
            </div>
          )}

          {/* 2. Google Drive */}
          {activeTab === "google-drive" && (
            <IntegrationStatusGate
              label="Google Drive"
              isLoading={isLoadingIntegrations}
              isError={isIntegrationsError}
              error={integrationsError}
              onRetry={() => void refetchIntegrations()}
            >
              <div className="space-y-4">
              {!driveConnectedForUi ? (
                <div className="space-y-4 rounded-2xl border border-border bg-brand-quiet p-8 text-center">
                  <div className="flex justify-center">
                    <ConnectionState
                      connected={false}
                      needsReconnect={driveNeedsReconnectForUi}
                    />
                  </div>
                  <GoogleDriveIcon size={48} className="mx-auto" />
                  <div className="space-y-1">
                    <h3 className="kairos-section-title text-sm text-primary">
                      {driveNeedsReconnectForUi
                        ? "Reconnect your Google Drive"
                        : "Connect your Google Drive"}
                    </h3>
                    <p className="mx-auto max-w-sm text-[11px] text-muted-foreground">
                      {driveConnectionIssue ??
                        (integrations?.googleDrive?.needsReconnect
                          ? "Your saved Google Drive authorization is no longer usable. Reconnect to browse files again."
                          : "Import documents, spreadsheets, slides, PDFs, text files and images directly into your Kairos sources.")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleConnectGoogleDrive}
                    className="cursor-pointer rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-[var(--shadow-panel)] transition-colors hover:opacity-90 motion-reduce:transition-none"
                  >
                    {driveNeedsReconnectForUi
                      ? "Reconnect Google Drive"
                      : "Connect Google Drive"}
                  </button>
                  {driveConnectionIssue && (
                    <button
                      type="button"
                      onClick={() => {
                        for (const query of queryClient
                          .getQueryCache()
                          .findAll({ queryKey: ["google-drive-files"] })) {
                          query.reset();
                        }
                        void refetchIntegrations();
                        void driveFilesQuery.refetch();
                      }}
                      className="mx-auto flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-brand-quiet motion-reduce:transition-none"
                    >
                      <RefreshCw className="size-3" aria-hidden="true" />
                      Check connection again
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <ConnectionState
                      connected={driveConnectedForUi}
                      needsReconnect={driveNeedsReconnectForUi}
                    />
                    <span className="truncate text-[11px] text-muted-foreground">
                      {integrations?.googleDrive?.account?.metadata?.email || "Google Drive"}
                    </span>
                  </div>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-2.5 size-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      aria-label="Search Google Drive files"
                      placeholder="Search all Google Drive files..."
                      value={driveSearch}
                      onChange={(e) => {
                        setDriveSearch(e.target.value);
                        setSelectedDriveFileId(null);
                      }}
                      className={cn(FORM_CONTROL_CLASSNAME, "pl-8 pr-3")}
                    />
                  </div>

                  {driveFilesQuery.isFetching && !driveFilesQuery.isLoading && (
                    <p role="status" className="text-[11px] text-muted-foreground">
                      Updating Drive files…
                    </p>
                  )}

                  {driveFilesQuery.isError ? (
                    <div role="alert" className="kairos-inset space-y-2 p-4 text-center">
                      <AlertCircle
                        className="mx-auto size-5 text-danger"
                        aria-hidden="true"
                      />
                      <p className="text-xs font-medium text-foreground">
                        Couldn&apos;t load Google Drive files.
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {getErrorMessage(
                          driveFilesQuery.error,
                          "The provider rejected the request.",
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() => void driveFilesQuery.refetch()}
                        className="mx-auto flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-brand-quiet motion-reduce:transition-none"
                      >
                        <RefreshCw className="size-3" aria-hidden="true" />
                        Retry
                      </button>
                    </div>
                  ) : (
                    <div
                      role="listbox"
                      aria-label="Google Drive files"
                      className="kairos-inset max-h-52 overflow-y-auto"
                    >
                      {driveFilesQuery.isLoading ? (
                        <div className="p-6 text-center" role="status">
                          <ThemeLoader size={20} />
                        </div>
                      ) : driveFiles.length > 0 ? (
                        <>
                          {driveFiles.map((file) => {
                            const isSelected = selectedDriveFileId === file.id;
                            return (
                              <button
                                key={file.id}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                disabled={!file.canImport}
                                title={file.reason ?? undefined}
                                onClick={() => setSelectedDriveFileId(file.id)}
                                className={cn(
                                  "flex w-full items-center justify-between gap-3 border-b border-border p-2.5 text-left text-xs transition-colors last:border-b-0 motion-reduce:transition-none",
                                  !file.canImport
                                    ? "cursor-not-allowed text-muted-foreground opacity-60"
                                    : "cursor-pointer hover:bg-brand-quiet text-foreground",
                                  isSelected
                                    ? "bg-brand-soft font-semibold text-brand"
                                    : "",
                                )}
                              >
                                <span className="flex min-w-0 flex-col gap-0.5">
                                  <span className="flex min-w-0 items-center gap-2">
                                    <FileText
                                      className="size-4 shrink-0 text-muted-foreground"
                                      aria-hidden="true"
                                    />
                                    <span className="truncate">{file.name}</span>
                                  </span>
                                  {file.reason && (
                                    <span className="truncate pl-6 text-[10px] text-muted-foreground">
                                      {file.reason}
                                    </span>
                                  )}
                                </span>
                                <span className="flex shrink-0 items-center gap-2">
                                  <span className="font-mono text-[10px] uppercase text-muted-foreground">
                                    {file.label}
                                  </span>
                                  {isSelected && (
                                    <Check className="size-3.5 text-brand" aria-hidden="true" />
                                  )}
                                </span>
                              </button>
                            );
                          })}
                          {driveFilesQuery.hasNextPage && (
                            <div className="border-t border-border p-2 text-center">
                              <button
                                type="button"
                                onClick={() => void driveFilesQuery.fetchNextPage()}
                                disabled={driveFilesQuery.isFetchingNextPage}
                                className="cursor-pointer rounded-lg px-3 py-1.5 text-[11px] font-medium text-brand transition-colors hover:bg-brand-quiet disabled:opacity-50 motion-reduce:transition-none"
                              >
                                {driveFilesQuery.isFetchingNextPage
                                  ? "Loading more…"
                                  : "Load more files"}
                              </button>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="p-6 text-center text-xs text-muted-foreground">
                          {debouncedDriveSearch
                            ? `No Drive files match “${debouncedDriveSearch}”.`
                            : "No files were found in your Drive."}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              </div>
            </IntegrationStatusGate>
          )}

          {/* 3. Notion */}
          {activeTab === "notion" && (
            <IntegrationStatusGate
              label="Notion"
              isLoading={isLoadingIntegrations}
              isError={isIntegrationsError}
              error={integrationsError}
              onRetry={() => void refetchIntegrations()}
            >
              <div className="space-y-4">
              {!integrations?.notion?.connected ? (
                <div className="relative space-y-4 rounded-2xl border border-border bg-brand-quiet p-6">
                  {/* Corner Help Button */}
                  <button
                    type="button"
                    onClick={() => setShowNotionHelp(true)}
                    aria-label="How to get a Notion token?"
                    className="absolute right-3.5 top-3.5 cursor-pointer rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-brand-soft hover:text-brand motion-reduce:transition-none"
                    title="How to get a Notion token?"
                  >
                    <HelpCircle className="size-4" aria-hidden="true" />
                  </button>

                  <div className="space-y-1 text-center">
                    <div className="flex justify-center">
                      <ConnectionState
                        connected={integrations?.notion?.connected}
                        needsReconnect={integrations?.notion?.needsReconnect}
                      />
                    </div>
                    <NotionIcon size={36} className="mx-auto" />
                    <h3 className="kairos-section-title text-sm text-primary">
                      Connect your Notion workspace
                    </h3>
                    <p className="mx-auto max-w-sm text-[11px] text-muted-foreground">
                      Paste your Notion internal integration token to browse and import your pages.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <input
                      id="notion-token"
                      type="password"
                      aria-label="Notion internal integration token"
                      placeholder="secret_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                      value={notionTokenInput}
                      onChange={(e) => setNotionTokenInput(e.target.value)}
                      className={cn(FORM_CONTROL_CLASSNAME, "font-mono")}
                    />
                    <button
                      type="button"
                      onClick={handleConnectNotionToken}
                      disabled={isConnectingNotion}
                      className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-primary py-2 text-xs font-semibold text-primary-foreground shadow-[var(--shadow-panel)] transition-colors hover:opacity-90 disabled:opacity-50 motion-reduce:transition-none"
                    >
                      {isConnectingNotion ? <ThemeLoader size={14} /> : "Connect Notion token"}
                    </button>
                  </div>

                  {/* Notion Token Help Popup Modal */}
                  <NotionTokenGuideModal
                    isOpen={showNotionHelp}
                    onClose={() => setShowNotionHelp(false)}
                  />
                </div>
              ) : (


                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <ConnectionState
                      connected={integrations?.notion?.connected}
                      needsReconnect={integrations?.notion?.needsReconnect}
                    />
                    <span className="truncate text-[11px] text-muted-foreground">
                      {integrations?.notion?.account?.metadata?.workspaceName || "Notion"}
                    </span>
                  </div>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-2.5 size-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      aria-label="Search Notion pages"
                      placeholder="Search Notion pages..."
                      value={notionSearch}
                      onChange={(e) => setNotionSearch(e.target.value)}
                      className={cn(FORM_CONTROL_CLASSNAME, "pl-8 pr-3")}
                    />
                  </div>


                  {isNotionPagesError ? (
                    <div role="alert" className="kairos-inset space-y-2 p-4 text-center">
                      <AlertCircle className="mx-auto size-5 text-danger" aria-hidden="true" />
                      <p className="text-xs font-medium text-foreground">
                        Couldn&apos;t load Notion pages.
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {getErrorMessage(notionPagesError, "The provider rejected the request.")}
                      </p>
                      <button
                        type="button"
                        onClick={() => void refetchNotionPages()}
                        className="mx-auto flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-brand-quiet motion-reduce:transition-none"
                      >
                        <RefreshCw className="size-3" aria-hidden="true" />
                        Retry
                      </button>
                    </div>
                  ) : (
                    <div
                      role="listbox"
                      aria-label="Notion pages"
                      className="kairos-inset max-h-52 divide-y divide-border overflow-y-auto"
                    >
                      {isLoadingNotionPages ? (
                        <div className="p-6 text-center" role="status">
                          <ThemeLoader size={20} />
                        </div>
                      ) : notionPagesData?.pages && notionPagesData.pages.length > 0 ? (
                        notionPagesData.pages.map((page) => {
                          const isSelected = selectedNotionPageId === page.id;
                          return (
                            <button
                              key={page.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => setSelectedNotionPageId(page.id)}
                              className={cn(
                                "flex w-full cursor-pointer items-center justify-between gap-3 p-2.5 text-left text-xs transition-colors motion-reduce:transition-none",
                                isSelected
                                  ? "bg-brand-soft font-semibold text-brand"
                                  : "hover:bg-brand-quiet text-foreground"
                              )}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <span className="shrink-0 text-sm">{page.icon || "📄"}</span>
                                <span className="truncate">{page.title}</span>
                              </span>
                              {isSelected && (
                                <Check className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
                              )}
                            </button>
                          );
                        })
                      ) : (
                        <div className="p-6 text-center text-xs text-muted-foreground">
                          No accessible Notion pages found. Please ensure your integration is invited to the pages.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              </div>
            </IntegrationStatusGate>
          )}

          {/* 4. Website URL */}
          {activeTab === "website" && (
            <div className="space-y-4">
              <div>
                <label htmlFor="website-url" className="mb-1 block text-xs font-medium text-foreground">
                  Website URL
                </label>
                <input
                  id="website-url"
                  type="url"
                  placeholder="https://example.com/article"
                  value={webUrl}
                  onChange={(e) => setWebUrl(e.target.value)}
                  className={FORM_CONTROL_CLASSNAME}
                />
              </div>

              <div>
                <label htmlFor="website-title" className="mb-1 block text-xs font-medium text-foreground">
                  Title (Optional)
                </label>
                <input
                  id="website-title"
                  type="text"
                  placeholder="Custom title"
                  value={webTitle}
                  onChange={(e) => setWebTitle(e.target.value)}
                  className={FORM_CONTROL_CLASSNAME}
                />
              </div>
            </div>
          )}

          {/* 5. YouTube URL */}
          {activeTab === "youtube" && (
            <div className="space-y-4">
              <div>
                <label htmlFor="youtube-url" className="mb-1 block text-xs font-medium text-foreground">
                  YouTube Video URL
                </label>
                <input
                  id="youtube-url"
                  type="url"
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  className={FORM_CONTROL_CLASSNAME}
                />
              </div>

              <div>
                <label htmlFor="youtube-title" className="mb-1 block text-xs font-medium text-foreground">
                  Title (Optional)
                </label>
                <input
                  id="youtube-title"
                  type="text"
                  placeholder="Custom video title"
                  value={youtubeTitle}
                  onChange={(e) => setYoutubeTitle(e.target.value)}
                  className={FORM_CONTROL_CLASSNAME}
                />
              </div>
            </div>
          )}

          {/* 6. Markdown */}
          {activeTab === "markdown" && (
            <div className="space-y-4">
              <div>
                <label htmlFor="markdown-title" className="mb-1 block text-xs font-medium text-foreground">
                  Title
                </label>
                <input
                  id="markdown-title"
                  type="text"
                  placeholder="e.g. Chapter 1 Notes"
                  value={markdownTitle}
                  onChange={(e) => setMarkdownTitle(e.target.value)}
                  className={FORM_CONTROL_CLASSNAME}
                />
              </div>

              <div>
                <label htmlFor="markdown-content" className="mb-1 block text-xs font-medium text-foreground">
                  Markdown
                </label>
                <textarea
                  id="markdown-content"
                  rows={6}
                  placeholder="Paste Markdown content here..."
                  value={markdownContent}
                  onChange={(e) => setMarkdownContent(e.target.value)}
                  className={cn(FORM_CONTROL_CLASSNAME, "font-mono")}
                />
              </div>
            </div>
          )}

          {/* 7. GitHub Repository */}
          {activeTab === "github" && (
            <IntegrationStatusGate
              label="GitHub"
              isLoading={isLoadingIntegrations}
              isError={isIntegrationsError}
              error={integrationsError}
              onRetry={() => void refetchIntegrations()}
            >
              <div className="space-y-4">
              {/* Not Connected State */}
              {!githubConnectedForUi ? (
                <>
                  <div className="space-y-3 rounded-xl border border-border bg-brand-quiet p-4">
                    <div className="flex justify-center">
                      <ConnectionState
                        connected={false}
                        needsReconnect={githubNeedsReconnectForUi}
                      />
                    </div>
                    <div className="flex items-start gap-3">
                      <GithubIcon size={20} className="mt-0.5 shrink-0 text-brand" />
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-primary">
                          {githubNeedsReconnectForUi
                            ? "Reconnect GitHub to browse your repositories"
                            : "Connect GitHub to browse your repositories"}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {githubConnectionIssue ??
                            (integrations?.github?.needsReconnect
                              ? "Your saved GitHub authorization was revoked or expired. Reconnect to browse repositories again."
                              : "Connect your GitHub account to list and import both public and private repositories without rate limits.")}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleConnectGithub}
                      className="cursor-pointer rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-[var(--shadow-panel)] transition-colors hover:opacity-90 motion-reduce:transition-none"
                    >
                      {githubNeedsReconnectForUi
                        ? "Reconnect GitHub"
                        : "Connect GitHub"}
                    </button>
                    {githubConnectionIssue && (
                      <button
                        type="button"
                        onClick={() => {
                          for (const query of queryClient
                            .getQueryCache()
                            .findAll({ queryKey: ["github-repos"] })) {
                            query.reset();
                          }
                          void refetchIntegrations();
                          void githubReposQuery.refetch();
                        }}
                        className="mx-auto flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-brand-quiet motion-reduce:transition-none"
                      >
                        <RefreshCw className="size-3" aria-hidden="true" />
                        Check connection again
                      </button>
                    )}
                  </div>

                  <div className="relative flex py-1 items-center">
                    <div className="grow border-t border-border"></div>
                    <span className="shrink mx-3 text-[10px] text-muted-foreground uppercase font-mono">
                      Or enter public repo URL
                    </span>
                    <div className="grow border-t border-border"></div>
                  </div>

                  <div>
                    <label htmlFor="github-url-public" className="mb-1 block text-xs font-medium text-foreground">
                      GitHub Repository URL
                    </label>
                    <input
                      id="github-url-public"
                      type="url"
                      placeholder="https://github.com/owner/repo"
                      value={githubUrl}
                      onChange={(e) => setGithubUrl(e.target.value)}
                      className={FORM_CONTROL_CLASSNAME}
                    />
                  </div>

                  <div>
                    <label htmlFor="github-title-public" className="mb-1 block text-xs font-medium text-foreground">
                      Title (Optional)
                    </label>
                    <input
                      id="github-title-public"
                      type="text"
                      placeholder="e.g. My Project Docs"
                      value={githubTitle}
                      onChange={(e) => setGithubTitle(e.target.value)}
                      className={FORM_CONTROL_CLASSNAME}
                    />
                  </div>
                </>
              ) : (
                /* Connected State: List user's repositories */
                <div className="space-y-3">
                  {/* Account Badge & Switch Mode */}
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-brand/20 bg-brand-quiet px-3 py-2 text-xs text-muted-foreground">
                    <div className="flex min-w-0 items-center gap-2">
                      <ConnectionState
                        connected={githubConnectedForUi}
                        needsReconnect={githubNeedsReconnectForUi}
                      />
                      <span className="truncate">
                        <span className="text-muted-foreground">as </span>
                        <span className="font-semibold text-primary">
                          {integrations.github.account?.metadata?.login || "GitHub User"}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void githubReposQuery.refetch()}
                        aria-label="Refresh repositories"
                        title="Refresh repositories"
                        className="cursor-pointer rounded-md p-1 text-muted-foreground transition-colors hover:bg-brand-soft hover:text-brand motion-reduce:transition-none"
                      >
                        <RefreshCw
                          className={cn(
                            "size-3.5",
                            githubReposQuery.isFetching &&
                              "animate-spin motion-reduce:animate-none"
                          )}
                          aria-hidden="true"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsManualGithubUrl(!isManualGithubUrl);
                          setSelectedGithubRepoUrl(null);
                        }}
                        className="cursor-pointer text-[11px] font-medium text-brand hover:underline"
                      >
                        {isManualGithubUrl ? "Browse my repos" : "Enter custom URL"}
                      </button>
                    </div>
                  </div>

                  {isManualGithubUrl ? (
                    /* Manual Custom URL input when connected */
                    <div className="space-y-3 pt-1">
                      <div>
                        <label htmlFor="github-url-manual" className="mb-1 block text-xs font-medium text-foreground">
                          GitHub Repository URL
                        </label>
                        <input
                          id="github-url-manual"
                          type="url"
                          placeholder="https://github.com/owner/repo"
                          value={githubUrl}
                          onChange={(e) => setGithubUrl(e.target.value)}
                          className={FORM_CONTROL_CLASSNAME}
                        />
                      </div>

                      <div>
                        <label htmlFor="github-title-manual" className="mb-1 block text-xs font-medium text-foreground">
                          Title (Optional)
                        </label>
                        <input
                          id="github-title-manual"
                          type="text"
                          placeholder="e.g. My Project Docs"
                          value={githubTitle}
                          onChange={(e) => setGithubTitle(e.target.value)}
                          className={FORM_CONTROL_CLASSNAME}
                        />
                      </div>
                    </div>
                  ) : (
                    /* Repository List from GitHub */
                    <div className="space-y-3">
                      <div className="relative">
                        <Search
                      className="pointer-events-none absolute left-3 top-2.5 size-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />
                        <input
                          type="text"
                          aria-label="Search GitHub repositories"
                          placeholder="Search your repositories..."
                          value={githubSearch}
                          onChange={(e) => {
                            setGithubSearch(e.target.value);
                            setSelectedGithubRepoUrl(null);
                          }}
                          className={cn(FORM_CONTROL_CLASSNAME, "pl-8 pr-3")}
                        />
                      </div>

                      {githubReposQuery.isFetching && !githubReposQuery.isLoading && (
                        <p role="status" className="text-[11px] text-muted-foreground">
                          Updating repositories…
                        </p>
                      )}

                      {githubReposQuery.isError ? (
                        <div role="alert" className="kairos-inset space-y-2 p-4 text-center">
                          <AlertCircle className="mx-auto size-5 text-danger" aria-hidden="true" />
                          <p className="text-xs font-medium text-foreground">
                            Couldn&apos;t load GitHub repositories.
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {getErrorMessage(
                              githubReposQuery.error,
                              "The provider rejected the request.",
                            )}
                          </p>
                          <button
                            type="button"
                            onClick={() => void githubReposQuery.refetch()}
                            className="mx-auto flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-brand-quiet motion-reduce:transition-none"
                          >
                            <RefreshCw className="size-3" aria-hidden="true" />
                            Retry
                          </button>
                        </div>
                      ) : (
                        <div
                          role="listbox"
                          aria-label="GitHub repositories"
                          className="kairos-inset max-h-56 overflow-y-auto"
                        >
                          {githubReposQuery.isLoading ? (
                            <div className="space-y-2 p-6 text-center" role="status">
                              <ThemeLoader size={20} />
                              <p className="text-xs text-muted-foreground">
                                Loading your repositories...
                              </p>
                            </div>
                          ) : githubRepos.length > 0 ? (
                            <>
                              {githubRepos.map((repo) => {
                                const isSelected =
                                  (selectedGithubRepoUrl || githubUrl) === repo.htmlUrl;
                                return (
                                  <button
                                    key={repo.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    onClick={() => {
                                      setSelectedGithubRepoUrl(repo.htmlUrl);
                                      setGithubUrl(repo.htmlUrl);
                                      if (!githubTitle) {
                                        setGithubTitle(repo.name);
                                      }
                                    }}
                                    className={cn(
                                      "flex w-full cursor-pointer items-center justify-between gap-3 border-b border-border p-2.5 text-left text-xs transition-colors last:border-b-0 motion-reduce:transition-none",
                                      isSelected
                                        ? "bg-brand-soft font-medium text-brand"
                                        : "hover:bg-brand-quiet text-foreground",
                                    )}
                                  >
                                    <span className="flex min-w-0 items-start gap-2.5">
                                      <span className="mt-0.5 shrink-0 text-muted-foreground">
                                        {repo.isPrivate ? (
                                          <Lock
                                            className="size-3.5 text-warning"
                                            aria-hidden="true"
                                          />
                                        ) : (
                                          <GitFork
                                            className="size-3.5 text-muted-foreground"
                                            aria-hidden="true"
                                          />
                                        )}
                                      </span>
                                      <span className="min-w-0 space-y-0.5">
                                        <span className="flex flex-wrap items-center gap-2">
                                          <span className="truncate font-semibold">
                                            {repo.fullName}
                                          </span>
                                          <span
                                            className={cn(
                                              "rounded border px-1.5 py-0.2 font-mono text-[9px]",
                                              repo.isPrivate
                                                ? "border-warning/30 bg-warning/10 text-warning"
                                                : "border-border bg-muted/50 text-muted-foreground",
                                            )}
                                          >
                                            {repo.isPrivate ? "Private" : "Public"}
                                          </span>
                                          {repo.language && (
                                            <span className="font-mono text-[10px] text-muted-foreground">
                                              {repo.language}
                                            </span>
                                          )}
                                        </span>
                                        {repo.description && (
                                          <span className="line-clamp-1 text-[11px] text-muted-foreground">
                                            {repo.description}
                                          </span>
                                        )}
                                      </span>
                                    </span>
                                    <span className="flex shrink-0 items-center gap-2">
                                      {repo.stargazersCount > 0 && (
                                        <span className="flex items-center gap-0.5 font-mono text-[10px] text-muted-foreground">
                                          <Star className="size-2.5 fill-warning text-warning" />
                                          {repo.stargazersCount}
                                        </span>
                                      )}
                                      {isSelected && (
                                        <Check className="size-4 text-success" aria-hidden="true" />
                                      )}
                                    </span>
                                  </button>
                                );
                              })}
                              {githubReposQuery.hasNextPage && (
                                <div className="border-t border-border p-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => void githubReposQuery.fetchNextPage()}
                                    disabled={githubReposQuery.isFetchingNextPage}
                                    className="cursor-pointer rounded-lg px-3 py-1.5 text-[11px] font-medium text-brand transition-colors hover:bg-brand-quiet disabled:opacity-50 motion-reduce:transition-none"
                                  >
                                    {githubReposQuery.isFetchingNextPage
                                      ? "Loading more…"
                                      : "Load more repositories"}
                                  </button>
                                </div>
                              )}
                            </>
                          ) : (
                            <div className="space-y-1 p-6 text-center text-xs text-muted-foreground">
                              <p className="font-medium text-foreground">No repositories found</p>
                              <p className="text-[11px]">
                                {debouncedGithubSearch
                                  ? `No repos match “${debouncedGithubSearch}”.`
                                  : "No repositories were found in your GitHub account."}
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Title input when a repo is selected */}
                      <div>
                        <label htmlFor="github-repo-title" className="mb-1 block text-xs font-medium text-foreground">
                          Source Title (Optional)
                        </label>
                        <input
                          id="github-repo-title"
                          type="text"
                          placeholder="e.g. My Project Docs"
                          value={githubTitle}
                          onChange={(e) => setGithubTitle(e.target.value)}
                          className={FORM_CONTROL_CLASSNAME}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <p className="text-[11px] text-muted-foreground">
                We&apos;ll index up to 150 text files (code, docs, configs) from the repository and make them searchable in chat.
              </p>
              </div>
            </IntegrationStatusGate>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <button
              type="button"
              onClick={handleClose}
              className="cursor-pointer rounded-xl px-4 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-brand-quiet hover:text-brand motion-reduce:transition-none"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                isLoading ||
                (activeTab === "google-drive" && !selectedDriveFileId) ||
                (activeTab === "notion" && !selectedNotionPageId) ||
                (activeTab === "github" && !githubUrl.trim())
              }
              className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground shadow-[var(--shadow-panel)] transition-colors hover:opacity-90 disabled:opacity-50 motion-reduce:transition-none"
            >
              {isLoading ? (
                <>
                  <ThemeLoader size={14} />
                  <span>Importing source...</span>
                </>
              ) : (
                <span>Add source</span>
              )}
            </button>
          </div>
            </motion.form>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
