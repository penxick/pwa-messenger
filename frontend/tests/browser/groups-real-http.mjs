import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { startBrowserFixture } from '../../../backend/src/test/browser/browser-fixture.mjs';

const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const fixture = await startBrowserFixture();
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const accounts = ['PENX_UI_A_JSON', 'PENX_UI_B_JSON'].map(key => JSON.parse(process.env[key]));
  const pages = [];
  for (const account of accounts) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await context.addInitScript(value => { localStorage.setItem('user', JSON.stringify(value.user)); localStorage.setItem('authToken', value.token); }, account);
    const page = await context.newPage();
    await page.goto(fixture.origin + '/chats');
    await expect(page.getByText('Моя история')).toBeVisible();
    pages.push(page);
  }
  const [owner, peer] = pages;
  await owner.getByRole('button', { name: 'Создать беседу или канал' }).click();
  await owner.getByRole('button', { name: 'Создать беседу', exact: true }).click();
  const create = owner.getByRole('dialog', { name: 'Создать беседу' });
  await create.getByPlaceholder('Название беседы').fill('Synthetic Group');
  await create.getByPlaceholder('Описание (необязательно)').fill('Synthetic group description');
  await create.locator('label').filter({ hasText: accounts[1].user.username }).getByRole('checkbox').check();
  await create.getByRole('button', { name: 'Создать', exact: true }).click();
  await expect(create.locator('input[readonly]')).toHaveValue(/\/invite\//);
  await create.getByRole('button', { name: 'Открыть беседу' }).click();
  await expect(owner.locator('.penx-chat-contact-name')).toHaveText('Synthetic Group');
  await peer.reload();
  await peer.getByRole('link', { name: /Synthetic Group/ }).click();
  await expect(peer.locator('.penx-chat-contact-name')).toHaveText('Synthetic Group');
  const input = owner.getByRole('textbox', { name: 'Сообщение' });
  await input.fill('Synthetic group message');
  await input.press('Enter');
  await expect(owner.getByText('Synthetic group message', { exact: true })).toBeVisible();
  await expect(peer.getByText('Synthetic group message', { exact: true })).toBeVisible({ timeout: 20000 });
  await peer.locator('.penx-chat-contact-profile').click();
  const info = peer.getByRole('dialog', { name: 'Информация о беседе' });
  await expect(info.locator('.penx-group-person').filter({ hasText: accounts[0].user.username })).toBeVisible();
  await expect(info.locator('.penx-group-person').filter({ hasText: accounts[1].user.username })).toBeVisible();
  console.log('GROUPS_BROWSER_HTTP_OK');
} finally {
  await browser?.close();
  await fixture.close();
}
