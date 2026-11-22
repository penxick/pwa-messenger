import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { startBrowserFixture } from './browser-fixture.mjs';

const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const fixture = await startBrowserFixture({ dropMessageReplies: 1 });
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const pages = [], errors = [], attempts = [];
  const fileRequests = { preview: 0, original: 0 };
  const messagePath = '/api/chats/messages';
  const faultCodes = ['net::ERR_INCOMPLETE_CHUNKED_ENCODING', 'net::ERR_CONTENT_LENGTH_MISMATCH'];
  let lostReplies = 0;
  for (const key of ['PENX_UI_A_JSON', 'PENX_UI_B_JSON']) {
    const account = JSON.parse(process.env[key]);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('pageerror', () => errors.push('Uncaught browser exception'));
    page.on('console', message => {
      const location = message.location().url;
      const expected = fixture.droppedReplies === 1 && location && new URL(location).pathname === messagePath
        && faultCodes.some(code => message.text().includes(code));
      if (message.type() === 'error' && !expected) errors.push('Browser console error');
    });
    page.on('requestfailed', request => {
      const expected = request.method() === 'POST' && new URL(request.url()).pathname === messagePath
        && faultCodes.includes(request.failure()?.errorText) && fixture.droppedReplies === 1;
      if (expected) lostReplies++;
      else errors.push('Unexpected network failure');
    });
    page.on('request', request => {
      if (key === 'PENX_UI_A_JSON' && request.method() === 'POST' && new URL(request.url()).pathname === messagePath) attempts.push(request.postDataJSON().clientRequestId);
      const url = new URL(request.url());
      if (request.method() === 'GET' && url.pathname.startsWith('/api/chats/files/')) fileRequests[url.searchParams.get('preview') === 'true' ? 'preview' : 'original']++;
    });
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith('/api/') && response.status() >= 400) { errors.push('Unexpected API status ' + response.status()); console.log('API_ERROR', path, response.status()); }
    });
    await page.addInitScript(({ user, token }) => {
      localStorage.setItem('user', JSON.stringify(user)); localStorage.setItem('authToken', token);
    }, account);
    await page.goto(`${fixture.origin}/chats/${process.env.PENX_UI_CHAT_ID}`);
    await expect(page.getByText('Real API seed', { exact: true }).last()).toBeVisible();
    pages.push(page);
  }
  const [a, b] = pages;
  await a.bringToFront();
  const composer = a.getByRole('textbox', { name: 'Сообщение', exact: true });
  await composer.fill('Real API delivery');
  await composer.press('Enter');
  await expect.poll(() => fixture.droppedReplies).toBe(1);
  await expect.poll(() => lostReplies).toBe(1);
  await expect(composer).toHaveValue('Real API delivery');
  await b.bringToFront();
  await expect(b.getByText('Real API delivery', { exact: true }).last()).toBeVisible({ timeout: 15000 });
  await a.bringToFront();
  await composer.press('Enter');
  await expect(composer).toHaveValue('');
  assert.equal(fixture.droppedReplies, 1);
  assert.equal(attempts.length, 2);
  assert.ok(attempts[0]);
  assert.equal(attempts[0], attempts[1]);
  await b.bringToFront();
  await b.getByRole('textbox', { name: 'Сообщение', exact: true }).fill('Real API reply');
  await b.getByRole('textbox', { name: 'Сообщение', exact: true }).press('Enter');
  await a.bringToFront();
  await expect(a.getByText('Real API reply', { exact: true }).last()).toBeVisible({ timeout: 15000 });
  await a.getByTitle('\u041f\u0440\u043e\u0447\u0438\u0442\u0430\u043d\u043e', { exact: true }).last().waitFor({ state: 'visible', timeout: 15000 });
  const encoded = await a.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 800;
    const context = canvas.getContext('2d'), image = context.createImageData(1600, 128);
    // Keep the real multipart request below the servlet's default 1MiB limit;
    // retain a 1600x800 source with enough detail to exercise preview reduction.
    context.fillStyle = '#194b75'; context.fillRect(0, 0, 1600, 800);
    let value = 42;
    for (let i = 0; i < image.data.length; i += 4) {
      for (let c = 0; c < 3; c++) { value = (Math.imul(value, 1664525) + 1013904223) | 0; image.data[i + c] = value >>> 24; }
      image.data[i + 3] = 255;
    }
    context.putImageData(image, 0, 0); return canvas.toDataURL('image/png').split(',')[1];
  });
  const png = Buffer.from(encoded, 'base64');
  assert.ok(png.length >= 128 * 1024 && png.length < 1024 * 1024);
  await a.locator('input[type=file]').first().setInputFiles({ name: 'browser-fixture.png', mimeType: 'image/png', buffer: png });
  await expect(a.getByAltText('browser-fixture.png')).toBeVisible({ timeout: 15000 });
  await b.bringToFront();
  await expect(b.getByAltText('browser-fixture.png')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => b.getByAltText('browser-fixture.png').evaluate(element => element.naturalWidth)).toBe(320);
  assert.equal(fileRequests.original, 0);
  assert.equal(fileRequests.preview, 2);
  await a.bringToFront();
  await a.getByRole('button', { name: '\u0417\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044c \u043e\u0440\u0438\u0433\u0438\u043d\u0430\u043b browser-fixture.png', exact: true }).click();
  await expect.poll(() => a.getByAltText('browser-fixture.png').evaluate(element => element.naturalWidth)).toBe(1600);
  assert.equal(fileRequests.original, 1);
  await b.bringToFront();
  const catalogResponse = b.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === `/api/chats/${process.env.PENX_UI_CHAT_ID}/messages/page` && url.searchParams.get('category') === 'media';
  });
  await b.locator('button.penx-chat-contact-profile').click();
  await expect(b.getByRole('complementary')).toBeVisible();
  const catalog = await catalogResponse;
  assert.equal(catalog.status(), 200);
  const catalogData = await catalog.json();
  const catalogAttachment = catalogData.items.flatMap(message => message.attachments || []).find(attachment => attachment.fileName === 'browser-fixture.png');
  assert.ok(catalogAttachment);
  assert.equal(catalogAttachment.previewUrl, `${catalogAttachment.url}?preview=true`);
  const panel = b.getByRole('complementary');
  await expect.poll(() => panel.getByAltText('browser-fixture.png').evaluate(element => element.naturalWidth)).toBe(320);
  assert.equal(fileRequests.preview, 2); // The real catalog reuses the chat's protected Blob lease.
  assert.equal(fileRequests.original, 1);
  await panel.getByRole('button', { name: /browser-fixture\.png$/, exact: false }).click();
  await expect.poll(() => panel.getByAltText('browser-fixture.png').evaluate(element => element.naturalWidth)).toBe(1600);
  assert.equal(fileRequests.original, 2);
  assert.deepEqual(errors, []);
  console.log('REAL_BROWSER_OK: two JWT contexts, lost reply retry, read, encrypted PNG preview320 and explicit original1600, real media catalog and shared Blob');
} finally {
  if (browser) await browser.close();
  await fixture.close();
}
