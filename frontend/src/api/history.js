import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryClient, accountKey } from './queryClient';
import { getMessagePage } from './api';
import { cacheMessages, seedCachedHistory, clearCachedMessages, denyCachedChat, purgeClearedMaterials } from './sessionCache';
import { olderPageOptions } from './historyPage.js';
import { mergeHistory } from './historyMerge.js';
import { historyPollInterval } from './polling.js';
import { sessionSignal } from './session.js';
export { mergeHistory } from './historyMerge.js';

export function useChatHistory(userId, chatId, enabled) {
  const key = accountKey(userId, 'history', chatId);
  seedCachedHistory(userId, chatId);
  const query = useQuery({
    queryKey: key,
    enabled: Boolean(enabled && userId && chatId),
    staleTime: 0,
    refetchInterval: historyPollInterval,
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
      if ((next.clearedThroughMessageId || 0) > (previous?.clearedThroughMessageId || 0)) {
        await purgeClearedMaterials(userId, chatId, next.clearedThroughMessageId);
        clearCachedMessages(userId, chatId);
      }
      // Preserve messages confirmed while the request was in flight.
      // Read after asynchronous cleanup too: a send may complete during cancellation.
      const current = queryClient.getQueryData(key);
      if (current !== previous && current?.items) {
        next = mergeHistory(next, { ...current, items: current.items || [] }, userId);
        if (current.nextBefore && (!next.nextBefore || current.nextBefore < next.nextBefore)) {
          next.hasOlder = current.hasOlder;
          next.nextBefore = current.nextBefore;
        }
      }
      return { ...next, pollCursor, accessDenied: false };
    },
  });
  const remoteDenied = [403, 404].includes(query.error?.status);
  const denied = Boolean(query.data?.accessDenied) || remoteDenied;
  useEffect(() => {
    if (remoteDenied) void denyCachedChat(userId, chatId);
  }, [remoteDenied, userId, chatId]);
  useEffect(() => {
    if (denied) clearCachedMessages(userId, chatId);
    else if (query.data?.items) cacheMessages(userId, chatId, query.data.items);
  }, [query.data, userId, chatId, denied]);

  async function loadOlder(beforeCommit) {
    const current = queryClient.getQueryData(key);
    if (!current?.hasOlder || !current.nextBefore) return;
    const lifetime = sessionSignal();
    const originalQuery = queryClient.getQueryCache().find({ queryKey: key, exact: true });
    let page;
    try {
      page = await queryClient.fetchQuery(olderPageOptions(key, current.nextBefore,
        ({ signal }) => getMessagePage(chatId, { before: current.nextBefore }, { signal })));
    } catch (error) {
      if (!lifetime.aborted && [403, 404].includes(error.status)) await denyCachedChat(userId, chatId);
      throw error;
    }
    const latest = queryClient.getQueryData(key);
    if ((page.clearedThroughMessageId || 0) > (latest?.clearedThroughMessageId || 0)) {
      await purgeClearedMaterials(userId, chatId, page.clearedThroughMessageId);
      clearCachedMessages(userId, chatId);
    }
    const committed = queryClient.getQueryData(key);
    if (lifetime.aborted || queryClient.getQueryCache().find({ queryKey: key, exact: true }) !== originalQuery
      || !committed?.initialized || committed.accessDenied) return;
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
