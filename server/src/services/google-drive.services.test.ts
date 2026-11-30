import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ProviderError, ValidationError } from "../types/app-error.js";
import { providerFetch } from "../lib/provider-http.js";
import {
    buildSupportedDriveMimeFilter,
    classifyGoogleDriveMime,
} from "../lib/sources/google-drive-types.js";
import {
    GOOGLE_DRIVE_MAX_FILE_BYTES,
    GOOGLE_DRIVE_SEARCH_MAX_CHARS,
    buildGoogleDriveFileQuery,
    importGoogleDriveFile,
    listGoogleDriveFiles,
    normalizeGoogleDriveSearch,
    type GoogleDriveDeps,
} from "./google-drive.services.js";

const NOW = Date.parse("2026-11-27T12:00:00.000Z");

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

function fakeAccount(overrides: Partial<Record<string, unknown>> = {}) {
    return {
        id: "account-1",
        userId: "user-1",
        provider: "GOOGLE_DRIVE" as const,
        accessToken: "stale-access-token",
        refreshToken: "refresh-token-value",
        expiresAt: new Date(NOW + 60_000),
        metadata: null,
        createdAt: new Date(NOW - 10_000),
        updatedAt: new Date(NOW - 10_000),
        ...overrides,
    };
}

function authHeader(init?: RequestInit): string | null {
    return new Headers(init?.headers).get("authorization");
}

