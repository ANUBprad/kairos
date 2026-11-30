import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  describeSourceFailure,
  isPermanentSourceFailure,
  sourceFailureCode,
} from "./source-failure.js";

const base = {
  status: "FAILED" as const,
  type: "WEBSITE" as const,
  metadata: {},
  refunded: false,
  canReprocess: true,
};

describe("client source failure explanations", () => {
  it("uses the stable worker code when present", () => {
    const source = {
      ...base,
      metadata: {
        processingErrorCode: "VECTOR_INDEX_FAILED",
        processingError: "secret provider body with api key",
      },
    };
    const failure = describeSourceFailure(source);
    assert.equal(failure?.code, "VECTOR_INDEX_FAILED");
    assert.match(failure!.message, /vector database/i);
    assert.equal(failure!.message.includes("secret"), false);
  });

  it("classifies the original Gemini 429 without reflecting provider text", () => {
    const source = {
      ...base,
      metadata: {
        processingError:
          "Embedding provider gemini-embedding-001 failed: 429 quota project-number leaked",
      },
    };
    const failure = describeSourceFailure(source);
    assert.equal(failure?.code, "RATE_LIMIT");
    assert.match(failure!.message, /rate limit/i);
    assert.equal(failure!.message.includes("quota project-number"), false);
    assert.equal(failure!.shortMessage.includes("429"), false);
  });

  it("prioritizes refund state over a stale provider code", () => {
    const failure = describeSourceFailure({
      ...base,
      refunded: true,
      metadata: { processingErrorCode: "AUTH", processingError: "401 secret" },
    });
    assert.equal(failure?.code, "REFUND_REQUIRED");
    assert.match(failure!.message, /re-import/i);
  });

  it("marks credential and configuration errors permanent", () => {
    assert.equal(
      isPermanentSourceFailure({
        ...base,
        metadata: { processingErrorCode: "AUTH" },
      }),
      true,
    );
    assert.equal(
      isPermanentSourceFailure({
        ...base,
        metadata: { processingErrorCode: "CONFIGURATION" },
      }),
      true,
    );
    assert.equal(
      isPermanentSourceFailure({
        ...base,
        metadata: { processingErrorCode: "RATE_LIMIT" },
      }),
      false,
    );
  });

  it("returns no failure explanation while a source is not failed", () => {
    assert.equal(describeSourceFailure({ ...base, status: "READY" }), null);
    assert.equal(
      sourceFailureCode({ ...base, status: "PENDING", metadata: { processingErrorCode: "AUTH" } }),
      "UNKNOWN",
    );
  });

  it("falls back to a generic explanation for unclassified errors", () => {
    const failure = describeSourceFailure({
      ...base,
      metadata: { processingError: "upstream returned provider-secret-marker" },
    });
    assert.equal(failure?.code, "UNKNOWN");
    assert.equal(failure!.message.includes("provider-secret-marker"), false);
    assert.match(failure!.message, /processing stopped/i);
  });
});
