import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
    EmbeddingProviderError,
    embedTextsWithUsage,
    isEmbeddingError,
} from "./embeddings.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
    globalThis.fetch = originalFetch;
});

describe("embeddings", () => {
    it("returns empty result for empty input without calling provider", async () => {
        globalThis.fetch = (async () => {
            throw new Error("should not be called");
        }) as typeof fetch;
        const result = await embedTextsWithUsage([], "RETRIEVAL_DOCUMENT");
        assert.deepEqual(result, { embeddings: [], promptTokens: 0 });
    });

    it("surfaces Ollama dimension mismatch as configuration error", async () => {
        globalThis.fetch = (async () =>
            new Response(JSON.stringify({ embeddings: [[0.1, 0.2]] }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            })) as typeof fetch;

        await assert.rejects(
            () => embedTextsWithUsage(["hello"], "RETRIEVAL_QUERY"),
            (error: unknown) => {
                assert.ok(isEmbeddingError(error));
                assert.equal(error.code, "CONFIGURATION");
                assert.match(error.message, /dimension/i);
                return true;
            },
        );
    });

    it("EmbeddingProviderError preserves safe metadata", () => {
        const err = new EmbeddingProviderError("safe message", {
            code: "RATE_LIMIT",
            status: 429,
            retryAfterSeconds: 60,
        });
        assert.equal(err.name, "EmbeddingProviderError");
        assert.equal(err.code, "RATE_LIMIT");
        assert.equal(err.status, 429);
        assert.equal(err.retryAfterSeconds, 60);
        assert.equal(isEmbeddingError(err), true);
        assert.equal(isEmbeddingError(new Error("x")), false);
    });
});