import { chromium, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const count = Number(process.argv[2] ?? 10);
if (!Number.isFinite(count) || !Number.isInteger(count) || count < 1 || count > 30) throw new Error('Count must be 1..30');
const directories = { baseline: resolve(root, process.env.PENX_AVATAR_BASELINE_DIR || 'backend/target/avatar-memory-baseline/frontend/dist'), current: resolve(root, 'frontend/dist') };
const owner = { id: 1, username: 'Synthetic owner', publicId: 'synthetic_owner' };
const chats = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, chatId: i + 1, otherUser: { id: i + 2, username: `Synthetic peer ${String(i).padStart(3, '0')}`, publicId: `synthetic_${i}`, avatarUrl: `/api/users/${i + 2}/avatar?v=${'a'.repeat(64)}&preview=true` }, unreadCount: 0, lastMessageText: 'Synthetic fixture' }));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64');
async function serve(base) {
  await readFile(resolve(base, 'index.html'));
  const server = createServer(async (request, response) => {
    try {
      const path = resolve(base, '.' + decodeURIComponent(new URL(request.url, 'http://fixture.invalid').pathname));
      if (path !== base && !path.startsWith(base + sep)) return void response.writeHead(403).end();
      let file = path, body;
      try { body = await readFile(file); } catch { file = resolve(base, 'index.html'); body = await readFile(file); }
      response.writeHead(200, { 'Content-Type': ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' })[extname(file)] || 'application/octet-stream' }).end(body);
    } catch { response.writeHead(500).end(); }
  });
  await new Promise((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done); });
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}
const sources = {}, samples = { baseline: [], current: [] }, builds = {};
let browser;
try {
  for (const [mode, directory] of Object.entries(directories)) {
    sources[mode] = await serve(directory);
    const html = await readFile(resolve(directory, 'index.html'), 'utf8');
    const entry = html.match(/src="(\/assets\/[^"/]+\.js)"/)?.[1];
    if (!entry) throw new Error('Expected production entry');
    builds[mode] = { entry, sha256: createHash('sha256').update(await readFile(resolve(directory, '.' + entry))).digest('hex') };
  }
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (let round = 0; round < count; round++) {
    for (const mode of round % 2 ? ['current', 'baseline'] : ['baseline', 'current']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
      try {
        const page = await context.newPage(), seen = new Set(), unknown = new Set();
        let total = 0, pageErrors = 0;
        page.on('pageerror', () => pageErrors++);
        await page.addInitScript(user => {
          localStorage.setItem('user', JSON.stringify(user)); localStorage.setItem('authToken', 'synthetic-avatar-benchmark');
          window.avatarMetrics = { created: 0, revoked: 0 };
          const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
          URL.createObjectURL = value => { window.avatarMetrics.created++; return create(value); };
          URL.revokeObjectURL = value => { window.avatarMetrics.revoked++; return revoke(value); };
        }, owner);
        await page.route('**/*', async route => {
          const url = new URL(route.request().url()), path = url.pathname;
          if (!path.startsWith('/api/')) return route.continue();
          const avatar = path.match(/^\/api\/users\/(\d+)\/avatar$/);
          if (avatar) {
            if (route.request().headers().authorization !== 'Bearer synthetic-avatar-benchmark') throw new Error('Synthetic avatar missing authorization');
            total++; seen.add(Number(avatar[1]));
            return route.fulfill({ contentType: 'image/png', body: Buffer.concat([png, Buffer.alloc(96 * 1024, Number(avatar[1]))]) });
          }
          let data;
          if (path === '/api/chats/user/1') data = chats;
          else if (path === '/api/users/1/profile') data = owner;
          else if (path === '/api/presence/batch') data = Object.fromEntries(chats.map(chat => [chat.otherUser.id, false]));
          else if (path.startsWith('/api/presence/')) data = { online: false };
          else { unknown.add(path); data = {}; }
          return route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
        });
        await page.goto(sources[mode].url + '/chats');
        for (let index = 0; index < 100; index += 5) {
          for (let offset = 0; offset < 5; offset++) {
            const row = page.getByRole('link').filter({ hasText: chats[index + offset].otherUser.username });
            await row.scrollIntoViewIfNeeded();
            await expect(row.locator('img[alt="avatar"]')).toHaveJSProperty('naturalWidth', 1, { timeout: 15000 });
          }
        }
        if (seen.size !== 100 || unknown.size || pageErrors) throw new Error(`${mode}: fixture validation failed (avatars=${seen.size}, unknown routes=${unknown.size}, page errors=${pageErrors})`);
        const cdp = await context.newCDPSession(page);
        await cdp.send('HeapProfiler.collectGarbage');
        const heap = await cdp.send('Runtime.getHeapUsage');
        const images = await page.evaluate(() => { const imgs = [...document.images]; return { all: imgs.length, data: imgs.filter(i => i.src.startsWith('data:')).length, blob: imgs.filter(i => i.src.startsWith('blob:')).length, ...window.avatarMetrics }; });
        if (mode === 'baseline' && (images.data !== 100 || images.created !== 0)) throw new Error('Baseline did not exercise DataURL caching');
        if (mode === 'current' && (images.data !== 0 || images.created < 100 || images.blob >= 30)) throw new Error('Current did not exercise viewport Blob caching');
        samples[mode].push({ round, avatarUnique: seen.size, avatarTotal: total, ...heap, images });
      } finally { await context.close(); }
    }
  }
  const summary = {};
  for (const mode of Object.keys(samples)) {
    summary[mode] = {};
    for (const metric of ['usedSize', 'backingStorageSize', 'embedderHeapUsedSize', 'avatarUnique', 'avatarTotal']) {
      const values = samples[mode].map(s => s[metric]).filter(Number.isFinite).sort((a, b) => a - b);
      summary[mode][metric] = values.length ? { p50: values[Math.ceil(values.length * .5) - 1], p95: values[Math.ceil(values.length * .95) - 1] } : null;
    }
  }
  const output = resolve(root, 'docs/optimization/AVATAR_MEMORY_COMPARISON.json');
  await writeFile(output, JSON.stringify({ scope: 'Paired alternating production Chrome trials, fresh contexts, synthetic intercepted API, 100 protected avatars, valid 1x1 PNG plus unique 96KiB trailing padding; all avatars walked and decoded; forced GC after walk. JS heap/backing storage only, NOT total process RAM or decoded pixel memory. Blob binary data is not represented fully by these JS metrics. No real backend, database or Push. No warmup exclusion.', baselineRef: 'codex/optimization-reliability-block', builds, directories, browser: browser.version(), count, summary, samples }, null, 2));
  console.log(JSON.stringify({ output, summary }, null, 2));
} finally {
  if (browser) await browser.close();
  await Promise.all(Object.values(sources).map(({ server }) => new Promise(done => server.close(done))));
}
