import { ApiError } from "../../../lib/api-client";

/**
 * Provider authorization failures need a reconnect, not another automatic poll.
 * Rate limits and transient provider errors stay retryable.
 */
export function getGithubConnectionIssue(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;

  const action = (error.details as { action?: unknown } | null)?.action;
  const requiresAttention =
    error.status === 401 ||
    action === "reconnect" ||
    (error.status === 403 && action !== "retry");

  return requiresAttention ? error.message || "GitHub needs attention." : null;
}
