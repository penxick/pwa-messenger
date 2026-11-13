import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryClient, accountKey } from './queryClient';
import { getMessagePage } from './api';
import { cacheMessages, getCachedMessages, clearCachedMessages } from './sessionCache';

export function mergeHistory(previous, page, userId) {
  const cleared = Math.max(previous?.clearedThroughMessageId || 0, page.clearedThroughMessageId || 0);
  const read = Math.max(previous?.recipientReadThrough || 0, page.recipientReadThrough || 0);
  const byId = new Map((previous?.items || []).map(item => [item.id, item]));
  for (const item of page.items) byId.set(item.id, item);
  const items = [...byId.values()].filter(item => item.id > cleared).sort((a, b) => a.id - b.id)
    .map(item => String(item.sender?.id) === String(userId) && item.id <= read ? { ...item, readByRecipient: true } : item);
  return { ...previous, items, clearedThroughMessageId: cleared, recipientReadThrough: read, initialized: true };
}

export function useChatHistory(userId, chatId, enabled) {
  const key = accountKey(userId, 'history', chatId);
  const query = useQuery({
    queryKey: key,
    enabled: Boolean(enabled && userId && chatId),
    initialData: () => {
      const items = getCachedMessages(userId, chatId);
      return items ? { items, initialized: false } : undefined;
    },
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchInterval: q => {
      const status = q.state.error?.status;
      if (q.state.data?.accessDenied || (status >= 400 && status < 500 && ![408, 429].includes(status))) return false;
      // Transient network/server failures must not freeze an open chat indefinitely.
      return q.state.error ? Math.min(30000, 5000 * 2 ** Math.min(q.state.errorUpdateCount, 3)) : 5000;
    },
    queryFn: async ({ signal }) => {
      const previous = queryClient.getQueryData(key);
      const after = previous?.initialized ? previous.pollCursor : undefined;
      let page = await getMessagePage(chatId, { after }, { signal });
      let next = mergeHistory(after != null ? previous : null, page, userId);
      if (after == null) next = { ...next, hasOlder: page.hasMore, nextBefore: page.nextBefore };
      // Catch up without skipping messages when more than one page arrived between polls.
      while (after != null && page.hasMore && page.items.length) {
        page = await getMessagePage(chatId, { after: page.items.at(-1).id }, { signal });
        next = mergeHistory(next, page, userId);
      }
      // Only a fetched history page establishes a complete cursor. Send acknowledgements
      // can have higher IDs than peer messages not yet observed by this client.
      const pollCursor = Math.max(after || 0, next.clearedThroughMessageId || 0,
        page.items.at(-1)?.id || 0);
      // Preserve messages confirmed while the request was in flight.
      const current = queryClient.getQueryData(key);
      if (current !== previous && current?.items) {
        next = mergeHistory(next, { ...current, items: current.items || [] }, userId);
        if (current.nextBefore && (!next.nextBefore || current.nextBefore < next.nextBefore)) {
          next.hasOlder = current.hasOlder;
          next.nextBefore = current.nextBefore;
        }
      }
      if ((next.clearedThroughMessageId || 0) > (previous?.clearedThroughMessageId || 0)) clearCachedMessages(userId, chatId);
      return { ...next, pollCursor, accessDenied: false };
    },
  });
  const denied = Boolean(query.data?.accessDenied) || [403, 404].includes(query.error?.status);
  useEffect(() => {
    if (denied) clearCachedMessages(userId, chatId);
    else if (query.data?.items) cacheMessages(userId, chatId, query.data.items);
  }, [query.data, userId, chatId, denied]);

  async function loadOlder(beforeCommit) {
    const current = queryClient.getQueryData(key);
    if (!current?.hasOlder || !current.nextBefore) return;
    const page = await queryClient.fetchQuery({ queryKey: [...key, 'before', current.nextBefore],
      queryFn: ({ signal }) => getMessagePage(chatId, { before: current.nextBefore }, { signal }), staleTime: 30000 });
    beforeCommit?.();
    queryClient.setQueryData(key, latest => ({ ...mergeHistory(latest, page, userId), hasOlder: page.hasMore, nextBefore: page.nextBefore }));
  }

  function addSent(sent) {
    // A successful send does not establish a complete history cursor. The first
    // history request must still fetch the latest page, including earlier messages.
    queryClient.setQueryData(key, current => ({
      ...mergeHistory(current, { items: [sent] }, userId),
      initialized: current?.initialized === true,
    }));
    queryClient.invalidateQueries({ queryKey: accountKey(userId, 'chats') });
  }
  return { ...query, error: query.error || (query.data?.accessDenied ? new Error('Нет доступа') : null), denied, data: denied ? undefined : query.data, loadOlder, addSent };
}
