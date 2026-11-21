import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
function harness(windows = []) {
  const handlers = {}, notifications = [], opened = [];
  vm.runInNewContext(source, { URL, self: {
    addEventListener: (name, handler) => { handlers[name] = handler; },
    clients: { matchAll: async () => windows, openWindow: async url => opened.push(url) },
    registration: { showNotification: async (title, options) => notifications.push({ title, ...options }) },
  } });
  return { handlers, notifications, opened };
}
async function push(h, data) {
  let done;
  h.handlers.push({ data: { json: () => data }, waitUntil: promise => { done = promise; } });
  await done;
}
test('push shows a quiet notification for the visible target conversation', async () => {
  const visible = harness([{ url: 'https://fixture.invalid/chats/7', visibilityState: 'visible' }]);
  await push(visible, { url: '/chats/7' });
  assert.equal(visible.notifications.length, 1);
  assert.equal(visible.notifications[0].silent, true);
  const hidden = harness([{ url: 'https://fixture.invalid/chats/7', visibilityState: 'hidden' }]);
  await push(hidden, { url: '/chats/7' });
  assert.equal(hidden.notifications.length, 1);
  assert.equal(hidden.notifications[0].silent, false);
  const other = harness([{ url: 'https://fixture.invalid/chats/8', visibilityState: 'visible' }]);
  await push(other, { url: '/chats/7' });
  assert.equal(other.notifications.length, 1);
});
test('push rejects external navigation targets and click opens safe fallback', async () => {
  const h = harness();
  await push(h, { url: 'https://untrusted.invalid/', body: 'fixture' });
  assert.equal(h.notifications[0].data.url, '/chats');
  let done, closed = false;
  h.handlers.notificationclick({ notification: { data: h.notifications[0].data, close: () => { closed = true; } }, waitUntil: p => { done = p; } });
  await done;
  assert.equal(closed, true);
  assert.deepEqual(h.opened, ['/chats']);
});
