/**
 * Session-scoped draft for the Add Knowledge dialog.
 *
 * Only non-secret, serializable form values are stored. File objects and the
 * Notion integration token are deliberately excluded; session storage keeps a
 * draft recoverable across an OAuth redirect without persisting credentials.
 */

export type AddSourceTab =
  | "pdf"
  | "image"
  | "website"
  | "youtube"
  | "markdown"
  | "google-drive"
  | "notion"
  | "github";

export type AddSourceStage = "select" | "configure";

const TABS = new Set<AddSourceTab>([
  "pdf",
  "image",
  "website",
  "youtube",
  "markdown",
  "google-drive",
  "notion",
  "github",
]);

const DRAFT_VERSION = 2;

export interface AddSourceDraft {
  stage: AddSourceStage;
  activeTab: AddSourceTab;
  pdfTitle: string;
  imageTitle: string;
  webUrl: string;
  webTitle: string;
  youtubeUrl: string;
  youtubeTitle: string;
  markdownTitle: string;
  markdownContent: string;
  driveSearch: string;
  selectedDriveFileId: string | null;
  notionSearch: string;
  selectedNotionPageId: string | null;
  githubUrl: string;
  githubTitle: string;
  githubSearch: string;
  selectedGithubRepoUrl: string | null;
  isManualGithubUrl: boolean;
}

export const EMPTY_ADD_SOURCE_DRAFT: AddSourceDraft = Object.freeze({
  stage: "select",
  activeTab: "pdf",
  pdfTitle: "",
  imageTitle: "",
  webUrl: "",
  webTitle: "",
  youtubeUrl: "",
  youtubeTitle: "",
  markdownTitle: "",
  markdownContent: "",
  driveSearch: "",
  selectedDriveFileId: null,
  notionSearch: "",
  selectedNotionPageId: null,
  githubUrl: "",
  githubTitle: "",
  githubSearch: "",
  selectedGithubRepoUrl: null,
  isManualGithubUrl: false,
});

type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function sessionStorageOrNull(): DraftStorage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Keeps a route-provided workspace id from becoming an unexpected storage key. */
function safeWorkspaceId(workspaceId?: string): string {
  if (!workspaceId || !/^[A-Za-z0-9_-]{1,120}$/.test(workspaceId)) {
    return "global";
  }
  return workspaceId;
}

export function addSourceDraftKey(workspaceId?: string): string {
  return `kairos_add_source_draft_${safeWorkspaceId(workspaceId)}`;
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function nullableText(value: unknown, max: number): string | null {
  const normalized = text(value, max);
  return normalized || null;
}

/**
 * Reads a draft defensively. Version 1 stored a `text` tab and untyped
 * navigation; both are migrated forward to the Markdown two-stage flow.
 */
export function readAddSourceDraft(
  workspaceId?: string,
  storage: DraftStorage | null = sessionStorageOrNull(),
): AddSourceDraft {
  if (!storage) return { ...EMPTY_ADD_SOURCE_DRAFT };
  try {
    const raw = storage.getItem(addSourceDraftKey(workspaceId));
    if (!raw) return { ...EMPTY_ADD_SOURCE_DRAFT };
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || (parsed.version !== 1 && parsed.version !== 2)) {
      return { ...EMPTY_ADD_SOURCE_DRAFT };
    }

    const migratedTab = parsed.activeTab === "text" ? "markdown" : parsed.activeTab;
    const activeTab = TABS.has(migratedTab as AddSourceTab)
      ? (migratedTab as AddSourceTab)
      : EMPTY_ADD_SOURCE_DRAFT.activeTab;
    const markdownTitle = text(
      parsed.markdownTitle ?? parsed.textTitle,
      300,
    );
    const markdownContent = text(
      parsed.markdownContent ?? parsed.textContent,
      50_000,
    );
    const pdfTitle = text(parsed.pdfTitle, 300);
    const imageTitle = text(parsed.imageTitle, 300);
    const webUrl = text(parsed.webUrl, 2000);
    const webTitle = text(parsed.webTitle, 300);
    const youtubeUrl = text(parsed.youtubeUrl, 2000);
    const youtubeTitle = text(parsed.youtubeTitle, 300);
    const driveSearch = text(parsed.driveSearch, 300);
    const selectedDriveFileId = nullableText(parsed.selectedDriveFileId, 300);
    const notionSearch = text(parsed.notionSearch, 300);
    const selectedNotionPageId = nullableText(parsed.selectedNotionPageId, 300);
    const githubUrl = text(parsed.githubUrl, 2000);
    const githubTitle = text(parsed.githubTitle, 300);
    const githubSearch = text(parsed.githubSearch, 300);
    const selectedGithubRepoUrl = nullableText(
      parsed.selectedGithubRepoUrl,
      2000,
    );
    const isManualGithubUrl = parsed.isManualGithubUrl === true;
    const hasLegacyDetails =
      activeTab !== "pdf" ||
      pdfTitle.length > 0 ||
      imageTitle.length > 0 ||
      webUrl.length > 0 ||
      webTitle.length > 0 ||
      youtubeUrl.length > 0 ||
      youtubeTitle.length > 0 ||
      markdownTitle.length > 0 ||
      markdownContent.length > 0 ||
      driveSearch.length > 0 ||
      selectedDriveFileId !== null ||
      notionSearch.length > 0 ||
      selectedNotionPageId !== null ||
      githubUrl.length > 0 ||
      githubTitle.length > 0 ||
      githubSearch.length > 0 ||
      selectedGithubRepoUrl !== null ||
      isManualGithubUrl;
    const stage =
      parsed.stage === "select" || parsed.stage === "configure"
        ? parsed.stage
        : hasLegacyDetails
          ? "configure"
          : "select";

    return {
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
    };
  } catch {
    return { ...EMPTY_ADD_SOURCE_DRAFT };
  }
}

export function hasDraftContent(draft: AddSourceDraft): boolean {
  return (
    draft.stage === "configure" ||
    draft.activeTab !== EMPTY_ADD_SOURCE_DRAFT.activeTab ||
    draft.pdfTitle.length > 0 ||
    draft.imageTitle.length > 0 ||
    draft.webUrl.length > 0 ||
    draft.webTitle.length > 0 ||
    draft.youtubeUrl.length > 0 ||
    draft.youtubeTitle.length > 0 ||
    draft.markdownTitle.length > 0 ||
    draft.markdownContent.length > 0 ||
    draft.driveSearch.length > 0 ||
    draft.selectedDriveFileId !== null ||
    draft.notionSearch.length > 0 ||
    draft.selectedNotionPageId !== null ||
    draft.githubUrl.length > 0 ||
    draft.githubTitle.length > 0 ||
    draft.githubSearch.length > 0 ||
    draft.selectedGithubRepoUrl !== null ||
    draft.isManualGithubUrl
  );
}

export function writeAddSourceDraft(
  workspaceId: string | undefined,
  draft: AddSourceDraft,
  storage: DraftStorage | null = sessionStorageOrNull(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      addSourceDraftKey(workspaceId),
      JSON.stringify({ version: DRAFT_VERSION, ...draft }),
    );
  } catch {
    // Storage can be unavailable or full; the in-memory form still works.
  }
}

export function clearAddSourceDraft(
  workspaceId?: string,
  storage: DraftStorage | null = sessionStorageOrNull(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(addSourceDraftKey(workspaceId));
  } catch {
    // Clearing is best-effort; a later write overwrites the same key.
  }
}
