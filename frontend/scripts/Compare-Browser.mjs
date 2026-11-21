import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { writeFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const baselineDirectory = process.env.PENX_BENCH_BASELINE_DIR || 'backend/target/frontend-baseline/frontend/dist';
const outputName = process.env.PENX_BENCH_OUTPUT || `browser-comparison-${process.argv[2] || 30}.json`;
if (!/^[a-z0-9-]+\.json$/i.test(outputName)) throw new Error('Invalid benchmark output filename');
const count = Number(process.argv[2] || 30);
const listAndProfile = process.argv[3] === '--list-profile';
if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('Sample count must be 1..100');
const owner = { id: 1, username: 'Benchmark Owner', publicId: 'bench_owner' };
const peer = { id: 2, username: 'Benchmark Peer', publicId: 'bench_peer' };
const messages = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1, chatId: 7, sender: peer,
  text: `Benchmark ${i + 1} ${'x'.repeat(500)}`, type: 'TEXT', createdAt: '2026-01-01T12:00:00', attachments: [] }));
const dialog = { id: 7, chatId: 7, otherUser: peer, lastMessageId: 1000, lastMessageText: 'Latest fixture', unreadCount: 0 };
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };

async function serve(directory) {
  const base = resolve(directory);
  const server = createServer(async (request, response) => {
    try {
      const path = resolve(base, '.' + decodeURIComponent(new URL(request.url, 'http://fixture.invalid').pathname));
      if (path !== base && !path.startsWith(base + sep)) { response.writeHead(403).end(); return; }
      let file = path, body;
      try { body = await readFile(file); } catch { file = resolve(base, 'index.html'); body = await readFile(file); }
      response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(body);
    } catch { response.writeHead(500).end(); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

const sources = {
  baseline: await serve(resolve(root, baselineDirectory)),
  current: await serve(resolve(root, 'frontend/dist')),
};
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const samples = { baseline: [], current: [] };
const unknown = new Set();
try {
  const builds = {};
  for (const [mode, directory] of Object.entries({ baseline: baselineDirectory, current: 'frontend/dist' })) {
    const html = await readFile(resolve(root, directory, 'index.html'), 'utf8');
    const entry = html.match(/src="([^"]+\.js)"/)[1];
    const bytes = await readFile(resolve(root, directory, entry.replace(/^\//, '')));
    builds[mode] = { entry, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
  }
  for (let round = 0; round < count + 2; round++) {
    for (const mode of round % 2 ? ['current', 'baseline'] : ['baseline', 'current']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
      try {
        const page = await context.newPage();
        const errors = [], calls = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(user => {
          localStorage.setItem('user', JSON.stringify(user));
          localStorage.setItem('authToken', 'synthetic-benchmark-only');
        }, owner);
        await page.route('**/api/**', async route => {
          const url = new URL(route.request().url()), path = url.pathname;
          let data;
          if (path === '/api/chats/user/1') data = [dialog];
          else if (path === '/api/chats/7') data = dialog;
          else if (path === '/api/chats/7/messages') data = messages;
          else if (path === '/api/chats/7/messages/page') {
            const after = Number(url.searchParams.get('after') || 0), before = Number(url.searchParams.get('before') || 1001);
            const selected = after ? messages.filter(m => m.id > after).slice(0, 50) : messages.filter(m => m.id < before).slice(-50);
            data = { items: selected, hasMore: after ? selected.at(-1)?.id < 1000 : selected[0]?.id > 1,
              nextBefore: selected[0]?.id || null, clearedThroughMessageId: 0, recipientReadThrough: 0 };
          } else if (path === '/api/users/1/profile') data = owner;
          else if (path.endsWith('/public-profile')) data = peer;
          else if (path === '/api/presence/batch') data = { 2: true };
          else if (path.startsWith('/api/presence/')) data = { online: true };
          else if (path.includes('/read/')) data = { success: true };
          else { unknown.add(path); data = {}; }
          const body = JSON.stringify(data);
          calls.push({ path, bytes: Buffer.byteLength(body) });
          await route.fulfill({ contentType: 'application/json', body });
        });
        const painted = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(performance.now())))));
        if (listAndProfile) {
          const listReady = () => page.getByText(dialog.lastMessageText, { exact: true }).first().waitFor({ state: 'visible' });
          await page.goto(sources[mode].url + '/chats');
          await listReady();
          const coldListMs = await painted();
          await page.reload();
          await listReady();
          const warmListMs = await painted();
          await page.goto(sources[mode].url + '/users/2');
          await page.getByText(peer.publicId, { exact: true }).last().waitFor({ state: 'visible' });
          const profileMs = await painted();
          if (errors.length) throw new Error(`${mode}: ${errors.join('; ')}`);
          if (round >= 2) samples[mode].push({ coldListMs, warmListMs, profileMs });
          continue;
        }
        await page.goto(sources[mode].url + '/chats/7');
        await page.getByText(messages[999].text, { exact: true }).last().waitFor({ state: 'visible' });
        const firstChatMs = await painted();
        const initialJs = await page.evaluate(() => performance.getEntriesByType('resource')
          .filter(entry => /\.js(?:\?|$)/.test(entry.name))
          .map(entry => ({ url: new URL(entry.name).pathname, bytes: entry.encodedBodySize })));
        const initialCalls = calls.length, initialBytes = calls.reduce((total, call) => total + call.bytes, 0);
        const cdp = await context.newCDPSession(page);
        await cdp.send('HeapProfiler.collectGarbage');
        const heapBytes = (await cdp.send('Runtime.getHeapUsage')).usedSize;
        const composer = page.getByRole('textbox', { name: 'Сообщение', exact: true });
        await composer.fill('benchmark draft');
        const startSettings = await page.evaluate(() => performance.now());
        await page.evaluate(() => { history.pushState({}, '', '/settings'); dispatchEvent(new PopStateEvent('popstate')); });
        await page.getByRole('button', { name: /^Профиль/ }).waitFor({ state: 'visible' });
        const settingsMs = await painted() - startSettings;
        await page.evaluate(() => { history.pushState({}, '', '/chats/7'); dispatchEvent(new PopStateEvent('popstate')); });
        await page.getByText(messages[999].text, { exact: true }).last().waitFor({ state: 'visible' });
        const draftPreserved = await composer.inputValue() === 'benchmark draft';
        if (errors.length) throw new Error(`${mode}: ${errors.join('; ')}`);
        if (round >= 2) samples[mode].push({ firstChatMs, settingsMs, initialCalls, initialBytes, heapBytes,
          initialJsBytes: initialJs.reduce((total, entry) => total + entry.bytes, 0), initialJsRequests: initialJs.length,
          transitionCalls: calls.length - initialCalls, transitionBytes: calls.slice(initialCalls).reduce((total, call) => total + call.bytes, 0), draftPreserved });
      } finally { await context.close(); }
    }
    if (round >= 2) process.stdout.write(`Completed sample ${round - 1}/${count}\n`);
  }
  if (unknown.size) throw new Error(`Unhandled API fixtures: ${[...unknown].join(', ')}`);
  const summary = {};
  for (const mode of Object.keys(samples)) {
    summary[mode] = {};
    const metrics = listAndProfile ? ['coldListMs', 'warmListMs', 'profileMs']
      : ['firstChatMs', 'settingsMs', 'initialCalls', 'initialBytes', 'heapBytes', 'initialJsBytes', 'initialJsRequests', 'transitionCalls', 'transitionBytes'];
    for (const metric of metrics) {
      const values = samples[mode].map(sample => sample[metric]).sort((a, b) => a - b);
      summary[mode][metric] = { p50: values[Math.ceil(count * 0.5) - 1], p95: values[Math.ceil(count * 0.95) - 1] };
    }
    if (!listAndProfile) summary[mode].draftPreserved = samples[mode].filter(sample => sample.draftPreserved).length;
  }
  const report = { scope: 'Desktop Chrome production builds; synthetic intercepted API; 1000 text messages; fresh contexts; 2 warmups; alternating order; first chat after double rAF; identical programmatic client-side route transitions; forced-GC JS heap (not process RAM); no real backend/network/Push', baselineRef: process.env.PENX_BENCH_BASELINE_DIR ? 'supplied local comparison build' : 'codex/optimization-baseline', browser: browser.version(), builds, count, summary, samples };
  const output = resolve(root, 'backend/target', outputName);
  if (listAndProfile) report.scope = 'Desktop Chrome production builds with intercepted API and preseeded session. Cold /chats, same-context reload, and /users/2 navigation; DOM readiness plus double rAF; no live HTTP API or service worker.';
  await writeFile(output, JSON.stringify(report, null, 2));
  process.stdout.write(JSON.stringify({ output, summary }, null, 2) + '\n');
} finally {
  await browser.close();
  await Promise.all(Object.values(sources).map(({ server }) => new Promise(done => server.close(done))));
}
