import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { startBrowserFixture } from './browser-fixture.mjs';

const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const fixture = await startBrowserFixture();
const chat = process.env.PENX_UI_CHAT_ID;
const serverErrors = [];
let browser;

async function session(key, viewport) {
  const context = await browser.newContext({ viewport, permissions: ['camera', 'microphone'] });
  const page = await context.newPage();
  page.on('pageerror', () => serverErrors.push('Page error'));
  page.on('response', response => {
    if (new URL(response.url()).pathname.startsWith('/api/') && response.status() >= 500) serverErrors.push(`API ${response.status()}`);
  });
  await page.goto(`${fixture.origin}/login`);
  await page.evaluate(account => {
    localStorage.setItem('user', JSON.stringify(account.user));
    localStorage.setItem('authToken', account.token);
  }, JSON.parse(process.env[key]));
  await page.goto(`${fixture.origin}/chats/${chat}`);
  return { page, context };
}

async function sendRecording(page, kind) {
  await page.bringToFront();
  await page.getByRole('button', { name: kind === 'video' ? 'Записать видеокружок' : 'Записать голосовое', exact: true }).click();
  if (kind === 'video') await expect.poll(() => page.locator('.penx-recording video').evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(1600);
  await page.getByRole('button', { name: 'Остановить запись', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Отправить запись', exact: true })).toBeVisible();
  const uploaded = page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === `/api/chats/${chat}/attachments`);
  await page.getByRole('button', { name: 'Отправить запись', exact: true }).click();
  const response = await uploaded;
  assert.equal(response.status(), 200);
  return response.json();
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const a = await session('PENX_UI_A_JSON', { width: 1440, height: 900 });
  const b = await session('PENX_UI_B_JSON', { width: 390, height: 844 });
  const sentVideo = await sendRecording(a.page, 'video');
  assert.ok(sentVideo.attachments[0].posterUrl);
  const aVideo = a.page.locator(`[data-message-id="${sentVideo.id}"]`);
  await expect(aVideo.getByLabel('Не просмотрено получателем', { exact: true })).toBeVisible();
  const originalPath = sentVideo.attachments[0].url;
  let originalDownloads = 0;
  b.page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === originalPath && !url.search) originalDownloads += 1;
  });
  await b.page.bringToFront();
  await b.page.reload();
  const videoMessage = b.page.locator(`[data-message-id="${sentVideo.id}"]`);
  await expect(videoMessage.getByLabel('Не просмотрено', { exact: true })).toBeVisible();
  await expect(videoMessage.locator('.penx-round-poster')).toBeVisible();
  assert.equal(originalDownloads, 0);
  assert.equal(await videoMessage.locator('.penx-chat-message').evaluate(element => getComputedStyle(element).backgroundColor), 'rgba(0, 0, 0, 0)');
  await videoMessage.getByRole('button', { name: 'Загрузить видеосообщение' }).click();
  const video = videoMessage.locator('video');
  await expect.poll(() => video.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(1);
  await expect(videoMessage.getByLabel('Не просмотрено', { exact: true })).toBeVisible();
  await video.evaluate(async element => { element.muted = true; await element.play(); });
  await expect(videoMessage.getByLabel('Не просмотрено', { exact: true })).toHaveCount(0, { timeout: 10000 });
  await a.page.bringToFront();
  await expect(aVideo.getByLabel('Не просмотрено получателем', { exact: true })).toHaveCount(0, { timeout: 20000 });

  const sentVoice = await sendRecording(a.page, 'audio');
  const aVoice = a.page.locator(`[data-message-id="${sentVoice.id}"]`);
  await expect(aVoice.getByLabel('Не прослушано получателем', { exact: true })).toBeVisible();
  await b.page.bringToFront();
  await b.page.reload();
  await expect(b.page.locator(`[data-message-id="${sentVideo.id}"]`).getByLabel('Не просмотрено', { exact: true })).toHaveCount(0);
  const voice = b.page.locator(`[data-message-id="${sentVoice.id}"]`);
  await expect(voice.getByLabel('Не прослушано', { exact: true })).toBeVisible();
  await voice.getByRole('button', { name: 'Загрузить голосовое' }).click();
  await expect(voice.getByRole('button', { name: 'Воспроизвести', exact: true })).toBeVisible();
  await expect(voice.getByLabel('Не прослушано', { exact: true })).toBeVisible();
  await voice.getByRole('button', { name: 'Воспроизвести', exact: true }).click();
  await expect(voice.getByLabel('Не прослушано', { exact: true })).toHaveCount(0, { timeout: 10000 });
  await a.page.bringToFront();
  await expect(aVoice.getByLabel('Не прослушано получателем', { exact: true })).toHaveCount(0, { timeout: 20000 });
  if (process.env.PENX_UI_B_PASSWORD) {
    await b.page.bringToFront();
    await b.page.goto(`${fixture.origin}/settings`);
    await b.page.getByRole('button', { name: 'Выйти', exact: true }).click();
    await expect(b.page.getByPlaceholder('Public ID')).toBeVisible();
    await b.page.getByPlaceholder('Public ID').fill(JSON.parse(process.env.PENX_UI_B_JSON).user.publicId);
    await b.page.getByPlaceholder('Пароль').fill(process.env.PENX_UI_B_PASSWORD);
    await b.page.getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(b.page).toHaveURL(/\/chats(?:\/|$)/);
    await b.page.goto(`${fixture.origin}/chats/${chat}`);
    const again = b.page.locator(`[data-message-id="${sentVoice.id}"]`);
    await expect(again).toBeVisible();
    await expect(again.getByLabel('Не прослушано', { exact: true })).toHaveCount(0);
  }
  const b2 = await session('PENX_UI_B_JSON', { width: 390, height: 844 });
  await b2.page.bringToFront();
  await expect(b2.page.locator(`[data-message-id="${sentVoice.id}"]`)).toBeVisible();
  await expect(b2.page.locator(`[data-message-id="${sentVoice.id}"]`).getByLabel('Не прослушано', { exact: true })).toHaveCount(0);
  assert.deepEqual(serverErrors, []);
  console.log('MEDIA_BROWSER_OK real_http two_accounts two_devices poster lazy_load voice video status');
} finally {
  if (browser) await browser.close();
  await fixture.close();
}
