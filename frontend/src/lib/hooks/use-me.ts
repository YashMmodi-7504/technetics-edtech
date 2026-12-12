"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useHydrationSafe } from "@/lib/api/hooks";
import type { MeOut } from "@/lib/api/types";

export const meQueryKey = ["me"] as const;

export function useMe() {
  return useHydrationSafe(
    useQuery({
      queryKey: meQueryKey,
      queryFn: ({ signal }) => api.get<MeOut>("/me", undefined, { signal }),
      staleTime: 30_000,
    }),
  );
}
