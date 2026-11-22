import { devices, expect, test } from '@playwright/test';

const owner = { id: 1, username: 'Synthetic Owner', publicId: 'synthetic_owner' };
const peer = { id: 2, username: 'Synthetic Peer', publicId: 'synthetic_peer' };
const secondPeer = { id: 3, username: 'Second Peer', publicId: 'second_peer' };
const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
const secondChat = { chatId: 8, otherUser: secondPeer, unreadCount: 0 };

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

function sentRound(id = 40) {
  return {
    id, chatId: 7, sender: owner, text: null, createdAt: '2026-11-23T00:00:00Z',
    attachments: [{ id: id + 100, fileName: 'round-video.webm', contentType: 'video/webm',
      attachmentType: 'VIDEO', fileSize: 256, mediaDurationSeconds: 1, url: `/api/chats/files/${id}.enc` }],
  };
}

async function openChat(page, context, baseURL) {
  await context.grantPermissions(['camera', 'microphone'], { origin: new URL(baseURL).origin });
  await page.addInitScript(user => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-round-upload-session');
    const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = new MediaStream();
      if (constraints.audio) {
        const mic = await acquire({ audio: true });
        mic.getAudioTracks().forEach(track => stream.addTrack(track));
      }
      if (constraints.video) {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        const context2d = canvas.getContext('2d');
        const paint = () => {
          context2d.fillStyle = '#e00000';
          context2d.fillRect(0, 0, canvas.width, canvas.height);
        };
        paint();
        window.setInterval(paint, 75);
        stream.addTrack(canvas.captureStream(15).getVideoTracks()[0]);
      }
      return stream;
    };
  }, owner);

  const uploads = [];
  const textSends = [];
  const historyItems = [];
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/chats/7/attachments' && request.method() === 'POST') {
      const body = request.postDataBuffer();
      let release;
      const response = new Promise(resolve => { release = resolve; });
      uploads.push({ body, release });
      try { await route.fulfill(await response); } catch { /* A canceled request can no longer be fulfilled. */ }
      return;
    }
    if (path === '/api/chats/messages' && request.method() === 'POST') {
      const body = request.postDataJSON();
      textSends.push(body);
      return route.fulfill({ json: { id: 80, chatId: 7, sender: owner, text: body.text,
        createdAt: '2026-11-23T00:00:01Z', attachments: [] } });
    }
    let data = {};
    if (path === '/api/chats/user/1') data = [chat, secondChat];
    else if (path === '/api/chats/7') data = chat;
    else if (path === '/api/chats/8') data = secondChat;
    else if (path === '/api/chats/7/messages/page') data = {
      items: historyItems, hasMore: false, nextBefore: null, historyRevision: 1,
      clearedThroughMessageId: 0, recipientReadThrough: 0,
    };
    else if (path === '/api/chats/8/messages/page') data = {
      items: [], hasMore: false, nextBefore: null, historyRevision: 1,
      clearedThroughMessageId: 0, recipientReadThrough: 0,
    };
    else if (path === '/api/chats/7/messages') data = [];
    else if (path === '/api/users/1/profile') data = owner;
    else if (path === '/api/users/2/public-profile') data = peer;
    else if (path === '/api/users/3/public-profile') data = secondPeer;
    else if (path === '/api/presence/batch') data = { 2: true, 3: true };
    return route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
  await expect(page.getByRole('button', { name: 'Записать видеокружок', exact: true })).toBeVisible();
  return { uploads, textSends, historyItems };
}

async function recordDraft(page) {
  await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
  const dialog = page.getByRole('dialog', { name: 'Запись видеокружочка', exact: true });
  const camera = dialog.getByLabel('Камера', { exact: true });
  await expect.poll(() => camera.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
  await expect(dialog.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 3500 });
  await dialog.getByRole('button', { name: 'Остановить запись', exact: true }).tap();
  await expect(dialog.getByLabel('Предпросмотр записи', { exact: true })).toBeVisible();
  return dialog;
}

