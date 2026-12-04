import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({ defaultOptions: { queries: {
  staleTime: 5000,
  gcTime: 10 * 60 * 1000,
  retry: false,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
} } });
export const accountKey = (id, resource, ...parts) => ['account', String(id), resource, ...parts.map(String)];
