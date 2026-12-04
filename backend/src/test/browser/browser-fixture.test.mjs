import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startBrowserFixture } from './browser-fixture.mjs';

test('fixture rejects external upstreams before creating a server', async () => {
  const previous = process.env.PENX_UI_URL;
  try {
    process.env.PENX_UI_URL = 'https://example.invalid';
    await assert.rejects(startBrowserFixture(), /loopback HTTP/);
  } finally {
    if (previous === undefined) delete process.env.PENX_UI_URL;
    else process.env.PENX_UI_URL = previous;
  }
});

test('one committed response is lost downstream and subsequent responses pass through', async () => {
  const previous = process.env.PENX_UI_URL;
  let calls = 0;
  const upstream = createServer(async (incoming, response) => {
    assert.equal(incoming.method, 'POST');
    assert.equal(incoming.url, '/api/chats/messages');
    let body = '';
    for await (const part of incoming) body += part;
    assert.equal(JSON.parse(body).text, 'Synthetic payload');
    calls++;
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id: 7 }));
  });
  await new Promise(done => upstream.listen(0, '127.0.0.1', done));
  let fixture;
  try {
    process.env.PENX_UI_URL = `http://127.0.0.1:${upstream.address().port}`;
    fixture = await startBrowserFixture({ dropMessageReplies: 1 });
    const send = () => fetch(`${fixture.origin}/api/chats/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Synthetic payload' }),
    });
    await assert.rejects(async () => (await send()).json());
    assert.equal(calls, 1);
    assert.equal(fixture.droppedReplies, 1);
    assert.deepEqual(await (await send()).json(), { id: 7 });
    assert.equal(calls, 2);
    assert.equal(fixture.droppedReplies, 1);
  } finally {
    if (fixture) await fixture.close();
    await new Promise(done => { upstream.close(done); upstream.closeIdleConnections?.(); });
    if (previous === undefined) delete process.env.PENX_UI_URL;
    else process.env.PENX_UI_URL = previous;
  }
});
