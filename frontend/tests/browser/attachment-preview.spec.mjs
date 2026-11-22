import { test, expect } from '@playwright/test';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64');
async function fixture(page, failOriginal = false, bodies = { preview: png, original: png }) {
  const calls = { preview: 0, original: 0 };
  const peer = { id: 2, username: 'Preview Peer', publicId: 'preview_peer' };
  const chat = { chatId: 7, otherUser: peer, lastMessageId: 1, lastMessageText: 'Preview fixture' };
  const attachment = { id: 1, fileName: 'Preview photo.png', attachmentType: 'IMAGE', contentType: 'image/png', fileSize: 200000,
    url: '/api/chats/files/photo.enc', previewUrl: '/api/chats/files/photo.enc?preview=true' };
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Preview Owner' })); localStorage.setItem('authToken', 'synthetic-preview'); });
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === attachment.url) {
      expect(route.request().headers().authorization).toBe('Bearer synthetic-preview');
      if (url.searchParams.get('preview') === 'true') calls.preview++;
      else { calls.original++; if (failOriginal && calls.original === 1) return route.fulfill({ status: 503, json: { message: 'Synthetic original failure' } }); }
      return route.fulfill({ contentType: 'image/png', body: bodies[url.searchParams.get('preview') === 'true' ? 'preview' : 'original'] });
    }
    let data = {};
    if (path === '/api/chats/user/1') data = [chat];
    else if (path === '/api/chats/7') data = chat;
    else if (path.endsWith('/messages/page')) data = { items: [{ id: 1, chatId: 7, sender: peer, text: 'Preview fixture', attachments: [attachment] }], hasMore: false, nextBefore: 1 };
    else if (path === '/api/users/1/profile') data = { id: 1, username: 'Preview Owner' };
    else if (path === '/api/presence/batch') data = { 2: true };
    else if (path.endsWith('/public-profile')) data = peer;
    return route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
  return calls;
}

test('image loads thumbnail first and opens original in full-screen after keyboard action', async ({ page }) => {
  const calls = await fixture(page);
  const image = page.locator('.penx-image-attachment .penx-image-open img[alt="Preview photo.png"]');
  await expect(image).toBeVisible();
  await expect.poll(() => calls.preview).toBe(1);
  expect(calls.original).toBe(0);
  const box = await image.boundingBox();
  const action = page.getByRole('button', { name: 'Открыть оригинал Preview photo.png', exact: true });
  await action.focus(); await action.press('Enter');
  await expect.poll(() => calls.original).toBe(1);
  const viewer = page.getByRole('dialog', { name: 'Оригинал фото' });
  await expect(viewer).toBeVisible();
  await expect.poll(() => viewer.getByAltText('Preview photo.png').evaluate(element => element.naturalWidth)).toBe(1);
  const fullBox = await image.boundingBox();
  expect(Math.abs(fullBox.width - box.width)).toBeLessThan(1);
  expect(Math.abs(fullBox.height - box.height)).toBeLessThan(1);
});

test('materials reuse the thumbnail and request their own original only on action', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const calls = await fixture(page);
  await expect.poll(() => calls.preview).toBe(1);
  await page.getByRole('button', { name: /Preview Peer/ }).click();
  const panel = page.getByRole('complementary');
  await expect(panel.getByAltText('Preview photo.png')).toBeVisible();
  expect(calls.preview).toBe(1); expect(calls.original).toBe(0);
  await panel.getByRole('button', { name: 'Загрузить оригинал Preview photo.png', exact: true }).click();
  await expect.poll(() => calls.original).toBe(1);
});

