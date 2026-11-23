import { devices, expect, test } from '@playwright/test';

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });
const owner = { id: 1, username: 'Trim Owner', publicId: 'trim_owner' };
const peer = { id: 2, username: 'Trim Peer', publicId: 'trim_peer' };
const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };

async function openChat(page, context, baseURL) {
  await context.grantPermissions(['camera', 'microphone'], { origin: new URL(baseURL).origin });
  await page.addInitScript(user => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-trim-session');
  }, owner);
  const uploads = [];
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/chats/7/attachments' && request.method() === 'POST') {
      let release;
      const response = new Promise(resolve => { release = resolve; });
      uploads.push({ body: request.postDataBuffer().toString('latin1'), release });
      try { await route.fulfill(await response); } catch { /* page closed */ }
      return;
    }
    let data = {};
    if (path === '/api/chats/user/1') data = [chat];
    else if (path === '/api/chats/7') data = chat;
    else if (path === '/api/chats/7/messages/page') data = { items: [], hasMore: false, nextBefore: null, historyRevision: 1, clearedThroughMessageId: 0, recipientReadThrough: 0 };
    else if (path === '/api/users/1/profile') data = owner;
    else if (path === '/api/users/2/public-profile') data = peer;
    else if (path === '/api/presence/batch') data = { 2: true };
    await route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
  await expect(page.getByRole('button', { name: 'Записать видеокружок', exact: true })).toBeVisible();
  return uploads;
}

function field(body, name) {
  const match = new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]+)`).exec(body);
  return match ? Number(match[1]) : NaN;
}

for (const deviceName of ['iPhone 13', 'Pixel 7']) {
  test.describe(deviceName, () => {
    const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices[deviceName];
    test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });

    test('pause opens trim controls; explicit send uploads the selected interval in the background', async ({ page, context, baseURL }) => {
      test.setTimeout(60000);
      const uploads = await openChat(page, context, baseURL);
      await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
      const dialog = page.getByRole('dialog', { name: 'Запись видеокружочка' });
      await expect.poll(() => dialog.getByLabel('Камера').evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
      await expect(dialog.getByLabel('Длительность записи')).toHaveText(/00:0[3-9]/, { timeout: 6000 });
      await dialog.getByRole('button', { name: 'Пауза записи', exact: true }).tap();
      await expect(dialog.getByLabel('Предпросмотр записи')).toBeVisible();
      const start = dialog.getByRole('slider', { name: 'Начало обрезки' });
      const end = dialog.getByRole('slider', { name: 'Конец обрезки' });
      await expect(start).toBeVisible();
      await expect(end).toBeVisible();
      await start.focus();
      await start.press('ArrowRight');
      await start.press('ArrowRight');
      await end.focus();
      await end.press('ArrowLeft');
      await end.press('ArrowLeft');
      const selectedStart = Number(await start.getAttribute('aria-valuenow'));
      const selectedEnd = Number(await end.getAttribute('aria-valuenow'));
      expect(selectedStart).toBeGreaterThan(0);
      expect(selectedEnd).toBeGreaterThan(selectedStart);
      expect(uploads).toHaveLength(0);
      await dialog.getByRole('button', { name: 'Отправить запись', exact: true }).tap();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('[data-pending-round]')).toBeVisible();
      await expect.poll(() => uploads.length).toBe(1);
      expect(field(uploads[0].body, 'trimStart')).toBeCloseTo(selectedStart, 1);
      expect(field(uploads[0].body, 'trimEnd')).toBeCloseTo(selectedEnd, 1);
      uploads[0].release({ json: { id: 40, chatId: 7, sender: owner, text: null, attachments: [] } });
    });

    test('cancelling a paused recording returns to chat without sending', async ({ page, context, baseURL }) => {
      const uploads = await openChat(page, context, baseURL);
      await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
      const dialog = page.getByRole('dialog', { name: 'Запись видеокружочка' });
      await expect(dialog.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 4000 });
      await dialog.getByRole('button', { name: 'Пауза записи', exact: true }).tap();
      await expect(dialog.getByRole('slider', { name: 'Начало обрезки' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Отменить запись', exact: true }).tap();
      await expect(dialog).toHaveCount(0);
      expect(uploads).toHaveLength(0);
      await expect(page.getByRole('textbox', { name: 'Сообщение' })).toBeVisible();
    });
  });
}
