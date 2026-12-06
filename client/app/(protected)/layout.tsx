import { redirect } from "next/navigation";

// Note: Authentication has been removed from Kairos.
// This layout now renders children without session enforcement.
// Users can access all routes without signing in.

export default function ProtectedRouteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // No longer checking session - all routes are public
  return <>{children}</>;
}