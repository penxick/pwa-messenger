import { test } from 'node:test';
import assert from 'node:assert/strict';
const values = {};
globalThis.localStorage = new Proxy(values, { get(target, key) {
  if (key === 'getItem') return name => target[name] ?? null;
  if (key === 'setItem') return (name, value) => { target[name] = String(value); };
  if (key === 'removeItem') return name => { delete target[name]; };
  return target[key];
} });
const { seedCachedHistory, cacheMessages, denyCachedChat } = await import('../src/api/sessionCache.js');
const { queryClient, accountKey } = await import('../src/api/queryClient.js');
function reset() { queryClient.clear(); for (const name of Object.keys(values)) delete values[name]; }

test('disk history is immediately available but absent from the retained initial snapshot', async () => {
  reset();
  try {
    const key = accountKey(1, 'history', 7);
    cacheMessages(1, 7, [{ id: 1, text: 'Synthetic warm snapshot' }]);
    seedCachedHistory(1, 7);
    assert.equal(queryClient.getQueryData(key).items[0].id, 1);
    assert.equal(queryClient.getQueryState(key).dataUpdatedAt, 0);
    assert.equal(queryClient.getQueryData(key).initialized, false);
    const query = queryClient.getQueryCache().find({ queryKey: key, exact: true });
    assert.equal(query.resetState.data, undefined);
    await denyCachedChat(1, 7);
    assert.deepEqual(queryClient.getQueryData(key).items, []);
    assert.equal(query.resetState.data, undefined);
  } finally { reset(); }
});

test('existing denied or failed history cannot be repopulated by a disk seed', async () => {
  reset();
  try {
    const key = accountKey(1, 'history', 7);
    cacheMessages(1, 7, [{ id: 1, text: 'Synthetic stale snapshot' }]);
    queryClient.setQueryData(key, { items: [], accessDenied: true });
    seedCachedHistory(1, 7);
    assert.equal(queryClient.getQueryData(key).accessDenied, true);
    assert.deepEqual(queryClient.getQueryData(key).items, []);
    queryClient.removeQueries({ queryKey: key, exact: true });
    await assert.rejects(queryClient.fetchQuery({ queryKey: key, queryFn: async () => { throw new Error('Synthetic denied fetch'); } }));
    seedCachedHistory(1, 7);
    assert.equal(queryClient.getQueryData(key), undefined);
    assert.equal(queryClient.getQueryState(key).status, 'error');
  } finally { reset(); }
});
