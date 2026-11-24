import { test, expect } from '@playwright/test';

const peer = { id: 2, username: 'Test Peer', publicId: 'test_peer' };
const dialog = { chatId: 7, otherUser: peer, lastMessageId: 1, lastMessageText: 'Synthetic message', unreadCount: 0 };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Test Owner', publicId: 'owner' }));
    localStorage.setItem('authToken', 'test-session-only');
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    let data = {};
    if (path === '/api/chats/user/1') data = [dialog];
    else if (path === '/api/chats/7') data = dialog;
    else if (path === '/api/chats/7/messages') data = [{ id: 1, chatId: 7, sender: peer, text: 'Synthetic message', attachments: [] }];
    else if (path === '/api/chats/7/messages/page') data = { items: [{ id: 1, chatId: 7, sender: peer, text: 'Synthetic message', attachments: [] }], hasMore: false, nextBefore: 1, clearedThroughMessageId: 0, recipientReadThrough: 0 };
    else if (path === '/api/users/1/profile') data = { id: 1, username: 'Test Owner', publicId: 'owner' };
    else if (path.endsWith('/public-profile')) data = peer;
    else if (path === '/api/presence/batch') data = Object.fromEntries(new URL(route.request().url()).searchParams.get('ids').split(',').map(id => [id, true]));
    else if (path.startsWith('/api/presence/')) data = { online: true };
    await route.fulfill({ json: data });
  });
});

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

test.describe('synthetic Chrome voice workflow', () => {
  test('records sends and plays a voice message with synthetic audio', async ({ page, context, baseURL }) => {
    await context.grantPermissions(['microphone'], { origin: new URL(baseURL).origin });
    let recording, uploaded = false, audioName, audioType, compatibleRequests = 0, originalRequests = 0;
    await page.route('**/api/chats/7/attachments', route => {
      const body = route.request().postDataBuffer();
      const fileHeader = body.indexOf(Buffer.from('filename="'));
      const start = body.indexOf(Buffer.from('\r\n\r\n'), fileHeader) + 4;
      const end = body.indexOf(Buffer.from('\r\n--'), start);
      recording = body.subarray(start, end);
      const header = body.subarray(fileHeader, start).toString();
      audioName = /filename="(voice-message\.(?:webm|m4a|ogg))"/.exec(header)?.[1];
      expect(audioName).toBeTruthy();
      audioType = audioName.endsWith('.m4a') ? 'audio/mp4' : audioName.endsWith('.ogg') ? 'audio/ogg' : 'audio/webm';
      expect(recording.length).toBeGreaterThan(100);
      uploaded = true;
      return route.fulfill({ json: { id: 2, chatId: 7, sender: { id: 1 }, text: null, attachments: [{
        id: 1, fileName: audioName, contentType: audioType, attachmentType: 'AUDIO', fileSize: recording.length, url: '/api/chats/files/voice.enc',
      }] } });
    });
    await page.route('**/api/chats/files/voice.enc**', route => {
      expect(route.request().headers().authorization).toBe('Bearer test-session-only');
      if (new URL(route.request().url()).searchParams.has('compatible')) {
        compatibleRequests++;
        return route.fulfill({ status: 415, body: 'Synthetic conversion failure' });
      }
      originalRequests++;
      return route.fulfill({ contentType: audioType, body: recording });
    });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto('/chats/7');
    await page.getByRole('button', { name: 'Записать голосовое', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Остановить запись', exact: true })).toBeVisible();
    // Allow the synthetic device to produce an actual WebM recording, not a mocked Blob.
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Остановить запись', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Воспроизвести', exact: true })).toBeVisible();
    expect(uploaded).toBe(false);
    await page.getByRole('button', { name: 'Воспроизвести', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Пауза', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Отправить запись', exact: true }).click();
    await expect.poll(() => uploaded).toBe(true);
    await expect(page.getByRole('button', { name: 'Удалить запись', exact: true })).toBeHidden();
    await page.getByRole('button', { name: 'Загрузить голосовое', exact: true }).click();
    await expect.poll(() => page.locator('audio').evaluate(el => el.readyState)).toBeGreaterThanOrEqual(1);
    expect(compatibleRequests).toBe(1);
    expect(originalRequests).toBe(1);
    const seek = page.getByRole('slider', { name: 'Позиция аудио' });
    expect(Number.isFinite(Number(await seek.getAttribute('max')))).toBe(true);
    await seek.focus(); await seek.press('ArrowRight');
    await expect.poll(() => page.locator('audio').evaluate(el => el.currentTime)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Воспроизвести', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Пауза', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Пауза', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Воспроизвести', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test('leaving an active mobile recording releases microphone without sending', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['microphone'], { origin: new URL(baseURL).origin });
  await page.addInitScript(() => {
    const NativeRecorder = window.MediaRecorder;
    window.MediaRecorder = class extends NativeRecorder {
      constructor(...args) { super(...args); window.fixtureRecorder = this; }
    };
  });
  let uploads = 0;
  await page.route('**/api/chats/7/attachments', route => { uploads++; return route.fulfill({ json: {} }); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/chats/7');
  await page.getByRole('textbox', { name: 'Сообщение', exact: true }).fill('preserved voice draft');
  await page.getByRole('button', { name: 'Записать голосовое', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Остановить запись', exact: true })).toBeVisible();
  await page.evaluate(() => { history.pushState({}, '', '/chats'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect.poll(() => page.evaluate(() => window.fixtureRecorder.stream.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
  expect(uploads).toBe(0);
  await page.evaluate(() => { history.pushState({}, '', '/chats/7'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.getByRole('button', { name: 'Записать голосовое', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Сообщение', exact: true })).toHaveValue('preserved voice draft');
});

test('camera circle draft can be discarded or sent explicitly', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['microphone', 'camera'], { origin: new URL(baseURL).origin });
  let uploads = 0;
  await page.route('**/api/chats/7/attachments', route => {
    uploads++;
    const body = route.request().postDataBuffer().toString('latin1');
    expect(body).toMatch(/filename="round-video\.(?:webm|mp4)"/);
    expect(body).toContain('name="poster"');
    expect(body).toContain('name="mediaDurationSeconds"');
    return route.fulfill({ json: { id: 40, chatId: 7, sender: { id: 1 }, attachments: [] } });
  });
  await page.goto('/chats/7');
  const record = page.getByRole('button', { name: 'Записать видеокружок', exact: true });
  const stop = page.getByRole('button', { name: 'Пауза записи', exact: true });
  const send = page.getByRole('button', { name: 'Отправить запись', exact: true });
  for (const discard of [true, false]) {
    await record.click();
    const live = page.locator('.penx-recording video');
    await expect.poll(() => live.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
    await expect(page.getByLabel('Длительность записи')).toHaveText('00:01', { timeout: 3000 });
    await stop.click();
    await expect(page.locator('.penx-recording-draft video')).toBeVisible();
    expect(uploads).toBe(0);
    await (discard ? page.getByRole('button', { name: 'Отменить запись' }) : send).click();
    await expect(send).toHaveCount(0);
  }
  expect(uploads).toBe(1);
});
