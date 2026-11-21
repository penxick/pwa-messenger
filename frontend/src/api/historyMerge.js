export function mergeHistory(previous, page, userId) {
  if (page.historyRevision != null && previous?.historyRevision != null
    && page.historyRevision < previous.historyRevision) return previous;
  const cleared = Math.max(previous?.clearedThroughMessageId || 0, page.clearedThroughMessageId || 0);
  const read = Math.max(previous?.recipientReadThrough || 0, page.recipientReadThrough || 0);
  if (previous?.initialized && page.items.length === 0
    && (page.historyRevision == null || page.historyRevision === previous.historyRevision)
    && cleared === (previous.clearedThroughMessageId || 0)
    && read === (previous.recipientReadThrough || 0)) return previous;
  const byId = new Map((previous?.items || []).map(item => [item.id, item]));
  for (const item of page.items) byId.set(item.id, item);
  const items = [...byId.values()].filter(item => item.id > cleared).sort((a, b) => a.id - b.id)
    .map(item => String(item.sender?.id) === String(userId) && item.id <= read ? { ...item, readByRecipient: true } : item);
  return { ...previous, items, clearedThroughMessageId: cleared, recipientReadThrough: read, initialized: true,
    ...(page.historyRevision == null ? {} : { historyRevision: page.historyRevision, pinnedMessage: page.pinnedMessage ?? null }),
  };
}