describe("Google Drive integration", () => {
    it("truncates a search before escaping so the query cannot end in a dangling escape", () => {
        const quoteSearch = `${"a".repeat(GOOGLE_DRIVE_SEARCH_MAX_CHARS - 1)}'`;
        const quoteQuery = buildGoogleDriveFileQuery(quoteSearch);
        assert.ok(
            quoteQuery.endsWith(
                `and name contains '${"a".repeat(GOOGLE_DRIVE_SEARCH_MAX_CHARS - 1)}\\''`,
            ),
        );

        const slashSearch = `${"b".repeat(GOOGLE_DRIVE_SEARCH_MAX_CHARS - 1)}\\`;
        const slashQuery = buildGoogleDriveFileQuery(slashSearch);
        assert.ok(
            slashQuery.endsWith(
                `and name contains '${"b".repeat(GOOGLE_DRIVE_SEARCH_MAX_CHARS - 1)}\\\\'`,
            ),
        );

        const longSearch = "c".repeat(GOOGLE_DRIVE_SEARCH_MAX_CHARS + 80);
        assert.equal(normalizeGoogleDriveSearch(longSearch).length, GOOGLE_DRIVE_SEARCH_MAX_CHARS);
    });

    it("returns an actionable status-based error without provider details", async () => {
        const providerSecret = "raw-provider-body-must-not-escape";
        const calls: string[] = [];
        const deps = {
            now: () => NOW,
            findAccount: async () => fakeAccount(),
            fetch: (async (input: Parameters<typeof providerFetch>[0]) => {
                calls.push(String(input));
                return new Response(
                    JSON.stringify({ error: { message: providerSecret } }),
                    { status: 403, headers: { "Content-Type": "application/json" } },
                );
            }) as typeof providerFetch,
        } as unknown as GoogleDriveDeps;

        await assert.rejects(
            () => listGoogleDriveFiles("user-1", "lecture", { deps }),
            (error: unknown) => {
                assert.ok(error instanceof ProviderError);
                assert.equal(error.statusCode, 403);
                assert.match(error.message, /denied access/i);
                assert.equal(error.message.includes(providerSecret), false);
                return true;
            },
        );
        assert.equal(calls.length, 1);
    });

    it("uses the Drive reason code for an accurate 403 message without leaking the body", async () => {
        const providerSecret = "private-account-detail-from-provider";
        const warnings: string[] = [];
        const originalWarn = console.warn;
        console.warn = (...args: unknown[]) => {
            warnings.push(args.map(String).join(" "));
        };
        const deps = {
            now: () => NOW,
            findAccount: async () => fakeAccount(),
            fetch: async () =>
                jsonResponse(
                    {
                        error: {
                            reason: "insufficientPermissions",
                            message: providerSecret,
                        },
                    },
                    403,
                ),
        } as unknown as GoogleDriveDeps;

        try {
            await assert.rejects(
                () => listGoogleDriveFiles("user-1", undefined, { deps }),
                (error: unknown) => {
                    assert.ok(error instanceof ProviderError);
                    assert.equal(error.statusCode, 403);
                    assert.match(error.message, /needs read permission/i);
                    assert.equal(error.message.includes(providerSecret), false);
                    return true;
                },
            );
        } finally {
            console.warn = originalWarn;
        }

        const logged = warnings.join("\n");
        assert.match(logged, /"reasonCode":"insufficientPermissions"/);
        assert.equal(logged.includes(providerSecret), false);
    });

    it("reads nested Google reason codes for a disabled Drive API", async () => {
        const providerSecret = "project-number-must-not-escape";
        const deps = {
            now: () => NOW,
            findAccount: async () => fakeAccount(),
            fetch: async () =>
                jsonResponse(
                    {
                        error: {
                            code: 403,
                            message: providerSecret,
                            errors: [
                                {
                                    reason: "accessNotConfigured",
                                    message: providerSecret,
                                },
                            ],
                        },
                    },
                    403,
                ),
        } as unknown as GoogleDriveDeps;

        await assert.rejects(
            () => listGoogleDriveFiles("user-1", undefined, { deps }),
            (error: unknown) => {
                assert.ok(error instanceof ProviderError);
                assert.equal(error.statusCode, 403);
                assert.match(error.message, /disabled/i);
                assert.equal(error.message.includes(providerSecret), false);
                assert.deepEqual(error.details, {
                    provider: "GOOGLE_DRIVE",
                    status: 403,
                    reasonCode: "accessNotConfigured",
                    action: "enable_api",
                });
                return true;
            },
        );
    });

    it("reads nested Google reason codes for insufficient Drive permissions", async () => {
        const deps = {
            now: () => NOW,
            findAccount: async () => fakeAccount(),
            fetch: async () =>
                jsonResponse(
                    {
                        error: {
                            errors: [{ reason: "insufficientPermissions" }],
                        },
                    },
                    403,
                ),
        } as unknown as GoogleDriveDeps;

        await assert.rejects(
            () => listGoogleDriveFiles("user-1", undefined, { deps }),
            (error: unknown) => {
                assert.ok(error instanceof ProviderError);
                assert.equal(error.statusCode, 403);
                assert.match(error.message, /needs read permission/i);
                assert.deepEqual(error.details, {
                    provider: "GOOGLE_DRIVE",
                    status: 403,
                    reasonCode: "insufficientPermissions",
                    action: "reconnect",
                });
                return true;
            },
        );
    });

    it("clears a revoked Drive account when refresh is rejected", async () => {
        const deleted: Array<[string, string]> = [];
        const responses = [
            new Response("token expired", { status: 401 }),
            new Response("refresh revoked", { status: 401 }),
        ];
        const deps = {
            now: () => NOW,
            findAccount: async () => fakeAccount(),
            deleteAccount: async (userId: string, provider: string) => {
                deleted.push([userId, provider]);
                return { count: 1 };
            },
            fetch: async () => {
                const response = responses.shift();
                if (!response) throw new Error("unexpected extra provider call");
                return response;
            },
        } as unknown as GoogleDriveDeps;

        await assert.rejects(
            () => listGoogleDriveFiles("user-1", undefined, { deps }),
            (error: unknown) => {
                assert.ok(error instanceof ProviderError);
                assert.equal(error.statusCode, 401);
                assert.match(error.message, /reconnect/i);
                return true;
            },
        );
        assert.deepEqual(deleted, [["user-1", "GOOGLE_DRIVE"]]);
    });

    it("refreshes and retries once when Drive rejects an unexpired token", async () => {
        const calls: Array<{ url: string; init?: RequestInit }> = [];
        const updatedTokens: Array<Record<string, unknown>> = [];
        const responses = [
            new Response("token expired", { status: 401 }),
            jsonResponse({ access_token: "fresh-access-token", expires_in: 3600 }),
            jsonResponse({ files: [], nextPageToken: "page-2" }),
        ];
        const deps = {
            now: () => NOW,
            findAccount: async () => fakeAccount(),
            updateTokens: async (data: Record<string, unknown>) => {
                updatedTokens.push(data);
            },
            fetch: (async (
                input: Parameters<typeof providerFetch>[0],
                init?: RequestInit,
            ) => {
                calls.push({ url: String(input), init });
                const response = responses.shift();
                if (!response) throw new Error("unexpected extra provider call");
                return response;
            }) as typeof providerFetch,
        } as unknown as GoogleDriveDeps;

        const result = await listGoogleDriveFiles("user-1", undefined, {
            pageToken: "page-1",
            deps,
        });

        assert.equal(result.nextPageToken, "page-2");
        assert.equal(calls.length, 3, "list, refresh, retry");
        assert.equal(new URL(calls[0]!.url).searchParams.get("pageToken"), "page-1");
        assert.equal(authHeader(calls[0]!.init), "Bearer stale-access-token");
        assert.match(calls[1]!.url, /oauth2\.googleapis\.com\/token/);
        assert.equal(authHeader(calls[2]!.init), "Bearer fresh-access-token");
        assert.equal(updatedTokens.length, 1);
        assert.equal(updatedTokens[0]!.accessToken, "fresh-access-token");
        // A token refresh must never overwrite the stored refresh token.
        assert.equal("refreshToken" in updatedTokens[0]!, false);
    });

    it("rejects oversized Drive PDFs before downloading them", async () => {
        const calls: string[] = [];
        let created = false;
        const deps = {
            now: () => NOW,
            findAccount: async () => fakeAccount(),
            getWorkspace: async () => ({}),
            assertQuota: async () => undefined,
            createSource: async () => {
                created = true;
                return {};
            },
            fetch: (async (input: Parameters<typeof providerFetch>[0]) => {
                calls.push(String(input));
                return jsonResponse({
                    id: "big-file",
                    name: "huge.pdf",
                    mimeType: "application/pdf",
                    size: String(GOOGLE_DRIVE_MAX_FILE_BYTES + 1),
                });
            }) as typeof providerFetch,
        } as unknown as GoogleDriveDeps;

        await assert.rejects(
            () =>
                importGoogleDriveFile({
                    workspaceId: "workspace-1",
                    userId: "user-1",
                    fileId: "big-file",
                    deps,
                }),
            (error: unknown) => {
                assert.ok(error instanceof ValidationError);
                assert.match(error.message, /25 MB/);
                return true;
            },
        );
        assert.equal(calls.length, 1, "metadata only; no download");
        assert.equal(created, false);
    });

    type FetchCall = { url: string; init?: RequestInit };

    function captureFetch(responses: Response[], calls: FetchCall[] = []) {
        return (async (
            input: Parameters<typeof providerFetch>[0],
            init?: RequestInit,
        ) => {
            calls.push({ url: String(input), init });
            const response = responses.shift();
            if (!response) throw new Error("unexpected extra provider call");
            return response;
        }) as typeof providerFetch;
    }

    function importFixture(
        meta: Record<string, unknown>,
        transfer?: Response,
        overrides: Record<string, unknown> = {},
    ) {
        const calls: FetchCall[] = [];
        const created: Array<Record<string, unknown>> = [];
        const responses = [jsonResponse(meta)];
        if (transfer) responses.push(transfer);
        const deps = {
            now: () => NOW,
            findAccount: async () => fakeAccount(),
            getWorkspace: async () => ({}),
            assertQuota: async () => undefined,
            createSource: async (data: Record<string, unknown>) => {
                created.push(data);
                return { id: "source-created" };
            },
            fetch: captureFetch(responses, calls),
            ...overrides,
        } as unknown as GoogleDriveDeps;
        return { calls, created, deps };
    }

    it("classifies every supported Drive format from MIME metadata", () => {
        const expected = [
            ["application/pdf", "PDF", "pdf"],
            ["application/vnd.google-apps.document", "GOOGLE_DOC", "google_doc"],
            ["application/vnd.google-apps.spreadsheet", "TEXT", "google_sheet"],
            ["application/vnd.google-apps.presentation", "PDF", "google_slide"],
            [
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                "TEXT",
                "docx",
            ],
            [
                "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                "TEXT",
                "pptx",
            ],
            [
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "TEXT",
                "xlsx",
            ],
            ["text/plain", "TEXT", "plain_text"],
            ["text/markdown", "MARKDOWN", "markdown"],
            ["text/csv", "TEXT", "csv"],
            ["application/csv", "TEXT", "csv"],
            ["image/png", "IMAGE", "image"],
            ["image/jpeg", "IMAGE", "image"],
            ["image/webp", "IMAGE", "image"],
            ["image/gif", "IMAGE", "image"],
        ] as const;

        for (const [mimeType, sourceType, kind] of expected) {
            const capability = classifyGoogleDriveMime(mimeType);
            assert.ok(capability, `missing capability for ${mimeType}`);
            assert.equal(capability.sourceType, sourceType);
            assert.equal(capability.kind, kind);
        }
        assert.equal(classifyGoogleDriveMime("application/vnd.google-apps.form"), null);
        assert.match(buildSupportedDriveMimeFilter(), /mimeType = 'text\/csv'/);
        assert.doesNotMatch(
            buildGoogleDriveFileQuery("notes"),
            /mimeType = 'application\/pdf'/,
        );
    });

    it("lists shared-drive files with format and permission metadata", async () => {
        const calls: FetchCall[] = [];
        const deps = {
            now: () => NOW,
            findAccount: async () => fakeAccount(),
            fetch: captureFetch(
                [
                    jsonResponse({
                        files: [
                            {
                                id: "pdf-1",
                                name: "Lecture.pdf",
                                mimeType: "application/pdf",
                                size: "1024",
                                capabilities: { canDownload: true, canExport: false },
                            },
                            {
                                id: "sheet-1",
                                name: "Marks",
                                mimeType: "application/vnd.google-apps.spreadsheet",
                                capabilities: { canDownload: false, canExport: true },
                            },
                            {
                                id: "form-1",
                                name: "Feedback",
                                mimeType: "application/vnd.google-apps.form",
                                capabilities: { canDownload: false, canExport: false },
                            },
                            {
                                id: "locked-1",
                                name: "Locked.png",
                                mimeType: "image/png",
                                size: "100",
                                capabilities: { canDownload: false, canExport: false },
                            },
                        ],
                        nextPageToken: "page-2",
                    }),
                ],
                calls,
            ),
        } as unknown as GoogleDriveDeps;

        const result = await listGoogleDriveFiles("user-1", "lecture", { deps });
        const url = new URL(calls[0]!.url);

        assert.equal(url.searchParams.get("supportsAllDrives"), "true");
        assert.equal(url.searchParams.get("includeItemsFromAllDrives"), "true");
        assert.equal(url.searchParams.get("corpora"), "allDrives");
        assert.match(url.searchParams.get("fields") ?? "", /capabilities\(canDownload,canExport\)/);
        assert.match(url.searchParams.get("q") ?? "", /trashed = false/);
        assert.match(url.searchParams.get("q") ?? "", /name contains 'lecture'/);
        assert.equal(result.nextPageToken, "page-2");

        assert.equal(result.files[0]?.kind, "pdf");
        assert.equal(result.files[0]?.label, "PDF");
        assert.equal(result.files[0]?.supported, true);
        assert.equal(result.files[0]?.canImport, true);
        assert.equal(result.files[0]?.reason, null);

        assert.equal(result.files[1]?.kind, "google_sheet");
        assert.equal(result.files[1]?.type, "TEXT");
        assert.equal(result.files[1]?.canImport, true);

        assert.equal(result.files[2]?.kind, "unsupported");
        assert.equal(result.files[2]?.supported, false);
        assert.match(result.files[2]?.reason ?? "", /Unsupported Google Drive format/);

        assert.equal(result.files[3]?.kind, "image");
        assert.equal(result.files[3]?.supported, true);
        assert.equal(result.files[3]?.canImport, false);
        assert.match(result.files[3]?.reason ?? "", /download permission/);
    });

    it("imports Drive PDFs with page-level extraction metadata", async () => {
        const { calls, created, deps } = importFixture(
            {
                id: "pdf-1",
                name: "Lecture.pdf",
                mimeType: "application/pdf",
                size: "11",
                trashed: false,
                webViewLink: "https://drive.google.com/file/d/pdf-1/view",
                capabilities: { canDownload: true, canExport: false },
            },
            new Response("pdf bytes", { status: 200 }),
            {
                extractPdf: async (buffer: Buffer) => {
                    assert.equal(buffer.toString(), "pdf bytes");
                    return {
                        text: "Page one\n\nPage two",
                        pages: ["Page one", "", "Page two"],
                        pageCount: 3,
                        ocrModel: "test-ocr",
                    };
                },
            },
        );

        const result = await importGoogleDriveFile({
            workspaceId: "workspace-1",
            userId: "user-1",
            fileId: "pdf-1",
            deps,
        });

        assert.deepEqual(result, { id: "source-created" });
        assert.equal(created[0]?.type, "PDF");
        assert.match(calls[1]!.url, /\?alt=media$/);
        const metadata = created[0]?.metadata as Record<string, unknown>;
        assert.equal(metadata.driveFileKind, "pdf");
        assert.deepEqual(metadata.pageTexts, ["Page one", "", "Page two"]);
        assert.equal(metadata.pageCount, 3);
        assert.equal(metadata.ocrModel, "test-ocr");
        assert.equal(metadata.driveFileId, "pdf-1");
    });

    it("imports Google Slides as a PDF so slide numbers become page citations", async () => {
        const { calls, created, deps } = importFixture(
            {
                id: "slides-1",
                name: "Week 1",
                mimeType: "application/vnd.google-apps.presentation",
                trashed: false,
                capabilities: { canDownload: false, canExport: true },
            },
            new Response("exported pdf", { status: 200 }),
            {
                extractPdf: async () => ({
                    text: "Slide 1 text\n\nSlide 2 text",
                    pages: ["Slide 1 text", "Slide 2 text"],
                    pageCount: 2,
                }),
            },
        );

        await importGoogleDriveFile({
            workspaceId: "workspace-1",
            userId: "user-1",
            fileId: "slides-1",
            deps,
        });

        assert.match(calls[1]!.url, /\/export\?mimeType=application%2Fpdf$/);
        assert.equal(created[0]?.type, "PDF");
        const metadata = created[0]?.metadata as Record<string, unknown>;
        assert.equal(metadata.driveFileKind, "google_slide");
        assert.deepEqual(metadata.slideCount, undefined);
        assert.equal(metadata.pageCount, 2);
    });

    it("imports Google Sheets as XLSX so every worksheet is retained", async () => {
        const { calls, created, deps } = importFixture(
            {
                id: "sheet-1",
                name: "Results",
                mimeType: "application/vnd.google-apps.spreadsheet",
                trashed: false,
                capabilities: { canDownload: false, canExport: true },
            },
            new Response("xlsx bytes", { status: 200 }),
            {
                parseXlsx: async (buffer: Buffer) => {
                    assert.equal(buffer.toString(), "xlsx bytes");
                    return {
                        text: "Sheet 1: Notes\nA1: Alpha\n\nSheet 2: Totals\nA1: 10",
                        sheetNames: ["Notes", "Totals"],
                    };
                },
            },
        );

        await importGoogleDriveFile({
            workspaceId: "workspace-1",
            userId: "user-1",
            fileId: "sheet-1",
            deps,
        });

        assert.match(
            calls[1]!.url,
            /\/export\?mimeType=application%2Fvnd\.openxmlformats-officedocument\.spreadsheetml\.sheet$/,
        );
        assert.equal(created[0]?.type, "TEXT");
        const metadata = created[0]?.metadata as Record<string, unknown>;
        assert.equal(metadata.driveFileKind, "google_sheet");
        assert.deepEqual(metadata.sheetNames, ["Notes", "Totals"]);
    });

    it("imports a Google Doc as bounded plain text", async () => {
        const { created, deps } = importFixture(
            {
                id: "doc-1",
                name: "Notes",
                mimeType: "application/vnd.google-apps.document",
                trashed: false,
                capabilities: { canDownload: false, canExport: true },
            },
            new Response("Hello doc\n", { status: 200 }),
        );

        await importGoogleDriveFile({
            workspaceId: "workspace-1",
            userId: "user-1",
            fileId: "doc-1",
            deps,
        });

        assert.equal(created[0]?.type, "GOOGLE_DOC");
        assert.equal(created[0]?.content, "Hello doc");
        const metadata = created[0]?.metadata as Record<string, unknown>;
        assert.equal(metadata.driveMimeType, "application/vnd.google-apps.document");
    });

    it("imports CSV, Word, and image formats through their dedicated extractors", async () => {
        const cases = [
            {
                name: "grades.csv",
                mimeType: "text/csv",
                body: 'name,score\n"Ada",10\n',
                type: "TEXT",
                kind: "csv",
                expected: "Row 1: name | score\nRow 2: Ada | 10",
            },
            {
                name: "Essay.docx",
                mimeType:
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                body: "docx bytes",
                type: "TEXT",
                kind: "docx",
                expected: "Word paragraph",
                overrides: {
                    parseDocx: async () => ({ text: "Word paragraph" }),
                },
            },
            {
                name: "Diagram.png",
                mimeType: "image/png",
                body: "image bytes",
                type: "IMAGE",
                kind: "image",
                expected: "A labelled diagram",
                overrides: {
                    extractImage: async () => ({
                        text: "A labelled diagram",
                        model: "test-vision",
                    }),
                },
            },
        ];

        for (const item of cases) {
            const { created, deps } = importFixture(
                {
                    id: `file-${item.kind}`,
                    name: item.name,
                    mimeType: item.mimeType,
                    trashed: false,
                    capabilities: { canDownload: true, canExport: false },
                },
                new Response(item.body, { status: 200 }),
                item.overrides ?? {},
            );

            await importGoogleDriveFile({
                workspaceId: "workspace-1",
                userId: "user-1",
                fileId: `file-${item.kind}`,
                deps,
            });

            assert.equal(created[0]?.type, item.type);
            assert.equal(created[0]?.content, item.expected);
            const metadata = created[0]?.metadata as Record<string, unknown>;
            assert.equal(metadata.driveFileKind, item.kind);
            if (item.kind === "csv") assert.equal(metadata.rowCount, 2);
            if (item.kind === "image") assert.equal(metadata.ocrModel, "test-vision");
        }
    });

    it("rejects unsupported formats and missing permissions before transferring data", async () => {
        const unsupported = importFixture({
            id: "form-1",
            name: "Feedback",
            mimeType: "application/vnd.google-apps.form",
            trashed: false,
            capabilities: { canDownload: false, canExport: false },
        });
        await assert.rejects(
            () =>
                importGoogleDriveFile({
                    workspaceId: "workspace-1",
                    userId: "user-1",
                    fileId: "form-1",
                    deps: unsupported.deps,
                }),
            /Unsupported Google Drive format/,
        );
        assert.equal(unsupported.calls.length, 1, "metadata only");

        const denied = importFixture({
            id: "locked-1",
            name: "Locked.pdf",
            mimeType: "application/pdf",
            trashed: false,
            capabilities: { canDownload: false, canExport: false },
        });
        await assert.rejects(
            () =>
                importGoogleDriveFile({
                    workspaceId: "workspace-1",
                    userId: "user-1",
                    fileId: "locked-1",
                    deps: denied.deps,
                }),
            /did not grant download permission/,
        );
        assert.equal(denied.calls.length, 1, "metadata only");
        assert.equal(denied.created.length, 0);
    });
});
