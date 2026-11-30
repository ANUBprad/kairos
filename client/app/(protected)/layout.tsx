import { redirect } from "next/navigation";
import { getSessionState } from "@/features/auth/lib/auth-server";
import { SessionRateLimitNotice } from "@/features/auth/components/session-rate-limit-notice";
import { authRoutes } from "@/features/auth/lib/auth-routes";

export default async function ProtectedRouteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { session, rateLimited, retryAfterSeconds } = await getSessionState();

  if (!session && !rateLimited) {
    redirect(authRoutes.login);
  }

  if (rateLimited) {
    return <SessionRateLimitNotice retryAfterSeconds={retryAfterSeconds} />;
  }

  return <>{children}</>;
}
