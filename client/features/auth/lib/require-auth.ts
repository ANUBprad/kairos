import { redirect } from "next/navigation";
import { authRoutes } from "./auth-routes";
import { getSessionState, type Session } from "./auth-server";

/**
 * Redirects only when the session check proves the user is unauthenticated.
 * A 429 is a temporary rate-limit response, not a logout, so it must not
 * produce a login redirect or another auth request.
 */
export async function requireAuth(): Promise<Session | null> {
  const { session, rateLimited } = await getSessionState();

  if (!session && !rateLimited) {
    redirect(authRoutes.login);
  }

  return session;
}
