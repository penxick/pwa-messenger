import { test } from 'node:test';
import assert from 'node:assert/strict';

function storage() {
  return new Proxy({}, { get(target, key) {
    if (key === 'getItem') return name => target[name] ?? null;
    if (key === 'setItem') return (name, value) => { target[name] = String(value); };
    if (key === 'removeItem') return name => { delete target[name]; };
    return target[key];
  }});
}
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
globalThis.window = new EventTarget();
const session = await import('../src/api/session.js');
const { authFetch } = await import('../src/api/api.js');

test('switching account cancels old requests and removes private caches, preserving theme', () => {
  session.startSession({ id: 1 }, 'first');
  const old = session.sessionSignal();
  localStorage.setItem('penx_visible_cache_v2_1_chats', 'private');
  localStorage.setItem('appTheme', 'white');
  sessionStorage.setItem('penx-chat-info-1-8', 'private');
  session.startSession({ id: 2 }, 'second');
  assert.equal(old.aborted, true);
  assert.equal(localStorage.getItem('penx_visible_cache_v2_1_chats'), null);
  assert.equal(sessionStorage.getItem('penx-chat-info-1-8'), null);
  assert.equal(localStorage.getItem('appTheme'), 'white');
});
test('late response from previous session is rejected even if transport ignores cancellation', async () => {
  session.startSession({ id: 1 }, 'old');
  let resolve;
  globalThis.fetch = () => new Promise(done => { resolve = done; });
  const pending = authFetch('/api/chats/1');
  session.startSession({ id: 2 }, 'new');
  resolve(new Response('{}'));
  await assert.rejects(pending, { name: 'AbortError' });
});
test('401 expires authenticated session', async () => {
  session.startSession({ id: 1 }, 'expired');
  globalThis.fetch = async () => new Response('', { status: 401 });
  await authFetch('/api/chats/1');
  assert.equal(session.sessionSnapshot(), null);
  assert.equal(localStorage.getItem('user'), null);
});
test('cross-tab token change aborts the old session', () => {
  session.startSession({ id: 1 }, 'first');
  const old = session.sessionSignal();
  localStorage.setItem('authToken', 'other-tab');
  const event = new Event('storage');
  Object.defineProperty(event, 'key', { value: 'authToken' });
  window.dispatchEvent(event);
  assert.equal(old.aborted, true);
  assert.equal(session.sessionSnapshot(), 'other-tab');
});
