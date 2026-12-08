"use client";

import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { resolveCreditWindow } from "../lib/plans";
import { UserUsage } from "../types";

export function useUsage() {
  const query = useQuery({
    queryKey: ["user-usage"],
    queryFn: async () => {
      return await apiClient<UserUsage>("/api/user/usage");
    },
    staleTime: 1000 * 15,
    refetchOnWindowFocus: true,
  });

  const usage = query.data;
  const creditWindow = resolveCreditWindow(usage);
  const plan = usage?.plan ?? "FREE";
  const isPro = plan === "PRO" || plan === "PRO_PLUS";
  const isProPlus = plan === "PRO_PLUS";
  const isFree = plan === "FREE";

  return {
    usage,
    ...creditWindow,
    creditHistory: usage?.creditHistory ?? [],
    isPro,
    isProPlus,
    isFree,
    plan,
    isLoading: query.isLoading,
    isError: query.error,
    error: query.error,
    refetch: query.refetch,
  };
}