import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { startBrowserFixture } from './browser-fixture.mjs';
const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const account = JSON.parse(process.env.PENX_UI_A_JSON);
const ids = JSON.parse(process.env.PENX_LIST_IDS);
const fixture = await startBrowserFixture();
const samples = { cold: [], warm: [] }, errors = [];
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (let round = 0; round < 32; round++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    try {
      await context.addInitScript(value => {
        localStorage.setItem('user', JSON.stringify(value.user));localStorage.setItem('authToken',value.token);
        window.__listProbe = { documentId: crypto.randomUUID(), readyMs: null };
        let queued = false;
        const observer = new MutationObserver(check);
        function check() {
          if (queued) return;
          const rows = [...document.querySelectorAll('[role="link"]')].filter(element => /timingpeer\d{2}/.test(element.textContent) && element.getClientRects().length);
          const order = rows.map(element => element.textContent.match(/timingpeer(\d{2})/)[1]);
          if (JSON.stringify(order) !== JSON.stringify(Array.from({length:12},(_,i)=>String(11-i).padStart(2,'0')))) return;
          queued = true;observer.disconnect();
          requestAnimationFrame(() => requestAnimationFrame(() => { window.__listProbe.readyMs = performance.now(); }));
        }
        observer.observe(document,{childList:true,subtree:true,characterData:true});check();
      },account);
      const page = await context.newPage();
      page.on('pageerror', () => errors.push('Unexpected page exception'));
      page.on('console', message => { if(message.type() === 'error') errors.push('Unexpected console error'); });
      page.on('response', response => { const path = new URL(response.url()).pathname;if(path.startsWith('/api/') && response.status() >= 400) errors.push(`${path} ${response.status()}`); });
      let coldDocument;
      for (const mode of ['cold','warm']) {
        const pending = page.waitForResponse(response => new URL(response.url()).pathname === `/api/chats/user/${account.user.id}` && response.request().method() === 'GET');
        if(mode === 'cold') await page.goto(`${fixture.origin}/chats`);
        else {
          const cached = await page.evaluate(id => JSON.parse(localStorage.getItem(`penx_visible_cache_v2_${id}_chats`) || 'null')?.data?.map(row=>row.chatId),account.user.id);
          assert.deepEqual(cached,ids,'Warm fixture must have the real account-scoped persisted list');
          await page.reload();
        }
        const response = await pending;assert.equal(response.status(),200);
        const payload = await response.json();assert.deepEqual(payload.map(row=>row.chatId),ids);
        await response.finished();
        await page.waitForFunction(() => Number.isFinite(window.__listProbe?.readyMs));
        const sample = await page.evaluate(id => {
          const entries = performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname === `/api/chats/user/${id}`);
          const first = entries[0];
          return { documentId:window.__listProbe.documentId, readyMs:window.__listProbe.readyMs,
            listCalls:entries.length, listRequestStartMs:first?.startTime,listBodyMs:first?.responseEnd,
            listHttpMs:first ? first.responseEnd-first.startTime : null };
        },account.user.id);
        assert.equal(sample.listCalls,1,'One list request per initial document observation');
        for(const key of ['readyMs','listRequestStartMs','listBodyMs','listHttpMs']) assert.ok(Number.isFinite(sample[key]) && sample[key]>=0,`Finite ${key}`);
        if(mode === 'cold') coldDocument=sample.documentId;else assert.notEqual(sample.documentId,coldDocument,'Warm mode must reload the document');
        delete sample.documentId;
        sample.readyBeforeBody = sample.readyMs < sample.listBodyMs;
        if(round>=2) samples[mode].push(sample);
      }
    } finally { await context.close(); }
  }
  assert.deepEqual(errors,[]);
  const summary = {};
  for(const [mode,rows] of Object.entries(samples)) {
    summary[mode]={};
    for(const key of ['readyMs','listRequestStartMs','listBodyMs','listHttpMs','listCalls']) {
      const values=rows.map(row=>row[key]).sort((a,b)=>a-b);
      summary[mode][key]={p50:values[14],p95:values[28]};
    }
    summary[mode].readyBeforeBody=rows.filter(row=>row.readyBeforeBody).length;
  }
  const html=await readFile('../frontend/dist/index.html','utf8');
  const entry=html.match(/src="([^"]+\.js)"/)[1];
  const hash=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
  const report={scope:'Current-only real loopback HTTP/H2,12text chats,no avatars; desktop1440x900;2warmup+30fresh-context cold/reload pairs; ready after expected DOM rows+double rAF,not physical paint; warm has verified account-scoped disk cache; no API mocks/polling/Push/device or historical baseline',
    measuredAtUtc:new Date().toISOString(),javaVersion:process.env.PENX_MEASURE_JAVA,nodeVersion:process.version,
    database:process.env.PENX_MEASURE_DATABASE,databaseVersion:process.env.PENX_MEASURE_DATABASE_VERSION,browser:browser.version(),count:30,
    entry,entrySha256:await hash('../frontend/dist'+entry),scriptSha256:await hash('src/test/browser/list-measurement.mjs'),
    fixtureSha256:await hash('src/test/browser/browser-fixture.mjs'),javaFixtureSha256:await hash('src/test/java/com/penx/messenger/RealBrowserHttpTest.java'),summary,samples};
  await writeFile('target/browser-list-measurement.json',JSON.stringify(report,null,2));
  console.log('BROWSER_LIST_MEASUREMENT_OK 30pairs real_HTTP cold disk_warm separate_body_timing');
} finally {
  if(browser) await browser.close();
  await fixture.close();
}
