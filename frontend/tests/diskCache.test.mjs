import { test } from 'node:test';
import assert from 'node:assert/strict';

const prefix = 'penx_visible_cache_v2_';
const values = {};
let quota = Infinity;
globalThis.localStorage = new Proxy(values, { get(target, key) {
  if (key === 'getItem') return name => target[name] ?? null;
  if (key === 'removeItem') return name => { delete target[name]; };
  if (key === 'setItem') return (name, value) => {
    const next = { ...target, [name]: String(value) };
    if (Object.entries(next).reduce((n, [k, v]) => n + k.length + v.length, 0) > quota) throw new DOMException('Quota', 'QuotaExceededError');
    target[name] = String(value);
  };
  return target[key];
} });
const { cacheMessages, getCachedMessages, cacheProfile, getCachedProfile } = await import('../src/api/sessionCache.js');
const { queryClient } = await import('../src/api/queryClient.js');
const { readDisk, writeDisk } = await import('../src/api/diskCache.js');
function reset() { for (const key of Object.keys(values)) delete values[key]; quota = Infinity; }
function size() { return Object.entries(values).filter(([key]) => key.startsWith(prefix)).reduce((n, [key, value]) => n + key.length + value.length, 0); }

test('disk history stays within a shared budget and retains newest chats', () => {
  reset();
  values.authToken = 'preserved-token'; values.appTheme = 'white';
  for (let chat = 1; chat <= 4; chat++) cacheMessages(1, chat, [{ id: chat, text: 'x'.repeat(400000) }]);
  assert.ok(size() <= 1000000, `cache size ${size()}`);
  assert.equal(getCachedMessages(1, 1), null);
  assert.equal(getCachedMessages(1, 4)[0].id, 4);
  assert.equal(values.authToken, 'preserved-token'); assert.equal(values.appTheme, 'white');
});

test('oversized replacement does not retain an outdated history snapshot', () => {
  reset();
  cacheMessages(1, 7, [{ id: 1, text: 'old synthetic snapshot' }]);
  cacheMessages(1, 7, [{ id: 2, text: 'x'.repeat(650000) }]);
  assert.equal(getCachedMessages(1, 7), null);
});

test('smaller browser quota evicts only cache entries and saves the current snapshot', () => {
  reset(); quota = 600000;
  values.authToken = 'preserved';
  cacheMessages(1, 1, [{ id: 1, text: 'x'.repeat(400000) }]);
  cacheMessages(1, 2, [{ id: 2, text: 'x'.repeat(400000) }]);
  assert.equal(getCachedMessages(1, 1), null);
  assert.equal(getCachedMessages(1, 2)?.[0].id, 2);
  assert.equal(values.authToken, 'preserved');
});

test('reads existing v2 envelope by account and removes expired or malformed timestamps', () => {
  reset();
  const data = [{ id: 9 }];
  values[`${prefix}1_messages_7`] = JSON.stringify({ time: Date.now(), data });
  assert.deepEqual(getCachedMessages(1, 7), data);
  assert.equal(getCachedMessages(2, 7), null);
  for (const time of [undefined, 'today', Date.now() - 8 * 86400000, Date.now() + 86400000]) {
    values[`${prefix}1_messages_8`] = JSON.stringify({ time, data });
    assert.equal(getCachedMessages(1, 8), null);
    assert.equal(Object.hasOwn(values, `${prefix}1_messages_8`), false);
  }
  values[`${prefix}1_messages_8`] = 'invalid JSON';
  assert.equal(getCachedMessages(1, 8), null);
  assert.equal(Object.hasOwn(values, `${prefix}1_messages_8`), false);
});

test('replacement counts only the new value and prunes expired cache without touching other namespaces', () => {
  reset();
  const theme = 'penx_chat_theme';
  values[theme] = 'preserved';
  values[`${prefix}2_messages_1`] = JSON.stringify({ time: 0, data: 'x'.repeat(400000) });
  writeDisk(1, 'first', 'x'.repeat(400000));
  writeDisk(1, 'second', 'x'.repeat(400000));
  writeDisk(1, 'first', 'y'.repeat(400000));
  assert.equal(readDisk(1, 'second')?.length, 400000);
  assert.equal(readDisk(1, 'first')?.[0], 'y');
  assert.equal(Object.hasOwn(values, `${prefix}2_messages_1`), false);
  assert.equal(values[theme], 'preserved');
  writeDisk(1, 'first', 'z'.repeat(1000000));
  assert.equal(readDisk(1, 'first'), null);
  assert.equal(readDisk(1, 'second')?.length, 400000);
});

test('disabled storage is optional and cannot break reads or writes', () => {
  reset();
  const storage = globalThis.localStorage;
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new DOMException('Disabled', 'SecurityError'); } });
    assert.equal(readDisk(1, 'first'), null);
    assert.doesNotThrow(() => writeDisk(1, 'first', 'synthetic'));
  } finally { Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: storage }); }
});

test('exhausted quota stops after own cache is empty and keeps unrelated storage', () => {
  reset();
  cacheMessages(1, 1, [{ id: 1 }]);
  values.user = 'synthetic-account';
  quota = 0;
  assert.doesNotThrow(() => cacheMessages(1, 1, [{ id: 2 }]));
  assert.equal(getCachedMessages(1, 1), null);
  assert.equal(values.user, 'synthetic-account');
});

test('oversized profile drops stale disk copy while retaining fresh Query data', () => {
  reset();
  cacheProfile(1, { id: 1, bio: 'old' });
  const fresh = { id: 1, bio: 'x'.repeat(100000) };
  cacheProfile(1, fresh);
  assert.equal(readDisk(1, 'profile'), null);
  assert.deepEqual(getCachedProfile(1), fresh);
  queryClient.clear();
});
