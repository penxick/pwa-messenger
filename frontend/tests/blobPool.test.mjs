import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBlobPool } from '../src/api/blobPool.js';

test('shared blobs keep active consumers and evict idle bytes', async () => {
  const pool = createBlobPool(0);
  let calls = 0;
  const loader = async () => { calls++; return new Blob(['test']); };
  const first = pool.acquire('account/file', loader);
  const second = pool.acquire('account/file', loader);
  const url = await first.promise;
  assert.equal(await second.promise, url);
  assert.equal(calls, 1);
  first.release();
  assert.equal(await (await fetch(url)).text(), 'test');
  second.release();
  await assert.rejects(fetch(url));
});
test('last release aborts pending work and session clear revokes active blobs', async () => {
  const pool = createBlobPool();
  let signal;
  const pending = pool.acquire('pending', value => { signal = value; return new Promise((resolve, reject) => value.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))); });
  await Promise.resolve();
  pending.release();
  assert.equal(signal.aborted, true);
  await assert.rejects(pending.promise);
  const active = pool.acquire('active', async () => new Blob(['private']));
  const url = await active.promise;
  pool.clear();
  await assert.rejects(fetch(url));
  active.release();
});

test('chat invalidation revokes only matching attachments', async () => {
  const pool = createBlobPool();
  const a = pool.acquire('chat-a', async () => new Blob(['a']));
  const b = pool.acquire('chat-b', async () => new Blob(['b']));
  const [first, second] = await Promise.all([a.promise, b.promise]);
  pool.invalidate(key => key === 'chat-a');
  await assert.rejects(fetch(first));
  assert.equal(await (await fetch(second)).text(), 'b');
  a.release(); b.release(); pool.clear();
});
