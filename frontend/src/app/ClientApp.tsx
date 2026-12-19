"use client";

import "@/lib/patchWouterHistory";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink, TRPCClientError } from "@trpc/client";
import superjson from "superjson";
import { trpc } from "@/lib/trpc";
import { useScopedOrganizationId } from "@/lib/orgScope";
import App from "@/App";
import { useState } from "react";

export default function ClientApp() {
  const [organizationId] = useScopedOrganizationId();
  return (
    <ScopedApp
      key={organizationId ?? "global"}
      organizationId={organizationId}
    />
  );
}

function ScopedApp({ organizationId }: { organizationId: string | null }) {
  const [queryClient] = useState(() => {
    return new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 30_000,
          gcTime: 10 * 60_000,
          refetchOnWindowFocus: false,
          refetchOnReconnect: false,
          retry: (failureCount, error) => {
            if (
              error instanceof TRPCClientError &&
              (error.data?.code === "UNAUTHORIZED" ||
                error.data?.code === "FORBIDDEN")
            ) {
              return false;
            }
            return failureCount < 1;
          },
        },
      },
    });
  });
  const [trpcClient] = useState(() =>
    trpc.createClient({
      links: [
        httpBatchLink({
          url: "/api/trpc",
          maxItems: 20,
          maxURLLength: 4000,
          transformer: superjson,
          fetch(input, init) {
            const headers = new Headers(init?.headers);
            if (organizationId) {
              headers.set("x-nexcore-org-id", organizationId);
            }
            return globalThis.fetch(input, {
              ...(init ?? {}),
              headers,
              credentials: "include",
            });
          },
        }),
      ],
    })
  );
  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </trpc.Provider>
  );
}