async function expectLocalRound(pending) {
  const media = pending.locator('img, video').first();
  await expect(media).toBeVisible();
  await expect.poll(() => media.evaluate(element => element.tagName === 'IMG'
    ? element.complete && element.naturalWidth > 0
    : element.readyState >= 2)).toBe(true);
  const imageUrl = await media.getAttribute('src');
  expect(imageUrl).toMatch(/^blob:/);
  const bounds = await media.boundingBox();
  expect(Math.abs(bounds.width - bounds.height)).toBeLessThanOrEqual(1);
  return imageUrl;
}

function uploadedFile(body) {
  const marker = body.indexOf(Buffer.from('filename="round-video.'));
  expect(marker).toBeGreaterThanOrEqual(0);
  const start = body.indexOf(Buffer.from('\r\n\r\n'), marker) + 4;
  const end = body.indexOf(Buffer.from('\r\n--'), start);
  expect(end).toBeGreaterThan(start);
  return body.subarray(start, end);
}

for (const deviceName of ['iPhone 13', 'Pixel 7']) {
  test.describe(deviceName, () => {
    const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices[deviceName];
    test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });

    test('sends a round video in the conversation while the upload is pending', async ({ page, context, baseURL }, testInfo) => {
      const fixture = await openChat(page, context, baseURL);
      const dialog = await recordDraft(page);
      await dialog.getByRole('button', { name: 'Отправить запись', exact: true }).tap();

      // The endpoint is held open: leaving fullscreen must not depend on a response.
      await expect(dialog).toHaveCount(0, { timeout: 2500 });
      const pending = page.locator('[data-pending-round]');
      await expect(pending).toHaveCount(1);
      await expect(pending.getByRole('status', { name: 'Отправка видеосообщения' })).toBeVisible();
      await expectLocalRound(pending);
      await page.screenshot({ path: testInfo.outputPath('pending-round-upload.png') });
      await expect.poll(() => fixture.uploads.length).toBe(1);
      expect(fixture.uploads[0].body.toString('latin1')).toContain('filename="round-video.');

      const composer = page.getByRole('textbox', { name: 'Сообщение', exact: true });
      await expect(composer).toBeEnabled();
      await composer.fill('Synthetic message during upload');
      await page.getByRole('button', { name: 'Отправить', exact: true }).tap();
      await expect.poll(() => fixture.textSends.length).toBe(1);
      expect(fixture.textSends[0].text).toBe('Synthetic message during upload');
      await expect(pending).toBeVisible();

      fixture.uploads[0].release({ json: sentRound() });
      await expect(pending).toHaveCount(0);
      await expect(page.locator('[data-message-id="40"]')).toHaveCount(1);
      await expect(page.locator('[data-message-id="40"] .penx-round-frame')).toBeVisible();
      fixture.historyItems.push(sentRound());
      await page.reload();
      await expect(page.locator('[data-message-id="40"]')).toHaveCount(1);
      await expect(page.locator('[data-pending-round]')).toHaveCount(0);
    });

    test('upload failures keep the round preview and allow a deliberate retry', async ({ page, context, baseURL }) => {
      const fixture = await openChat(page, context, baseURL);
      const dialog = await recordDraft(page);
      await dialog.getByRole('button', { name: 'Отправить запись', exact: true }).tap();
      await expect(dialog).toHaveCount(0, { timeout: 2500 });
      const pending = page.locator('[data-pending-round]');
      await expect(pending).toHaveCount(1);
      await expectLocalRound(pending);
      await expect.poll(() => fixture.uploads.length).toBe(1);
      fixture.uploads[0].release({ status: 503, json: { message: 'Synthetic upload failure' } });

      const retry = pending.getByRole('button', { name: 'Повторить отправку видеосообщения', exact: true });
      await expect(retry).toBeVisible();
      await expect(pending.getByRole('button', { name: 'Удалить видеосообщение', exact: true })).toBeVisible();
      await expectLocalRound(pending);
      expect(fixture.uploads).toHaveLength(1);
      await retry.tap();
      await expect(pending.getByRole('status', { name: 'Отправка видеосообщения' })).toBeVisible();
      await expectLocalRound(pending);
      await expect.poll(() => fixture.uploads.length).toBe(2);
      expect(uploadedFile(fixture.uploads[1].body).equals(uploadedFile(fixture.uploads[0].body))).toBe(true);
      fixture.uploads[1].release({ json: sentRound() });
      await expect(pending).toHaveCount(0);
      await expect(page.locator('[data-message-id="40"]')).toHaveCount(1);
    });

    test('a failed round can be removed without sending it again', async ({ page, context, baseURL }) => {
      const fixture = await openChat(page, context, baseURL);
      const dialog = await recordDraft(page);
      await dialog.getByRole('button', { name: 'Отправить запись', exact: true }).tap();
      await expect(dialog).toHaveCount(0, { timeout: 2500 });
      const pending = page.locator('[data-pending-round]');
      const imageUrl = await expectLocalRound(pending);
      await expect.poll(() => fixture.uploads.length).toBe(1);
      fixture.uploads[0].release({ status: 503, json: { message: 'Synthetic upload failure' } });
      const remove = pending.getByRole('button', { name: 'Удалить видеосообщение', exact: true });
      await expect(remove).toBeVisible();
      await remove.tap();
      await expect(pending).toHaveCount(0);
      await expect.poll(() => page.evaluate(async url => {
        try { return (await fetch(url)).ok; } catch { return false; }
      }, imageUrl)).toBe(false);
      expect(fixture.uploads).toHaveLength(1);
      await expect(page.getByRole('textbox', { name: 'Сообщение', exact: true })).toBeEnabled();
    });

    test('an in-flight round stays in its conversation across chat navigation', async ({ page, context, baseURL }) => {
      const fixture = await openChat(page, context, baseURL);
      const dialog = await recordDraft(page);
      await dialog.getByRole('button', { name: 'Отправить запись', exact: true }).tap();
      await expect(dialog).toHaveCount(0, { timeout: 2500 });
      const pending = page.locator('[data-pending-round]');
      await expect(pending).toHaveCount(1);
      await expectLocalRound(pending);
      await expect.poll(() => fixture.uploads.length).toBe(1);

      await page.evaluate(() => { history.pushState({}, '', '/chats/8'); dispatchEvent(new PopStateEvent('popstate')); });
      await expect(page.getByText('Second Peer', { exact: true })).toBeVisible();
      await expect(pending).toHaveCount(0);
      await page.evaluate(() => { history.pushState({}, '', '/chats/7'); dispatchEvent(new PopStateEvent('popstate')); });
      await expect(page.getByText('Synthetic Peer', { exact: true })).toBeVisible();
      await expect(pending).toHaveCount(1);
      await expect(pending.getByRole('status', { name: 'Отправка видеосообщения' })).toBeVisible();
      await expectLocalRound(pending);
      fixture.uploads[0].release({ json: sentRound() });
      await expect(pending).toHaveCount(0);
      await expect(page.locator('[data-message-id="40"]')).toHaveCount(1);
    });

    test('changing account clears an in-flight round and ignores its late response', async ({ page, context, baseURL }) => {
      const fixture = await openChat(page, context, baseURL);
      const dialog = await recordDraft(page);
      await dialog.getByRole('button', { name: 'Отправить запись', exact: true }).tap();
      const pending = page.locator('[data-pending-round]');
      await expect(pending).toHaveCount(1);
      const imageUrl = await expectLocalRound(pending);
      await expect.poll(() => fixture.uploads.length).toBe(1);
      const aborted = page.waitForEvent('requestfailed', request => request.method() === 'POST'
        && new URL(request.url()).pathname === '/api/chats/7/attachments');
      await page.evaluate(() => {
        const previous = localStorage.getItem('authToken');
        localStorage.setItem('authToken', 'different-synthetic-session');
        window.dispatchEvent(new StorageEvent('storage', { key: 'authToken', oldValue: previous, newValue: 'different-synthetic-session' }));
      });
      await expect(pending).toHaveCount(0);
      await expect.poll(() => page.evaluate(async url => {
        try { return (await fetch(url)).ok; } catch { return false; }
      }, imageUrl)).toBe(false);
      await aborted;
      fixture.uploads[0].release({ json: sentRound() });
      await page.waitForTimeout(250);
      await expect(page.locator('[data-message-id="40"]')).toHaveCount(0);
      await expect(pending).toHaveCount(0);
    });
  });
}
