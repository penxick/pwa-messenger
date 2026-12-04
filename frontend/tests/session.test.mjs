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

test('deleted chat purges history pages and materials without clearing another chat', async () => {
  const { queryClient, accountKey } = await import('../src/api/queryClient.js');
  const { purgeDeletedChat } = await import('../src/api/sessionCache.js');
  queryClient.setQueryData(accountKey(1, 'history', 7), { items: [{ id: 1 }] });
  queryClient.setQueryData([...accountKey(1, 'history', 7), 'before', 5], { items: [{ id: 1 }] });
  queryClient.setQueryData(['account', '1', 'materials', 7, 'media'], { pages: ['private'] });
  queryClient.setQueryData(accountKey(1, 'history', 8), { items: [{ id: 2 }] });
  await purgeDeletedChat(1, 7);
  assert.deepEqual(queryClient.getQueryData(accountKey(1, 'history', 7)).items, []);
  assert.equal(queryClient.getQueryData([...accountKey(1, 'history', 7), 'before', 5]), undefined);
  assert.equal(queryClient.getQueryData(['account', '1', 'materials', 7, 'media']), undefined);
  assert.equal(queryClient.getQueryData(accountKey(1, 'history', 8)).items[0].id, 2);
  queryClient.clear();
});

test('session switch while parsing a JSON body rejects old account data', async () => {
  const { getUserChats } = await import('../src/api/api.js');
  session.startSession({ id: 1 }, 'body-old');
  let releaseBody, bodyStarted;
  const started = new Promise(resolve => { bodyStarted = resolve; });
  globalThis.fetch = async () => ({ status: 200, ok: true, headers: { get: () => 'application/json' },
    json: () => { bodyStarted(); return new Promise(resolve => { releaseBody = resolve; }); } });
  const pending = getUserChats(1);
  await started;
  session.startSession({ id: 2 }, 'body-new');
  releaseBody([{ id: 7, text: 'old account fixture' }]);
  await assert.rejects(pending, { name: 'AbortError' });
});

for (const operation of ['upload', 'download', 'avatar']) {
  test(`${operation} body from an ended session is rejected`, async () => {
    const { uploadAttachment, downloadProtectedFile, downloadProtectedAvatar } = await import('../src/api/api.js');
    session.startSession({ id: 1 }, `${operation}-old`);
    let releaseBody, bodyStarted;
    const started = new Promise(resolve => { bodyStarted = resolve; });
    const body = () => { bodyStarted(); return new Promise(resolve => { releaseBody = resolve; }); };
    globalThis.fetch = async () => ({ status: 200, ok: true, headers: { get: () => 'application/json' }, json: body, blob: body });
    const pending = operation === 'upload'
      ? uploadAttachment(7, 1, new File(['synthetic'], 'fixture.txt', { type: 'text/plain' }))
      : operation === 'avatar' ? downloadProtectedAvatar('/api/users/1/avatar?v=abc&preview=true')
      : downloadProtectedFile('/api/chats/files/fixture.enc');
    await started;
    session.startSession({ id: 2 }, `${operation}-new`);
    releaseBody(operation === 'upload' ? { id: 7 } : new Blob(['private fixture']));
    await assert.rejects(pending, { name: 'AbortError' });
  });
}

test('avatar URL boundary validates before fetching', async () => {
 const { downloadProtectedAvatar } = await import('../src/api/api.js');
 session.startSession({ id: 1 }, 'avatar-fixture');
 let calls = 0;
 globalThis.fetch = async () => { calls++; return new Response('fixture'); };
 for (const url of [null, '/api/chats/files/a', '/api/users/1/avatar?v=ABC', '/api/users/1/avatar?v=abc&x=true', 'https://example.com/api/users/1/avatar?v=abc']) await assert.rejects(downloadProtectedAvatar(url));
 assert.equal(calls, 0);
 for (const url of ['/api/users/1/avatar?v=abc', '/api/users/1/avatar?v=abc&preview=true']) assert.ok(await downloadProtectedAvatar(url) instanceof Blob);
 assert.equal(calls, 2);
});
