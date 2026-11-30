import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

describe("api client error responses", () => {
    const originalFetch = globalThis.fetch;

    after(() => {
        globalThis.fetch = originalFetch;
    });

    it("preserves status and allowlisted integration details", async () => {
        process.env.NEXT_PUBLIC_API_URL = "http://localhost:8081";
        const { ApiError, apiClient } = await import("./api-client.js");
        const details = {
            provider: "GOOGLE_DRIVE",
            status: 403,
            reasonCode: "accessNotConfigured",
            action: "enable_api",
        };
        globalThis.fetch = (async () =>
            new Response(
                JSON.stringify({
                    error: "Google Drive API is disabled for this Google Cloud project.",
                    details,
                }),
                { status: 403, headers: { "Content-Type": "application/json" } },
            )) as typeof fetch;

        await assert.rejects(
            () => apiClient("/api/integrations/google-drive/files"),
            (error: unknown) => {
                assert.ok(error instanceof ApiError);
                assert.equal(error.status, 403);
                assert.match(error.message, /disabled/i);
                assert.deepEqual(error.details, details);
                return true;
            },
        );
    });

    it("exposes Retry-After on 429 errors without retrying the request", async () => {
        process.env.NEXT_PUBLIC_API_URL = "http://localhost:8081";
        const { ApiError, apiClient } = await import("./api-client.js");
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            return new Response(
                JSON.stringify({ error: "Too many requests" }),
                {
                    status: 429,
                    headers: {
                        "Content-Type": "application/json",
                        "Retry-After": "45",
                    },
                },
            );
        }) as typeof fetch;

        await assert.rejects(
            () => apiClient("/api/integrations"),
            (error: unknown) => {
                assert.ok(error instanceof ApiError);
                assert.equal(error.status, 429);
                assert.equal(error.retryAfterSeconds, 45);
                return true;
            },
        );
        assert.equal(calls, 1);
    });
});
