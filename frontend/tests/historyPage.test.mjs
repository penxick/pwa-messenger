import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { olderPageOptions } from '../src/api/historyPage.js';

test('merged older pages release their one-shot query while main history remains', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 600000 } } });
  const key = ['account', '1', 'history', '7'];
  try {
    for (let before = 51; before <= 251; before += 50) {
      const page = await client.fetchQuery(olderPageOptions(key, before, async () => ({ items: [{ id: before - 1, text: 'Synthetic page' }] })));
      client.setQueryData(key, old => ({ items: [...(old?.items || []), ...page.items] }));
    }
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(client.getQueryCache().findAll({ predicate: query => query.queryKey.includes('before') }).length, 0);
    assert.equal(client.getQueryData(key).items.length, 5);
  } finally { client.clear(); }
});

test('concurrent consumers share an unfinished page and cancellation still aborts the loader', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = ['account', '1', 'history', '7'];
  let calls = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  const options = olderPageOptions(key, 51, async () => { calls++; await gate; return { items: [{ id: 1 }] }; });
  try {
    const first = client.fetchQuery(options);
    const second = client.fetchQuery(options);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(calls, 1);
    release();
    assert.deepEqual(await first, await second);
    let signal;
    const cancelled = client.fetchQuery(olderPageOptions(key, 1, ({ signal: current }) => {
      signal = current;
      return new Promise((resolve, reject) => current.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }));
    }));
    const rejected = assert.rejects(cancelled);
    await client.cancelQueries({ queryKey: [...key, 'before', 1] });
    assert.equal(signal.aborted, true);
    await rejected;
  } finally { release(); client.clear(); }
});
