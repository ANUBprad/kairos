/**
 * Central Google Drive MIME classification.
 *
 * The client never supplies the format: listing and import both derive it
 * from Drive's authoritative `mimeType` metadata. `sourceType` selects the
 * existing Kairos ingestion pipeline; `kind` preserves the precise format for
 * UI labels, source metadata, and citations.
 */
export type DriveFileKind =
    | "pdf"
    | "google_doc"
    | "google_sheet"
    | "google_slide"
    | "docx"
    | "pptx"
    | "xlsx"
    | "plain_text"
    | "markdown"
    | "csv"
    | "image"
    | "unsupported";

export type DriveSourceType =
    | "PDF"
    | "GOOGLE_DOC"
    | "TEXT"
    | "MARKDOWN"
    | "IMAGE";

export type DriveTransferStrategy = "download" | "export";

export interface GoogleDriveFileCapability {
    kind: DriveFileKind;
    label: string;
    sourceType: DriveSourceType;
    strategy: DriveTransferStrategy;
    /** Required only for Google-native files, which cannot be downloaded directly. */
    exportMimeType?: string;
}

const XLSX_MIME =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const GOOGLE_DRIVE_CAPABILITIES: Readonly<
    Record<string, GoogleDriveFileCapability>
> = Object.freeze({
    "application/pdf": {
        kind: "pdf",
        label: "PDF",
        sourceType: "PDF",
        strategy: "download",
    },
    "application/vnd.google-apps.document": {
        kind: "google_doc",
        label: "Google Doc",
        sourceType: "GOOGLE_DOC",
        strategy: "export",
        exportMimeType: "text/plain",
    },
    "application/vnd.google-apps.spreadsheet": {
        kind: "google_sheet",
        label: "Google Sheet",
        sourceType: "TEXT",
        strategy: "export",
        // XLSX export preserves every worksheet and its structure. A plain
        // CSV export would silently drop all sheets after the first.
        exportMimeType: XLSX_MIME,
    },
    "application/vnd.google-apps.presentation": {
        kind: "google_slide",
        label: "Google Slides",
        sourceType: "PDF",
        strategy: "export",
        // PDF export lets the existing PDF extractor retain slide numbers as
        // physical page numbers for chunking and citations.
        exportMimeType: "application/pdf",
    },
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
        kind: "docx",
        label: "Word document",
        sourceType: "TEXT",
        strategy: "download",
    },
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": {
        kind: "pptx",
        label: "PowerPoint",
        sourceType: "TEXT",
        strategy: "download",
    },
    [XLSX_MIME]: {
        kind: "xlsx",
        label: "Excel workbook",
        sourceType: "TEXT",
        strategy: "download",
    },
    "text/plain": {
        kind: "plain_text",
        label: "Text file",
        sourceType: "TEXT",
        strategy: "download",
    },
    "text/markdown": {
        kind: "markdown",
        label: "Markdown",
        sourceType: "MARKDOWN",
        strategy: "download",
    },
    "text/csv": {
        kind: "csv",
        label: "CSV",
        sourceType: "TEXT",
        strategy: "download",
    },
    "application/csv": {
        kind: "csv",
        label: "CSV",
        sourceType: "TEXT",
        strategy: "download",
    },
    "image/png": {
        kind: "image",
        label: "PNG image",
        sourceType: "IMAGE",
        strategy: "download",
    },
    "image/jpeg": {
        kind: "image",
        label: "JPEG image",
        sourceType: "IMAGE",
        strategy: "download",
    },
    "image/webp": {
        kind: "image",
        label: "WebP image",
        sourceType: "IMAGE",
        strategy: "download",
    },
    "image/gif": {
        kind: "image",
        label: "GIF image",
        sourceType: "IMAGE",
        strategy: "download",
    },
});

/** Returns the supported capability for a Drive MIME type, or null. */
export function classifyGoogleDriveMime(
    mimeType: unknown,
): GoogleDriveFileCapability | null {
    if (typeof mimeType !== "string") return null;
    return GOOGLE_DRIVE_CAPABILITIES[mimeType.trim().toLowerCase()] ?? null;
}

/** Builds the Drive `q` filter from supported MIME types, never the filename. */
export function buildSupportedDriveMimeFilter(): string {
    return Object.keys(GOOGLE_DRIVE_CAPABILITIES)
        .map((mimeType) => `mimeType = '${mimeType}'`)
        .join(" or ");
}

/** Human-readable unsupported-format message for the picker and import errors. */
export function describeUnsupportedDriveMime(mimeType: unknown): string {
    const value =
        typeof mimeType === "string" && mimeType.trim()
            ? mimeType.trim()
            : "unknown format";
    return `Unsupported Google Drive format (${value}). Supported formats: PDF, Google Docs, Google Sheets, Google Slides, Word, PowerPoint, Excel, text, Markdown, CSV, PNG, JPEG, WebP, and GIF.`;
}
