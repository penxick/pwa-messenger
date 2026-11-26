import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { startBrowserFixture } from '../../../backend/src/test/browser/browser-fixture.mjs';

const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const fixture = await startBrowserFixture();
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const pages = [];
  for (const key of ['PENX_UI_A_JSON', 'PENX_UI_B_JSON']) {
    const account = JSON.parse(process.env[key]);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await context.addInitScript(value => {
      localStorage.setItem('user', JSON.stringify(value.user));
      localStorage.setItem('authToken', value.token);
    }, account);
    const page = await context.newPage();
    await page.goto(fixture.origin + '/chats');
    await expect(page.getByText('Моя история')).toBeVisible();
    pages.push(page);
  }
  const [author, peer] = pages;
  await author.getByRole('button', { name: 'Создать историю' }).click();
  const chooser = author.waitForEvent('filechooser');
  await author.getByRole('button', { name: 'Фото или видео из галереи' }).click();
  await (await chooser).setFiles({ name: 'story.png', mimeType: 'image/png', buffer: image });
  await author.getByPlaceholder('Описание').fill('Synthetic story');
  await author.getByRole('button', { name: 'Далее' }).click();
  await author.getByRole('button', { name: 'Опубликовать историю' }).click();
  await expect(author.getByText('Новая история')).toHaveCount(0);
  await peer.reload();
  const authorName = JSON.parse(process.env.PENX_UI_A_JSON).user.username;
  await peer.locator('.penx-stories-strip').getByRole('button', { name: authorName }).click();
  await expect(peer.getByText('Synthetic story', { exact: true })).toBeVisible();
  await peer.getByPlaceholder('Ответить на историю').fill('Synthetic story answer');
  const reply = peer.waitForResponse(r => /\/api\/stories\/\d+\/reply$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
  await peer.getByRole('button', { name: 'Отправить', exact: true }).click();
  expect((await reply).status()).toBe(204);
  await expect(peer.getByPlaceholder('Ответить на историю')).toHaveValue('');
  await peer.getByRole('button', { name: '✕' }).click();
  await expect(peer.getByText('Моя история')).toBeVisible();
  await author.reload();
  await author.getByRole('button', { name: /Моя история/ }).click();
  await expect(author.getByText('Synthetic story', { exact: true })).toBeVisible();
  await author.getByRole('button', { name: /Просмотры/ }).click();
  await expect(author.locator('.penx-story-viewers').getByText(JSON.parse(process.env.PENX_UI_B_JSON).user.username)).toBeVisible();
  console.log('STORIES_BROWSER_HTTP_OK');
} finally {
  await browser?.close();
  await fixture.close();
}