for (const width of [390, 1440]) {
  test(`preview and original preserve image geometry (${width})`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const encoded = await page.evaluate(() => {
      return [320, 800].map(width => {
        const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = width / 2;
        const context = canvas.getContext('2d');
        context.fillStyle = '#b9d8f6'; context.fillRect(0, 0, width, width / 2);
        context.fillStyle = '#294b78'; context.fillRect(width / 8, width / 10, width * .75, width * .3);
        return canvas.toDataURL('image/png').split(',')[1];
      });
    });
    const calls = await fixture(page, false, { preview: Buffer.from(encoded[0], 'base64'), original: Buffer.from(encoded[1], 'base64') });
    const image = page.locator('.penx-image-attachment .penx-image-open img[alt="Preview photo.png"]');
    await expect.poll(() => image.evaluate(element => element.naturalWidth)).toBe(320);
    const before = await image.boundingBox();
    await page.screenshot({ path: testInfo.outputPath('thumbnail.png') });
    await page.getByRole('button', { name: 'Открыть оригинал Preview photo.png', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Оригинал фото' })).toBeVisible();
    await expect.poll(() => image.evaluate(element => element.naturalWidth)).toBe(800);
    const after = await image.boundingBox();
    expect(Math.abs(before.width - after.width)).toBeLessThan(1);
    expect(Math.abs(before.height - after.height)).toBeLessThan(1);
    expect(calls.original).toBe(1);
    await page.screenshot({ path: testInfo.outputPath('original.png') });
  });
}

test('failed original retains thumbnail and an explicit retry succeeds', async ({ page }) => {
  const calls = await fixture(page, true);
  await expect.poll(() => calls.preview).toBe(1);
  const image = page.locator('.penx-image-attachment .penx-image-open img[alt="Preview photo.png"]');
  const thumbnail = await image.getAttribute('src');
  await page.getByRole('button', { name: 'Открыть оригинал Preview photo.png', exact: true }).click();
  await expect.poll(() => calls.original).toBe(1);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(image).toHaveAttribute('src', thumbnail);
  await page.getByRole('button', { name: 'Повторить загрузку оригинала Preview photo.png', exact: true }).click();
  await expect.poll(() => calls.original).toBe(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect.poll(() => image.getAttribute('src')).not.toBe(thumbnail);
});

test('thumbnail stays visible until the downloaded original is decoded', async ({ page }) => {
  await page.addInitScript(() => {
    const decode = HTMLImageElement.prototype.decode;
    window.originalDecodeStarted = false;
    HTMLImageElement.prototype.decode = function () {
      window.originalDecodeStarted = true;
      return new Promise((resolve, reject) => { window.finishOriginalDecode = () => decode.call(this).then(resolve, reject); });
    };
  });
  const calls = await fixture(page);
  const image = page.locator('.penx-image-attachment .penx-image-open img[alt="Preview photo.png"]');
  await expect.poll(() => image.evaluate(element => element.naturalWidth)).toBe(1);
  const thumbnail = await image.getAttribute('src');
  const action = page.getByRole('button', { name: 'Открыть оригинал Preview photo.png', exact: true });
  await action.click();
  await expect.poll(() => calls.original).toBe(1);
  await expect.poll(() => page.evaluate(() => window.originalDecodeStarted)).toBe(true);
  await expect(image).toHaveAttribute('src', thumbnail);
  await expect(action).toBeDisabled();
  await page.evaluate(() => window.finishOriginalDecode());
  await expect(page.getByRole('dialog', { name: 'Оригинал фото' })).toBeVisible();
  await expect.poll(() => image.getAttribute('src')).not.toBe(thumbnail);
});

test('decode failure retains thumbnail and retries the original over HTTP', async ({ page }) => {
  await page.addInitScript(() => {
    const decode = HTMLImageElement.prototype.decode;
    let failed = false;
    HTMLImageElement.prototype.decode = function () {
      if (!failed) { failed = true; return Promise.reject(new Error('Synthetic decode failure')); }
      return decode.call(this);
    };
  });
  const calls = await fixture(page);
  const image = page.locator('.penx-image-attachment .penx-image-open img[alt="Preview photo.png"]');
  await expect.poll(() => image.evaluate(element => element.naturalWidth)).toBe(1);
  const thumbnail = await image.getAttribute('src');
  await page.getByRole('button', { name: 'Открыть оригинал Preview photo.png', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Не удалось показать оригинал');
  await expect(image).toHaveAttribute('src', thumbnail);
  await page.getByRole('button', { name: 'Повторить загрузку оригинала Preview photo.png', exact: true }).click();
  await expect.poll(() => calls.original).toBe(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
