import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiError } from "../../../lib/api-client.js";
import { getGithubConnectionIssue } from "./github-connection-issue.js";

describe("getGithubConnectionIssue", () => {
  it("flags expired authorization and reconnect actions", () => {
    const expired = new ApiError(
      401,
      "GitHub authorization expired. Reconnect GitHub in Integrations.",
      { action: "reconnect", provider: "GITHUB", status: 401 },
    );
    assert.equal(
      getGithubConnectionIssue(expired),
      "GitHub authorization expired. Reconnect GitHub in Integrations.",
    );

    const staleConnection = new ApiError(
      409,
      "GitHub account is not connected. Please connect your GitHub account first.",
      { action: "reconnect", provider: "GITHUB", status: 409 },
    );
    assert.equal(
      getGithubConnectionIssue(staleConnection),
      "GitHub account is not connected. Please connect your GitHub account first.",
    );
  });

  it("treats permission failures as reconnect issues but keeps rate limits retryable", () => {
    const denied = new ApiError(403, "GitHub denied access.", {
      action: "reconnect",
      provider: "GITHUB",
      status: 403,
    });
    assert.equal(getGithubConnectionIssue(denied), "GitHub denied access.");

    const limited = new ApiError(403, "GitHub is rate limiting requests.", {
      action: "retry",
      provider: "GITHUB",
      status: 403,
    });
    assert.equal(getGithubConnectionIssue(limited), null);
  });

  it("ignores transient provider failures and non-API errors", () => {
    const unavailable = new ApiError(503, "GitHub is temporarily unavailable.", {
      action: "retry",
      provider: "GITHUB",
      status: 503,
    });
    assert.equal(getGithubConnectionIssue(unavailable), null);
    assert.equal(getGithubConnectionIssue(new Error("network down")), null);
  });
});
