"use client";
import React, { useState } from 'react'
import { QueryClientProvider, QueryClient } from '@tanstack/react-query';

function isRateLimitError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    (error as { status?: unknown }).status === 429
  );
}

const QueryProvider = ({ children }: { children: React.ReactNode }) => {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Keep React Query's usual client retry budget, but never retry a
            // 429. Retry-After is surfaced by the error UI instead.
            retry: (failureCount, error) =>
              failureCount < 3 && !isRateLimitError(error),
          },
          mutations: { retry: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      {children}
    </QueryClientProvider>
  )
}

export default QueryProvider
