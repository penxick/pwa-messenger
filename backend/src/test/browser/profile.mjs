import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { startBrowserFixture } from './browser-fixture.mjs';
const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const aAccount = JSON.parse(process.env.PENX_UI_A_JSON);
const bAccount = JSON.parse(process.env.PENX_UI_B_JSON);
const fixture = await startBrowserFixture();
const errors = [];
let browser;
async function session(account) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(value => { localStorage.setItem('user', JSON.stringify(value.user)); localStorage.setItem('authToken', value.token); }, account);
  const page = await context.newPage();
  page.on('pageerror', () => errors.push('Unexpected page exception'));
  page.on('console', message => { if (message.type() === 'error') errors.push('Unexpected console error'); });
  return page;
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const a = await session(aAccount);
  await a.goto(`${fixture.origin}/profile`);
  await expect(a.getByPlaceholder('Введите имя')).toHaveValue('profilea');
  await a.getByRole('button', { name: 'Изм.', exact: true }).click();
  await a.getByPlaceholder('Введите имя').fill('Profile updated');
  await a.getByPlaceholder('Введите ID').fill('profile_updated');
  await a.getByPlaceholder('Расскажите о себе').fill('Synthetic profile biography');
  await a.locator('input[type=date]').fill('1999-02-03');
  const patch = a.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `/api/users/${aAccount.user.id}/profile`);
  await a.getByRole('button', { name: 'Сохранить', exact: true }).click();
  assert.equal((await patch).status(), 200);
  await expect(a.getByRole('button', { name: 'Сохранить', exact: true })).toBeDisabled();
  await a.reload();
  await expect(a.getByPlaceholder('Введите имя')).toHaveValue('Profile updated');
  await expect(a.getByPlaceholder('Введите ID')).toHaveValue('profile_updated');
  await expect(a.getByPlaceholder('Расскажите о себе')).toHaveValue('Synthetic profile biography');
  await expect(a.locator('input[type=date]')).toHaveValue('1999-02-03');
  await expect(a.getByPlaceholder('Почта')).toHaveValue('profilea@test.invalid');
  await expect(a.getByPlaceholder('Почта')).toBeDisabled();
  const b = await session(bAccount);
  const publicResponse = b.waitForResponse(response => new URL(response.url()).pathname === `/api/users/${aAccount.user.id}/public-profile`);
  await b.goto(`${fixture.origin}/users/${aAccount.user.id}`);
  const response = await publicResponse; assert.equal(response.status(), 200);
  const profile = await response.json(); assert.equal(profile.email ?? null, null);
  for (const text of ['Profile updated','Synthetic profile biography','1999-02-03']) await expect(b.getByText(text, { exact: true })).toBeVisible();
  await expect(b.getByRole('button', { name: '@profile_updated', exact: true })).toBeVisible();
  await expect(b.getByText('profilea@test.invalid', { exact: true })).toHaveCount(0);
  // Request-context negative probes do not create intentional console errors in the UI.
  for (const method of ['GET','PATCH']) {
    const denied = await b.request.fetch(`${fixture.origin}/api/users/${aAccount.user.id}/profile`, {
      method, headers: { Authorization: `Bearer ${bAccount.token}` },
      ...(method === 'PATCH' ? { data: { username: 'Forbidden change' } } : {}),
    });
    assert.equal(denied.status(), 403); await denied.dispose();
  }
  assert.deepEqual(errors, []);
  console.log('REAL_PROFILE_OK edit reload public privacy forbidden_read_write');
} finally {
  if (browser) await browser.close();
  await fixture.close();
}
