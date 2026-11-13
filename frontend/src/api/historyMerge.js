export function mergeHistory(previous, page, userId) {
  const cleared = Math.max(previous?.clearedThroughMessageId || 0, page.clearedThroughMessageId || 0);
  const read = Math.max(previous?.recipientReadThrough || 0, page.recipientReadThrough || 0);
  if (previous?.initialized && page.items.length === 0
    && cleared === (previous.clearedThroughMessageId || 0)
    && read === (previous.recipientReadThrough || 0)) return previous;
  const byId = new Map((previous?.items || []).map(item => [item.id, item]));
  for (const item of page.items) byId.set(item.id, item);
  const items = [...byId.values()].filter(item => item.id > cleared).sort((a, b) => a.id - b.id)
    .map(item => String(item.sender?.id) === String(userId) && item.id <= read ? { ...item, readByRecipient: true } : item);
  return { ...previous, items, clearedThroughMessageId: cleared, recipientReadThrough: read, initialized: true };
}
