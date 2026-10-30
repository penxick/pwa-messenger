import { useQueries } from '@tanstack/react-query';
import { authFetch } from './api';
import { accountKey } from './queryClient';

export function usePresence(userId, peerIds, enabled = true) {
  const ids = [...new Set(peerIds.filter(Boolean).map(String))].sort();
  const batches = [];
  for (let offset = 0; offset < ids.length; offset += 100) batches.push(ids.slice(offset, offset + 100));
  const results = useQueries({ queries: batches.map(batch => ({
    queryKey: accountKey(userId, 'presence-batch', ...batch),
    queryFn: async ({ signal }) => {
      const response = await authFetch(`/api/presence/batch?ids=${batch.join(',')}`, { signal });
      if (!response.ok) throw new Error('Не удалось обновить статус');
      return response.json();
    },
    enabled: Boolean(userId && enabled),
    staleTime: 15000,
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
  })) });
  return Object.assign({}, ...results.map(result => result.data || {}));
}
