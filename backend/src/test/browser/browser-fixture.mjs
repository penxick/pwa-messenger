import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

export async function startBrowserFixture({ dropMessageReplies = 0 } = {}) {
  const upstream = new URL(process.env.PENX_UI_URL);
  if (upstream.protocol !== 'http:' || upstream.hostname !== '127.0.0.1') throw new Error('Fixture upstream must be loopback HTTP');
  if (!Number.isInteger(dropMessageReplies) || dropMessageReplies < 0 || dropMessageReplies > 1) throw new Error('Invalid response-drop count');
  const dist = resolve('../frontend/dist');
  const messagePath = '/api/chats/messages';
  let droppedReplies = 0;
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html' };
  const server = createServer(async (incoming, outgoing) => {
    if (incoming.url.startsWith('/api/')) {
      const proxy = request(new URL(incoming.url, upstream), { method: incoming.method, headers: { ...incoming.headers } }, response => {
        if (droppedReplies < dropMessageReplies && incoming.method === 'POST'
          && new URL(incoming.url, upstream).pathname === messagePath && response.statusCode >= 200 && response.statusCode < 300) {
          droppedReplies++;
          outgoing.writeHead(response.statusCode, response.headers);
          outgoing.flushHeaders();
          response.on('end', () => outgoing.destroy());
          response.resume();
          return;
        }
        outgoing.writeHead(response.statusCode, response.headers);
        response.pipe(outgoing);
      });
      proxy.on('error', () => { if (!outgoing.destroyed) outgoing.writeHead(502).end(); });
      incoming.pipe(proxy);
      return;
    }
    try {
      let file = resolve(dist, '.' + new URL(incoming.url, 'http://fixture.invalid').pathname);
      if (file !== dist && !file.startsWith(dist + sep)) { outgoing.writeHead(403).end(); return; }
      let body;
      try { body = await readFile(file); } catch { file = resolve(dist, 'index.html'); body = await readFile(file); }
      outgoing.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(body);
    } catch { outgoing.writeHead(500).end(); }
  });
  await new Promise((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done); });
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    get droppedReplies() { return droppedReplies; },
    close: () => new Promise(done => { server.close(done); server.closeIdleConnections?.(); }),
  };
}
