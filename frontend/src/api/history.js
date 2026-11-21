import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryClient, accountKey } from './queryClient';
import { getMessagePage } from './api';
import { clearCachedMessages, denyCachedChat, purgeClearedMaterials, purgeMessageActions } from './sessionCache';
import { aroundMessage } from './messageActions.js';
import { olderPageOptions } from './historyPage.js';
import { mergeHistory } from './historyMerge.js';
import { historyPollInterval } from './polling.js';
import { sessionSignal } from './session.js';
export { mergeHistory } from './historyMerge.js';

export function useChatHistory(userId, chatId, enabled) {
  const key = accountKey(userId, 'history', chatId);
  const query = useQuery({
    queryKey: key,
    enabled: Boolean(enabled && userId && chatId),
    staleTime: 0,
    refetchInterval: historyPollInterval,
    queryFn: async ({ signal }) => {
      const previous = queryClient.getQueryData(key);
      const after = previous?.initialized ? previous.pollCursor : undefined;
      let page = await getMessagePage(chatId, { after }, { signal });
      async function replaceChangedWindow(revision) {
        queryClient.setQueryData(key, { items: [], initialized: false, historyRevision: revision });
        await purgeMessageActions(userId, chatId);
        const fresh = await getMessagePage(chatId, {}, { signal });
        if (fresh.historyRevision < revision) throw new Error('История изменилась. Обновите переписку.');
        return { ...mergeHistory(null, fresh, userId), hasOlder: fresh.hasMore, nextBefore: fresh.nextBefore,
          pollCursor: Math.max(fresh.clearedThroughMessageId || 0, fresh.items.at(-1)?.id || 0), accessDenied: false };
      }
      const changed = result => previous?.initialized && result.historyRevision != null
        && result.historyRevision !== previous.historyRevision;
      if (changed(page)) return replaceChangedWindow(page.historyRevision);
      let next = mergeHistory(after != null ? previous : null, page, userId);
      if (after == null) next = { ...next, hasOlder: page.hasMore, nextBefore: page.nextBefore };
      // Catch up without skipping messages when more than one page arrived between polls.
      while (after != null && page.hasMore && page.items.length) {
        page = await getMessagePage(chatId, { after: page.items.at(-1).id }, { signal });
        if (changed(page)) return replaceChangedWindow(page.historyRevision);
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
      if (current !== previous && current?.items && current.historyRevision === next.historyRevision) {
        const updates = new Set(next.items.map(item => item.id));
        next = mergeHistory(next, { ...current, items: current.items.filter(item => !updates.has(item.id)) }, userId);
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
  }, [userId, chatId, denied]);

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
    if (page.historyRevision != null && page.historyRevision !== latest?.historyRevision) {
      if (!lifetime.aborted && page.historyRevision > (latest?.historyRevision ?? -1)) await refreshActions();
      return;
    }
    if ((page.clearedThroughMessageId || 0) > (latest?.clearedThroughMessageId || 0)) {
      await purgeClearedMaterials(userId, chatId, page.clearedThroughMessageId);
      clearCachedMessages(userId, chatId);
    }
    const committed = queryClient.getQueryData(key);
    if (lifetime.aborted || queryClient.getQueryCache().find({ queryKey: key, exact: true }) !== originalQuery
      || !committed?.initialized || committed.accessDenied
      || committed.historyRevision !== page.historyRevision) return;
    beforeCommit?.();
    queryClient.setQueryData(key, latest => ({ ...mergeHistory(latest, page, userId), hasOlder: page.hasMore, nextBefore: page.nextBefore }));
  }

  function addSent(sent, observedRevision) {
    // A successful send does not establish a complete history cursor. The first
    // history request must still fetch the latest page, including earlier messages.
    queryClient.setQueryData(key, current => current?.historyRevision !== observedRevision ? current : ({
      ...mergeHistory(current, { items: [sent] }, userId),
      initialized: current?.initialized === true,
    }));
    queryClient.invalidateQueries({ queryKey: accountKey(userId, 'chats') });
  }

  async function refreshActions() {
    const lifetime = sessionSignal();
    await queryClient.cancelQueries({ queryKey: key });
    if (lifetime.aborted) return;
    queryClient.setQueryData(key, { items: [], initialized: false });
    await purgeMessageActions(userId, chatId);
    await queryClient.invalidateQueries({ queryKey: key, exact: true });
  }

  async function openAround(messageId) {
    const lifetime = sessionSignal();
    const before = queryClient.getQueryData(key);
    if (!before?.initialized) return false;
    if (before.items.some(message => String(message.id) === String(messageId))) return true;
    let page;
    try { page = await aroundMessage(chatId, messageId, { signal: lifetime }); }
    catch (error) { if ([403, 404, 410].includes(error.status)) return false; throw error; }
    if (lifetime.aborted || queryClient.getQueryData(key)?.historyRevision !== page.historyRevision
      || !page.items.some(message => String(message.id) === String(messageId))) return false;
    // A target window may be disjoint. Leave both ordinary paging cursors unchanged.
    queryClient.setQueryData(key, latest => latest?.initialized && latest.historyRevision === page.historyRevision
      ? mergeHistory(latest, page, userId) : latest);
    return true;
  }
  return { ...query, error: query.error || (query.data?.accessDenied ? new Error('Нет доступа') : null), denied, data: denied ? undefined : query.data, loadOlder, addSent, refreshActions, openAround };
}
