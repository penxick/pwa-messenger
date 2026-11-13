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
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64');
  await a.locator('input[type=file]').first().setInputFiles({ name: 'browser-fixture.png', mimeType: 'image/png', buffer: png });
  await expect(a.getByAltText('browser-fixture.png')).toBeVisible({ timeout: 15000 });
  await b.bringToFront();
  await expect(b.getByAltText('browser-fixture.png')).toBeVisible({ timeout: 15000 });
  assert.equal(await b.getByAltText('browser-fixture.png').evaluate(element => element.naturalWidth), 1);
  assert.deepEqual(errors, []);
  console.log('REAL_BROWSER_OK: two JWT contexts, lost reply retried with same ID, bidirectional messages, encrypted attachment');
} finally {
  if (browser) await browser.close();
  await fixture.close();
}
