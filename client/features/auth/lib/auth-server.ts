import { headers } from "next/headers";
import { cache } from "react";
import { authClient } from "./auth-client";
import { readRetryAfterSeconds } from "./retry-after";

export type Session = typeof authClient.$Infer.Session;

export interface SessionState {
  session: Session | null;
  /** True only for a 429, which is not evidence that the user logged out. */
  rateLimited: boolean;
  retryAfterSeconds: number | null;
}

/**
 * Single server-side session lookup for a render. React `cache` deduplicates
 * calls made by layouts and pages during the same request; Proxy deliberately
 * does not call this because it cannot share that cache and must not perform
 * full session checks.
 */
export const getSessionState = cache(async (): Promise<SessionState> => {
  const requestHeaders = await headers();
  const cookie = requestHeaders.get("cookie") ?? "";

  const baseUrl =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_BETTER_AUTH_URL ||
    process.env.BETTER_AUTH_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:8081";

  try {
    const response = await fetch(`${baseUrl}/api/auth/get-session`, {
      headers: { cookie },
      cache: "no-store",
    });

    if (response.status === 429) {
      return {
        session: null,
        rateLimited: true,
        retryAfterSeconds: readRetryAfterSeconds(response.headers),
      };
    }

    if (!response.ok) {
      return { session: null, rateLimited: false, retryAfterSeconds: null };
    }

    const data = (await response.json()) as Session | null;
    return {
      session: data?.user ? data : null,
      rateLimited: false,
      retryAfterSeconds: null,
    };
  } catch {
    return { session: null, rateLimited: false, retryAfterSeconds: null };
  }
});

/** Backwards-compatible read for pages that only need the session value. */
export async function getSession(): Promise<Session | null> {
  return (await getSessionState()).session;
}
