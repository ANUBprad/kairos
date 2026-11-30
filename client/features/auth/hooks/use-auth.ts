"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { signIn, signUp, signOut, useSession } from "../lib/auth-client";
import { authRoutes } from "../lib/auth-routes";
import { authErrorFromQuery, friendlyAuthError, type AuthProvider } from "../lib/auth-error";
import { safeRedirectPath } from "../lib/safe-redirect";
import { readRetryAfterSeconds } from "../lib/retry-after";
import { useRouter } from "next/navigation";
import { useState } from "react";

function getClientOrigin(): string {
  if (typeof window !== "undefined") {
    return window.location.origin;
  }
  return process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
}

function getCallbackPath(): string {
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const cb = params.get("callbackUrl") ?? params.get("redirect");
    if (cb) return safeRedirectPath(cb);
  }
  return authRoutes.dashboard;
}

/** Builds a callback URL strictly on the current app origin. */
function toAbsoluteUrl(pathOrUrl: string): string {
  return new URL(safeRedirectPath(pathOrUrl), getClientOrigin()).toString();
}

/**
 * Better Auth appends `error` and `error_description` to this URL. Sending the
 * user back to the login form keeps the form state and lets us display a fixed,
 * provider-specific message instead of the default error page.
 */
function toErrorCallbackUrl(provider: AuthProvider, callbackPath: string): string {
  const url = new URL(authRoutes.login, getClientOrigin());
  url.searchParams.set("auth_provider", provider);
  url.searchParams.set("callbackUrl", safeRedirectPath(callbackPath));
  return url.toString();
}

function initialCallbackError(): string | null {
  if (typeof window === "undefined") return null;
  return authErrorFromQuery(new URLSearchParams(window.location.search));
}

function errorStatus(error: unknown): number | null {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : null;
}

function rateLimitMessage(retryAfterSeconds: number | null): string {
  return retryAfterSeconds && retryAfterSeconds > 0
    ? `Too many authentication attempts. Try again in ${retryAfterSeconds} seconds.`
    : "Too many authentication attempts. Please try again shortly.";
}

/** Captures Retry-After without scheduling an automatic retry. */
function rateLimitFetchOptions(onRetryAfter: (seconds: number | null) => void) {
  return {
    onError: (context: { response: Response }) => {
      onRetryAfter(readRetryAfterSeconds(context.response.headers));
    },
  };
}

export function useAuth() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useSession();
  const [authError, setAuthError] = useState<string | null>(initialCallbackError);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number | null>(null);

  const sessionRateLimited = errorStatus(session.error) === 429;
  const sessionUnauthenticated = errorStatus(session.error) === 401;

  const loginMutation = useMutation({
    retry: false,
    mutationFn: async ({
      email,
      password,
      rememberMe,
      callbackUrl,
    }: {
      email: string;
      password: string;
      rememberMe?: boolean;
      callbackUrl?: string;
    }) => {
      setAuthError(null);
      setRetryAfterSeconds(null);
      let localRetryAfter: number | null = null;
      const res = await signIn.email({
        email,
        password,
        fetchOptions: rateLimitFetchOptions((seconds) => {
          localRetryAfter = seconds;
          setRetryAfterSeconds(seconds);
        }),
        rememberMe,
      });
      if (res.error) {
        if (errorStatus(res.error) === 429) {
          throw new Error(rateLimitMessage(localRetryAfter));
        }
        throw new Error(res.error.message || "Failed to log in");
      }
      return { data: res.data, targetUrl: safeRedirectPath(callbackUrl || getCallbackPath()) };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries();
      router.push(result.targetUrl);
      router.refresh();
    },
    onError: (error: Error) => {
      setAuthError(error.message);
    },
  });

  const signupMutation = useMutation({
    retry: false,
    mutationFn: async ({
      name,
      email,
      password,
      callbackUrl,
    }: {
      name: string;
      email: string;
      password: string;
      callbackUrl?: string;
    }) => {
      setAuthError(null);
      setRetryAfterSeconds(null);
      let localRetryAfter: number | null = null;
      const res = await signUp.email(
        {
          name,
          email,
          password,
        },
        rateLimitFetchOptions((seconds) => {
          localRetryAfter = seconds;
          setRetryAfterSeconds(seconds);
        }),
      );
      if (res.error) {
        if (errorStatus(res.error) === 429) {
          throw new Error(rateLimitMessage(localRetryAfter));
        }
        throw new Error(res.error.message || "Failed to create account");
      }
      return { data: res.data, targetUrl: safeRedirectPath(callbackUrl || getCallbackPath()) };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries();
      router.push(result.targetUrl);
      router.refresh();
    },
    onError: (error: Error) => {
      setAuthError(error.message);
    },
  });

  const logoutMutation = useMutation({
    retry: false,
    mutationFn: async () => {
      const res = await signOut({
        fetchOptions: {
          onSuccess: () => {
            queryClient.clear();
            router.push(authRoutes.login);
            router.refresh();
          },
        },
      });
      if (res?.error) {
        throw new Error(res.error.message || "Failed to sign out");
      }
      return res?.data;
    },
    onSuccess: () => {
      queryClient.clear();
      router.push(authRoutes.login);
      router.refresh();
    },
  });

  const signInWithSocial = async (
    provider: AuthProvider,
    customCallbackUrl?: string,
  ) => {
    setAuthError(null);
    setRetryAfterSeconds(null);
    try {
      const targetPath = safeRedirectPath(customCallbackUrl || getCallbackPath());
      let localRetryAfter: number | null = null;
      const { data, error } = await signIn.social(
        {
          provider,
          callbackURL: toAbsoluteUrl(targetPath),
          errorCallbackURL: toErrorCallbackUrl(provider, targetPath),
        },
        rateLimitFetchOptions((seconds) => {
          localRetryAfter = seconds;
          setRetryAfterSeconds(seconds);
        }),
      );

      if (error) {
        setAuthError(
          errorStatus(error) === 429
            ? rateLimitMessage(localRetryAfter)
            : friendlyAuthError(error, provider),
        );
        return;
      }

      if (data?.url && data.redirect) {
        window.location.href = data.url;
      }
    } catch (err: unknown) {
      setAuthError(friendlyAuthError(err, provider));
    }
  };

  const signInWithGoogle = (customCallbackUrl?: string) =>
    signInWithSocial("google", customCallbackUrl);

  const signInWithGithub = (customCallbackUrl?: string) =>
    signInWithSocial("github", customCallbackUrl);

  return {
    session: session.data,
    isPending: session.isPending,
    error: session.error,
    isRateLimited: sessionRateLimited,
    isUnauthenticated: sessionUnauthenticated,
    retryAfterSeconds,
    authError,
    setAuthError,
    loginMutation,
    signupMutation,
    logoutMutation,
    signInWithGoogle,
    signInWithGithub,
  };
}
