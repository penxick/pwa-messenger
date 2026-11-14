import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { startBrowserFixture } from './browser-fixture.mjs';
const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const input = JSON.parse(process.env.PENX_LOGIN_JSON);
const fixture = await startBrowserFixture();
let browser, badResponses = 0;
const errors = [];
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', () => errors.push('Unexpected page exception'));
  page.on('console', message => {
    if (message.type() === 'error' && !(new URL(message.location().url || fixture.origin).pathname === '/api/users/login' && /400/.test(message.text()))) errors.push('Unexpected console error');
  });
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path === '/api/users/login' && response.status() === 400) badResponses++;
    else if (path.startsWith('/api/') && response.status() >= 400) errors.push(`${path} ${response.status()}`);
  });
  async function login(name, password, status) {
    await page.getByPlaceholder('Public ID').fill(name);
    await page.getByPlaceholder('Пароль', { exact: true }).fill(password);
    const response = page.waitForResponse(value => new URL(value.url()).pathname === '/api/users/login' && value.request().method() === 'POST');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    assert.equal((await response).status(), status);
  }
  async function signedIn(id, own, foreign, chat) {
    assert.equal(await page.evaluate(() => window.__loginDocument), 'same-document');
    await expect(page).toHaveURL(/\/chats$/);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('user'))?.id)).toBe(id);
    await expect(page.getByRole('link', { name: /loginpeer/ })).toContainText(own);
    await expect(page.getByText(foreign, { exact: false })).toHaveCount(0);
    await page.getByRole('link', { name: /loginpeer/ }).click();
    await expect(page.getByText(own, { exact: true }).last()).toBeVisible();
    await expect(page.getByText(foreign, { exact: true })).toHaveCount(0);
    await expect(page.getByPlaceholder('Сообщение')).toHaveValue('');
    await page.getByPlaceholder('Сообщение').fill(`${own} draft`);
    const allowed = await page.evaluate(async chat => {
      const response = await fetch(`/api/chats/${chat}/messages/page`, { headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` } });
      if (!response.ok) throw new Error('Own history denied'); return (await response.json()).items.map(item => item.text);
    }, chat);
    assert.deepEqual(allowed, [own]);
  }
  async function logout() {
    const composer = await page.getByPlaceholder('Сообщение').elementHandle();
    const draft = await composer.inputValue();
    await page.getByRole('button', { name: 'Настройки', exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    assert.equal(await composer.evaluate(element => element.isConnected), true);
    assert.equal(await composer.inputValue(), draft);
    await page.getByRole('button', { name: 'Выйти', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    assert.equal(await page.evaluate(() => localStorage.getItem('authToken')), null);
    assert.equal(await page.evaluate(() => localStorage.getItem('user')), null);
    assert.equal(await composer.evaluate(element => element.isConnected), false);
    await composer.dispose();
    assert.equal(await page.evaluate(() => window.__loginDocument), 'same-document');
    for (const text of ['Private login A history', 'Private login B history']) await expect(page.getByText(text, { exact: false })).toHaveCount(0);
  }
  await page.goto(`${fixture.origin}/login`);
  await page.evaluate(() => { window.__loginDocument = 'same-document'; });
  await login('logina', 'IncorrectSynthetic123', 400);
  await expect(page.getByRole('alert')).toBeVisible();
  assert.equal(await page.evaluate(() => localStorage.getItem('authToken')), null);
  await login('logina', input.password, 200);
  await signedIn(input.a, 'Private login A history', 'Private login B history', input.first);
  await logout();
  await login('loginb', input.password, 200);
  await signedIn(input.b, 'Private login B history', 'Private login A history', input.second);
  await logout();
  await login('logina', input.password, 200);
  await signedIn(input.a, 'Private login A history', 'Private login B history', input.first);
  assert.equal(badResponses, 1); assert.deepEqual(errors, []);
  console.log('REAL_LOGIN_OK wrong_password actual_login logout switch relogin isolated_history same_document draft_purge');
} finally {
  if (browser) await browser.close();
  await fixture.close();
}
