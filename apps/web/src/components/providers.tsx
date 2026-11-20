'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { startBackgroundSync } from '@/lib/offline/sync';

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: (failureCount, error) =>
              error instanceof ApiError && error.retryable && failureCount < 3,
          },
        },
      }),
  );

  useEffect(() => startBackgroundSync(), []);

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
