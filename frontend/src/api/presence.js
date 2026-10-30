import { useQueries } from '@tanstack/react-query';
import { authFetch } from './api';
import { accountKey } from './queryClient';

export function usePresence(userId, peerIds, enabled = true) {
  const ids = [...new Set(peerIds.filter(Boolean).map(String))].sort();
  const results = useQueries({ queries: ids.map(id => ({
    queryKey: accountKey(userId, 'presence', id),
    queryFn: async ({ signal }) => {
      const response = await authFetch(`/api/presence/${id}`, { signal });
      if (!response.ok) throw new Error('Не удалось обновить статус');
      return Boolean((await response.json()).online);
    },
    enabled: Boolean(userId && enabled),
    staleTime: 15000,
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
  })) });
  return Object.fromEntries(ids.map((id, index) => [id, results[index].data ?? false]));
}
