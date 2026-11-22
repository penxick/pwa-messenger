import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { startBrowserFixture } from './browser-fixture.mjs';
const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const chat = process.env.PENX_UI_CHAT_ID, media = JSON.parse(process.env.PENX_MATERIALS_JSON);
const fixture = await startBrowserFixture();
const errors = [], downloads = [];
const negative = new Set();
let browser, revokedBlob = null;
const categoryResponse = (page, category, older = false) => page.waitForResponse(response => {
  const url = new URL(response.url());
  return url.pathname === `/api/chats/${chat}/messages/page` && url.searchParams.get('category') === category && url.searchParams.has('before') === older;
});
async function data(response) { assert.equal(response.status(), 200); return response.json(); }
async function session(key) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(account => { localStorage.setItem('user', JSON.stringify(account.user)); localStorage.setItem('authToken', account.token); }, JSON.parse(process.env[key]));
  const page = await context.newPage();
  page.on('pageerror', () => errors.push('Unexpected page exception'));
  page.on('console', message => { if (message.type() === 'error' && message.location().url !== revokedBlob && !(negative.has(new URL(message.location().url || fixture.origin).pathname) && /401|403/.test(message.text()))) errors.push('Unexpected console error'); });
  page.on('response', response => { const path = new URL(response.url()).pathname; if (path.startsWith('/api/') && response.status() >= 400 && !(negative.has(path) && [401,403].includes(response.status()))) errors.push(`${path} ${response.status()}`); });
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/chats/files/')) downloads.push(new URL(request.url()).pathname); });
  const initial = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === `/api/chats/${chat}/messages/page` && !url.searchParams.has('category') && !url.searchParams.has('after') && !url.searchParams.has('before');
  });
  await page.goto(`${fixture.origin}/chats/${chat}`);
  const history = await data(await initial);
  assert.equal(history.items.length, 50);
  assert.equal(history.items.some(item => item.attachments.length > 0), false);
  await expect(page.getByText('https://example.invalid/material/50', { exact: true }).last()).toBeVisible();
  return page;
}
async function tab(page, panel, label, category) {
  const pending = categoryResponse(page, category);
  await panel.getByRole('button', { name: label, exact: true }).click();
  return data(await pending);
}
async function protectedStatus(page, path, auth = true) {
  return page.evaluate(async ({ path, auth }) => {
    const response = await fetch(path, { headers: auth ? { Authorization: `Bearer ${localStorage.getItem('authToken')}` } : {} });
    await response.arrayBuffer(); return response.status;
  }, { path, auth });
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const a = await session('PENX_UI_A_JSON');
  await a.bringToFront();
  const mediaResponse = categoryResponse(a, 'media');
  await a.locator('button.penx-chat-contact-profile').click();
  await expect(a.getByRole('complementary')).toBeVisible();
  const firstMedia = await data(await mediaResponse);
  assert.equal(firstMedia.items.length, 1); assert.equal(firstMedia.items[0].attachments[0].url, media.imageUrl);
  const panel = a.getByRole('complementary');
  await expect(panel.getByAltText('catalog-image.png')).toBeVisible();
  await expect.poll(() => panel.getByAltText('catalog-image.png').evaluate(element => element.naturalWidth)).toBe(1);
  const files = await tab(a, panel, 'Файлы', 'files');
  assert.equal(files.items.length, 50); assert.equal(files.hasMore, true);
  assert.equal(downloads.filter(path => path === media.fileUrl).length, 0);
  const olderFiles = categoryResponse(a, 'files', true);
  await panel.getByRole('button', { name: 'Загрузить ещё', exact: true }).click();
  const nextFiles = await data(await olderFiles);
  assert.equal(nextFiles.items.length, 1); assert.equal(nextFiles.hasMore, false);
  assert.equal(new Set([...files.items, ...nextFiles.items].map(item => item.id)).size, 51);
  assert.equal(nextFiles.items[0].attachments[0].fileName, 'catalog-file-00.txt');
  await panel.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await panel.getByRole('button', { name: 'Загрузить catalog-file-00.txt', exact: true }).click();
  const file = panel.getByRole('link', { name: 'catalog-file-00.txt', exact: true });
  await expect(file).toHaveAttribute('href', /^blob:/);
  await expect(file).toHaveAttribute('download', 'catalog-file-00.txt');
  const blob = await file.getAttribute('href');
  assert.equal(await a.evaluate(url => fetch(url).then(response => response.text()), blob), 'file fixture 0');
  assert.equal(downloads.filter(path => path === media.fileUrl).length, 1);
  const links = await tab(a, panel, 'Ссылки', 'links');
  assert.equal(links.items.length, 50); assert.equal(links.hasMore, true);
  const olderLinks = categoryResponse(a, 'links', true);
  await panel.getByRole('button', { name: 'Загрузить ещё', exact: true }).click();
  const nextLinks = await data(await olderLinks);
  assert.equal(nextLinks.items.length, 1); assert.equal(nextLinks.hasMore, false);
  assert.equal(new Set([...links.items, ...nextLinks.items].map(item => item.id)).size, 51);
  await expect(panel.locator('a[href^="https://example.invalid/material/"]')).toHaveCount(51);
  const audio = await tab(a, panel, 'Голос', 'audio'); assert.equal(audio.items.length, 1);
  await expect(panel.locator('audio')).toBeVisible();
  await panel.locator('audio').evaluate(element => element.load());
  await expect.poll(() => panel.locator('audio').evaluate(element => element.readyState)).toBeGreaterThanOrEqual(1);
  assert.equal(await panel.locator('audio').evaluate(element => element.duration), 1);
  const b = await session('PENX_UI_B_JSON'); await a.bringToFront();
  assert.equal(await a.evaluate(url => fetch(url).then(response => response.text()), blob), 'file fixture 0');
  await a.getByRole('link', { name: /materialsb/ }).click({ button: 'right' });
  await a.getByRole('dialog', { name: 'Действия с чатом', exact: true }).getByRole('button', { name: /Удалить/ }).click();
  await a.getByRole('dialog', { name: 'Удалить чат', exact: true }).getByRole('button', { name: 'Удалить только у себя', exact: true }).click();
  for (const [label, category] of [['Медиа','media'], ['Файлы','files'], ['Ссылки','links'], ['Голос','audio']]) {
    await panel.getByRole('button', { name: label, exact: true }).click();
    await expect(panel.getByText('Пока ничего нет', { exact: true })).toBeVisible({ timeout: 15000 });
    assert.equal(await a.evaluate(async ({ chat, category }) => {
      const response = await fetch(`/api/chats/${chat}/messages/page?category=${category}`, { headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` } });
      if (!response.ok) throw new Error('Cleared catalog status'); return (await response.json()).items.length;
    }, { chat, category }), 0);
  }
  negative.add(media.fileUrl);
  assert.equal(await protectedStatus(a, media.fileUrl), 403);
  assert.equal(await protectedStatus(a, media.fileUrl, false), 401);
  revokedBlob = blob;
  await expect.poll(() => a.evaluate(url => fetch(url).then(() => false, () => true), blob)).toBe(true);
  await b.bringToFront(); const peerMedia = categoryResponse(b, 'media');
  await b.locator('button.penx-chat-contact-profile').click();
  await expect(b.getByRole('complementary')).toBeVisible();
  assert.equal((await data(await peerMedia)).items.length, 1);
  await expect(b.getByRole('complementary').getByAltText('catalog-image.png')).toBeVisible();
  await expect.poll(() => b.getByRole('complementary').getByAltText('catalog-image.png').evaluate(element => element.naturalWidth)).toBe(1);
  assert.equal(await protectedStatus(b, media.fileUrl), 200);
  for (const [category, count] of [['media', 1], ['files', 51], ['links', 51], ['audio', 1]]) {
    const retained = await b.evaluate(async ({ chat, category }) => {
      const response = await fetch(`/api/chats/${chat}/messages/page?category=${category}&limit=100`, { headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` } });
      if (!response.ok) throw new Error('Peer catalog status'); return (await response.json()).items.length;
    }, { chat, category });
    assert.equal(retained, count);
  }
  assert.deepEqual(errors, []);
  console.log('REAL_MATERIALS_OK four_categories files51 links51 pagination protected_bytes wave_metadata clear_A peer_B');
} finally {
  if (browser) await browser.close();
  await fixture.close();
}
