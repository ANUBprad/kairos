import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_BETTER_AUTH_URL || "http://localhost:8081",
  sessionOptions: {
    // The server DAL is the authoritative initial check. Avoid focus-driven or
    // interval-driven duplicate session requests in the browser.
    refetchOnWindowFocus: false,
    refetchInterval: 0,
    refetchWhenOffline: false,
  },
});

export const { signIn, signUp, signOut, useSession } = authClient;
