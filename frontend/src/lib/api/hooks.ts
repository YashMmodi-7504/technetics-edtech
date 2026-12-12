"use client";

import { useSyncExternalStore } from "react";
import { useQuery, type QueryKey, type UseQueryOptions, type UseQueryResult } from "@tanstack/react-query";
import { api, isApiError, type QueryValue } from "./client";

const subscribeNever = () => () => {};

/** `false` on the server and during the hydration render; `true` for every other client render. */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribeNever, () => true, () => false);
}

/**
 * Show a query as pending during hydration, exactly as the server rendered it.
 *
 * The session lives in an HttpOnly cookie, so the server always renders queries as pending. A page
 * segment can hydrate after the app shell, and a query the shell shares with the page (`/me`, the
 * phase list, a dashboard, the unread count) may already have resolved by then. Rendering that data
 * during hydration would not match the server HTML. React re-renders straight after hydration with the
 * real result, so this costs one render. Client-side navigations never take this path.
 */
export function useHydrationSafe<TData, TError>(result: UseQueryResult<TData, TError>): UseQueryResult<TData, TError> {
  const hydrated = useHydrated();
  if (hydrated || result.status === "pending") return result;
  return {
    ...result,
    data: undefined,
    error: null,
    status: "pending",
    isPending: true,
    isSuccess: false,
    isError: false,
    isLoadingError: false,
    isRefetchError: false,
    isPlaceholderData: false,
  } as UseQueryResult<TData, TError>;
}

/** GET a contract path with TanStack Query. */
export function useApiQuery<T>(
  key: QueryKey,
  path: string,
  query?: Record<string, QueryValue>,
  options?: Omit<UseQueryOptions<T>, "queryKey" | "queryFn">,
) {
  return useHydrationSafe(
    useQuery<T>({
      queryKey: key,
      queryFn: ({ signal }) => api.get<T>(path, query, { signal }),
      ...options,
    }),
  );
}

/**
 * GET a resource that legitimately may not exist yet (`... | 404` in the contract):
 * a 404 resolves to `null` instead of an error.
 */
export function useOptionalQuery<T>(
  key: QueryKey,
  path: string,
  options?: Omit<UseQueryOptions<T | null>, "queryKey" | "queryFn">,
) {
  return useQuery<T | null>({
    queryKey: key,
    queryFn: async ({ signal }) => {
      try {
        return await api.get<T>(path, undefined, { signal });
      } catch (error) {
        if (isApiError(error) && error.status === 404) return null;
        throw error;
      }
    },
    ...options,
  });
}
