import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
    classifyEmbeddingStatus,
    embeddingIdentity,
    parseEmbeddingVector,
    parseGeminiEmbeddingResponse,
    parseRetryAfterSeconds,
    safeEmbeddingFailureMessage,
} from "./embeddings.js";

describe("embedding helpers", () => {
    it("builds a stable identity that separates providers, models, dimensions and tasks", () => {
        assert.equal(
            embeddingIdentity("gemini", "gemini-embedding-001", 512, "query"),
            "gemini:gemini-embedding-001:512:query",
        );
        assert.notEqual(
            embeddingIdentity("gemini", "gemini-embedding-001", 512, "query"),
            embeddingIdentity("openai", "gemini-embedding-001", 512, "query"),
        );
        assert.notEqual(
            embeddingIdentity("gemini", "gemini-embedding-001", 512),
            embeddingIdentity("gemini", "gemini-embedding-001", 768),
        );
    });

    it("rejects wrong dimensions with a reindex hint and invalid numbers", () => {
        assert.throws(
            () => parseEmbeddingVector([0.1, 0.2], 3),
            /dedicated Pinecone index/,
        );
        assert.throws(
            () => parseEmbeddingVector([0.1, Number.NaN], 2),
            /invalid value at index 1/,
        );
    });

    it("L2-normalizes vectors when requested", () => {
        const vector = parseEmbeddingVector([3, 4], 2, true);
        assert.ok(Math.abs(vector[0]! - 0.6) < 1e-9);
        assert.ok(Math.abs(vector[1]! - 0.8) < 1e-9);
        const norm = Math.sqrt(vector.reduce((sum, value) => sum + value ** 2, 0));
        assert.ok(Math.abs(norm - 1) < 1e-9);
    });

    it("parses Gemini batch responses and token usage", () => {
        const result = parseGeminiEmbeddingResponse(
            {
                embeddings: [
                    { values: [3, 4] },
                    { values: [0, 5] },
                ],
                usageMetadata: { promptTokenCount: 17 },
            },
            2,
            true,
        );

        assert.equal(result.embeddings.length, 2);
        assert.equal(result.promptTokens, 17);
        assert.ok(Math.abs(result.embeddings[0]![0]! - 0.6) < 1e-9);
        assert.deepEqual(result.embeddings[1], [0, 1]);
    });

    it("rejects malformed Gemini responses", () => {
        assert.throws(
            () => parseGeminiEmbeddingResponse({ embeddings: [{ values: [1] }] }, 2, false),
            /expected 2/,
        );
        assert.throws(
            () => parseGeminiEmbeddingResponse({}, 2, false),
            /did not include embeddings/,
        );
    });

    it("classifies provider statuses without using response bodies", () => {
        assert.equal(classifyEmbeddingStatus(429), "RATE_LIMIT");
        assert.equal(classifyEmbeddingStatus(401), "AUTH");
        assert.equal(classifyEmbeddingStatus(403), "AUTH");
        assert.equal(classifyEmbeddingStatus(400), "CONFIGURATION");
        assert.equal(classifyEmbeddingStatus(422), "CONFIGURATION");
        assert.equal(classifyEmbeddingStatus(408), "TIMEOUT");
        assert.equal(classifyEmbeddingStatus(503), "UNAVAILABLE");
    });

    it("returns safe, actionable messages for provider failures", () => {
        const cases: Array<[number, RegExp]> = [
            [429, /rate limit/i],
            [401, /credentials/i],
            [403, /credentials/i],
            [400, /configuration/i],
            [422, /configuration/i],
            [408, /timed out/i],
            [503, /temporarily unavailable/i],
        ];
        for (const [status, pattern] of cases) {
            const message = safeEmbeddingFailureMessage("Gemini", status);
            assert.match(message, pattern);
            assert.equal(message.includes("quota-project"), false);
            assert.equal(message.includes("sk-"), false);
        }
    });

    it("parses only safe Retry-After hints", () => {
        assert.equal(parseRetryAfterSeconds("42"), 42);
        assert.equal(parseRetryAfterSeconds(" 7 "), 7);
        assert.equal(parseRetryAfterSeconds("0"), undefined);
        assert.equal(parseRetryAfterSeconds("body-with-secret"), undefined);
    });
});
