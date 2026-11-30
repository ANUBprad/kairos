import { redirect } from "next/navigation";
import { authRoutes } from "./auth-routes";
import { getSessionState } from "./auth-server";

/** A rate-limited session check must not bounce an existing user anywhere. */
export async function unauth() {
  const { session, rateLimited } = await getSessionState();

  if (session) {
    redirect(authRoutes.dashboard);
  }

  if (rateLimited) return;
}
