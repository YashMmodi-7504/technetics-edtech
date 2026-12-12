"use client";

import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { isApiError } from "@/lib/api/client";
import { NOTIFICATIONS_KEY } from "@/lib/api/notifications";

function makeQueryClient() {
  // Any successful change (an upload, a saved link, a phase submission...) may have created a
  // server-side notification: refresh the bell straight away instead of waiting for the poll.
  // Marking notifications as read updates the count itself, so it is excluded.
  const client: QueryClient = new QueryClient({
    mutationCache: new MutationCache({
      onSuccess: (_data, _vars, _ctx, mutation) => {
        if (mutation.options.mutationKey?.[0] === NOTIFICATIONS_KEY[0]) return;
        void client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          // Client errors (auth, permission, validation, not found, conflicts) are not retried.
          if (isApiError(error) && error.status >= 400 && error.status < 500) return false;
          return failureCount < 2;
        },
      },
      mutations: { retry: false },
    },
  });
  return client;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider delayDuration={200}>
        {children}
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
