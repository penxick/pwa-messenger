import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { startBrowserFixture } from './browser-fixture.mjs';
const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const fixture = await startBrowserFixture();
let browser, invalidCodes = 0;
const errors = [];
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', () => errors.push('Unexpected page exception'));
  page.on('console', message => { if (message.type() === 'error' && !(new URL(message.location().url || fixture.origin).pathname === '/api/email/verify' && /400/.test(message.text()))) errors.push('Unexpected console error'); });
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path === '/api/email/verify' && response.status() === 400) invalidCodes++;
    else if (path.startsWith('/api/') && response.status() >= 400) errors.push(`${path} ${response.status()}`);
  });
  async function submit(path, button, status) {
    const pending = page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === 'POST');
    await page.getByRole('button', { name: button, exact: true }).click();
    const response = await pending; assert.equal(response.status(), status); return response;
  }
  await page.goto(`${fixture.origin}/login`);
  await page.getByRole('link', { name: /Регистрация/ }).click();
  await expect(page).toHaveURL(/\/register$/);
  await page.getByPlaceholder('Имя', { exact: true }).fill('Registration UI');
  await page.getByPlaceholder('Public ID').fill('registrationui');
  await page.getByPlaceholder('Email', { exact: true }).fill('registrationui@test.invalid');
  await page.getByPlaceholder('Пароль', { exact: true }).fill('SyntheticRegister123');
  const registered = await (await submit('/api/users/register','Зарегистрироваться',200)).json();
  assert.equal(registered.password, undefined);
  await expect(page).toHaveURL(/\/verify-email$/);
  assert.equal(await page.evaluate(() => localStorage.getItem('authToken')), null);
  const code = (await readFile(process.env.PENX_REGISTRATION_CODE_FILE, 'utf8')).trim();
  assert.equal(/^\d{5}$/.test(code), true, 'Synthetic mail code must use the existing five-digit format');
  const wrong = String(10000 + ((Number(code) - 10000 + 1) % 90000));
  await page.getByPlaceholder('Код', { exact: true }).fill(wrong);
  await submit('/api/email/verify','Подтвердить',400);
  await expect(page).toHaveURL(/\/verify-email$/);
  await page.getByPlaceholder('Код', { exact: true }).fill(code);
  await submit('/api/email/verify','Подтвердить',200);
  await expect(page).toHaveURL(/\/login$/);
  await page.getByPlaceholder('Public ID').fill('registrationui');
  await page.getByPlaceholder('Пароль', { exact: true }).fill('SyntheticRegister123');
  await submit('/api/users/login','Войти',200);
  await expect(page).toHaveURL(/\/chats$/);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('user'))?.id)).toBe(registered.id);
  await expect(page.getByRole('button', { name: 'Настройки', exact: true })).toBeVisible();
  assert.equal(invalidCodes, 1); assert.deepEqual(errors, []);
  console.log('REAL_REGISTRATION_OK register invalid_code verify first_login');
} finally {
  if (browser) await browser.close();
  await fixture.close();
}
