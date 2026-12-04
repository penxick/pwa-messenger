import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { startBrowserFixture } from '../../../backend/src/test/browser/browser-fixture.mjs';

const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const fixture = await startBrowserFixture();
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const pages = [];
  for (const key of ['PENX_UI_A_JSON', 'PENX_UI_B_JSON']) {
    const account = JSON.parse(process.env[key]);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await context.addInitScript(value => { localStorage.setItem('user', JSON.stringify(value.user)); localStorage.setItem('authToken', value.token); }, account);
    const page = await context.newPage();
    await page.goto(fixture.origin + '/chats');
    await expect(page.getByText('Моя история')).toBeVisible();
    pages.push(page);
  }
  const [owner, peer] = pages;
  await owner.getByRole('button', { name: 'Создать беседу или канал' }).click();
  await owner.getByRole('button', { name: 'Создать канал', exact: true }).click();
  const dialog = owner.getByRole('dialog', { name: 'Создать канал' });
  await dialog.getByLabel('Название').fill('Synthetic Channel');
  await dialog.getByLabel('Публичный адрес').fill('synthetic_browser_channel');
  await dialog.getByRole('button', { name: 'Создать', exact: true }).click();
  await expect(owner.locator('.penx-chat-contact-name')).toHaveText('Synthetic Channel');
  const input = owner.getByRole('textbox', { name: 'Сообщение' });
  await input.fill('Synthetic channel post'); await input.press('Enter');
  await expect(owner.getByText('Synthetic channel post', { exact: true })).toBeVisible();
  await peer.goto(fixture.origin + '/channel/synthetic_browser_channel');
  await peer.getByRole('button', { name: 'Подписаться' }).click();
  await expect(peer.getByText('Synthetic channel post', { exact: true })).toBeVisible();
  await expect(peer.getByRole('textbox', { name: 'Сообщение' })).toHaveCount(0);
  await peer.getByRole('button', { name: /Комментарии/ }).click();
  const comments = peer.getByRole('dialog', { name: 'Комментарии' });
  await comments.getByLabel('Комментарий').fill('Synthetic subscriber comment');
  await comments.getByRole('button', { name: 'Отправить' }).click();
  await expect(comments.getByText('Synthetic subscriber comment', { exact: true })).toBeVisible();
  await owner.getByRole('button', { name: /Комментарии/ }).click();
  const authorComments = owner.getByRole('dialog', { name: 'Комментарии' });
  await expect(authorComments.getByText('Synthetic subscriber comment', { exact: true })).toBeVisible();
  await authorComments.getByRole('button', { name: 'Ответить' }).first().click();
  await authorComments.getByLabel('Комментарий').fill('Synthetic owner reply');
  await authorComments.getByRole('button', { name: 'Отправить' }).click();
  await expect(comments.getByText('Synthetic owner reply', { exact: true })).toBeVisible({ timeout: 12000 });
  console.log('CHANNELS_BROWSER_HTTP_OK');
} finally {
  await browser?.close();
  await fixture.close();
}
