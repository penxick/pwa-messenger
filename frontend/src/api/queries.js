import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getUserChats, authFetch } from './api';
import { accountKey } from './queryClient';
import { getCachedChats, cacheChats, getCachedProfile, cacheProfile } from './sessionCache';
import { chatListPollInterval } from './polling.js';

export const profileOptions = userId => ({
  queryKey: accountKey(userId, 'profile'),
  queryFn: async ({ signal }) => {
    const response = await authFetch(`/api/users/${userId}/profile`, { signal });
    if (!response.ok) throw new Error('Не удалось загрузить профиль');
    return response.json();
  },
  staleTime: 120000,
});

export function useProfile(userId, enabled = true) {
  const query = useQuery({ ...profileOptions(userId), enabled: Boolean(userId && enabled),
    initialData: () => getCachedProfile(userId) || undefined,
    initialDataUpdatedAt: 0,
  });
  useEffect(() => { if (query.data) cacheProfile(userId, query.data); }, [userId, query.data]);
  return query;
}

export function useChats(userId, enabled = true) {
  const query = useQuery({ queryKey: accountKey(userId, 'chats'),
    queryFn: ({ signal }) => getUserChats(userId, { signal }),
    enabled: Boolean(userId && enabled),
    initialData: () => getCachedChats(userId) || undefined,
    initialDataUpdatedAt: 0,
    refetchInterval: chatListPollInterval,
  });
  useEffect(() => { if (query.data) cacheChats(userId, query.data); }, [userId, query.data]);
  return query;
}
