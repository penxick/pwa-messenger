export function createBlobPool(limit = 32 * 1024 * 1024) {
  const entries = new Map();
  function remove(key, entry) {
    entries.delete(key);
    entry.controller.abort();
    if (entry.url) URL.revokeObjectURL(entry.url);
  }
  function trim() {
    const idle = [...entries].filter(([, entry]) => !entry.refs && entry.url);
    let bytes = idle.reduce((total, [, entry]) => total + entry.size, 0);
    for (const [key, entry] of idle) {
      if (bytes <= limit) break;
      bytes -= entry.size;
      remove(key, entry);
    }
  }
  return {
    acquire(key, loader) {
      let entry = entries.get(key);
      if (!entry) {
        entry = { refs: 0, controller: new AbortController() };
        entries.set(key, entry);
        entry.promise = Promise.resolve().then(() => {
          if (entry.controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
          return loader(entry.controller.signal);
        }).then(blob => {
          if (entry.controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
          entry.size = blob.size;
          entry.url = URL.createObjectURL(blob);
          return entry.url;
        }).catch(error => {
          if (entries.get(key) === entry) remove(key, entry);
          throw error;
        });
      }
      entry.refs++;
      let released = false;
      return { promise: entry.promise, release() {
        if (released) return;
        released = true;
        entry.refs--;
        if (entries.get(key) !== entry || entry.refs) return;
        if (!entry.url) remove(key, entry);
        else { entries.delete(key); entries.set(key, entry); trim(); }
      } };
    },
    clear() { for (const [key, entry] of entries) remove(key, entry); },
    invalidate(predicate) { for (const [key, entry] of entries) if (predicate(key)) remove(key, entry); },
  };
}
export const blobPool = createBlobPool();
