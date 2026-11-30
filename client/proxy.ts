import { NextResponse } from "next/server";

/**
 * Authorization is handled by the server-side DAL in the route layouts.
 *
 * Next.js Proxy runs on every navigation (including prefetches) and cannot
 * share the per-render session cache, so performing a full `/get-session`
 * fetch here duplicated auth requests and turned a 429 into a login redirect.
 * See `features/auth/lib/auth-server.ts` for the single session source.
 */
export function proxy() {
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/workspace/:path*",
    "/settings/:path*",
    "/login",
    "/signup",
  ],
};
