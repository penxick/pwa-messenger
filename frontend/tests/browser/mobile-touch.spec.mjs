import { devices, expect, test } from '@playwright/test';

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

const owner = { id: 1, username: 'Mobile Owner', publicId: 'mobile_owner' };
const peer = { id: 2, username: 'Mobile Peer', publicId: 'mobile_peer' };
const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
const textMessage = { id: 10, chatId: 7, sender: peer, text: 'Mobile synthetic message', attachments: [] };

for (const deviceName of ['iPhone 13', 'Pixel 7']) {
  test.describe(deviceName, () => {
    const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices[deviceName];
    test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });

    test('composer follows a shifted visual viewport and restores after keyboard closes', async ({ page }) => {
      await page.addInitScript(user => {
        localStorage.setItem('user', JSON.stringify(user));
        localStorage.setItem('authToken', 'synthetic-mobile-session');
      }, owner);
      await page.route('**/api/**', async route => {
        const path = new URL(route.request().url()).pathname;
        if (!path.startsWith('/api/')) return route.continue();
        const data = path === '/api/users/1/profile' ? owner : path === '/api/users/2/public-profile' ? peer
          : path === '/api/chats/user/1' ? [chat] : path === '/api/chats/7' ? chat
          : path === '/api/chats/7/messages/page' ? { items: [textMessage], hasMore: false, historyRevision: 1 } : {};
        await route.fulfill({ json: data });
      });
      await page.goto('/chats');
      await page.getByRole('link', { name: /Mobile Peer/ }).tap();
      const input = page.getByRole('textbox', { name: 'Сообщение', exact: true });
      await input.focus();
      await page.evaluate(() => {
        const vv = window.visualViewport;
        window.__originalViewportHeight = vv.height;
        Object.defineProperty(vv, 'height', { configurable: true, value: vv.height - 300 });
        Object.defineProperty(vv, 'offsetTop', { configurable: true, value: 24 });
        vv.dispatchEvent(new Event('resize'));
      });
      const shell = page.locator('.penx-keyboard-open');
      await expect(shell).toHaveCount(1);
      const shellBox = await shell.boundingBox();
      const composerBox = await page.locator('.penx-chat-composer').boundingBox();
      expect(Math.abs(shellBox.y - 24)).toBeLessThan(2);
      expect(Math.abs(composerBox.y + composerBox.height - (shellBox.y + shellBox.height))).toBeLessThan(2);
      await page.evaluate(() => {
        const vv = window.visualViewport;
        Object.defineProperty(vv, 'height', { configurable: true, value: window.__originalViewportHeight });
        Object.defineProperty(vv, 'offsetTop', { configurable: true, value: 0 });
        vv.dispatchEvent(new Event('scroll'));
      });
      await expect(shell).toHaveCount(0);
      expect((await input.boundingBox()).y).toBeGreaterThan(composerBox.y);
    });

    test('touch navigation, long-press actions, profile materials, media drafts and keyboard-safe composer', async ({ page, context, baseURL }) => {
      await page.addInitScript(user => {
        localStorage.setItem('user', JSON.stringify(user));
        localStorage.setItem('authToken', 'synthetic-mobile-session');
      }, owner);

      const uploads = [];
      let emptyMaterials = false;
      let historyRevision = 1;
      await page.route('**/api/**', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (!url.pathname.startsWith('/api/')) return route.continue();
        let data = {};
        if (url.pathname === '/api/chats/7/attachments') {
          uploads.push(request.postDataBuffer());
          data = { id: 30 + uploads.length, chatId: 7, sender: owner, text: null, attachments: [] };
        }
        if (url.pathname === '/api/chats/user/1') data = [chat];
        if (url.pathname === '/api/chats/7') data = chat;
        if (url.pathname === '/api/chats/7/messages/page') {
          const category = url.searchParams.get('category');
          if (emptyMaterials) {
            data = { items: [], hasMore: false, historyRevision, nextBefore: null, clearedThroughMessageId: 0, recipientReadThrough: 0 };
            await route.fulfill({ json: data });
            return;
          }
          const material = (attachmentType, fileName, attachmentId = 20) => ({
            ...textMessage,
            id: ({ media: 11, files: 12, audio: 13 }[category] || 14),
            text: category === 'links' ? 'https://media.example.test/reference' : '',
            attachments: attachmentType ? [{ id: attachmentId, fileName, attachmentType, contentType: 'application/octet-stream', url: '/api/chats/files/synthetic.enc' }] : [],
          });
          const items = category === 'media' ? [material('IMAGE', 'photo.jpg'), { ...material('VIDEO', 'clip.mp4', 21), id: 15 }]
            : category === 'files' ? [material('FILE', 'document.pdf')]
              : category === 'audio' ? [material('AUDIO', 'voice.webm')]
                : category === 'links' ? [material()]
                  : [textMessage];
          data = { items, hasMore: false, historyRevision, nextBefore: 10, clearedThroughMessageId: 0, recipientReadThrough: 0 };
        }
        if (url.pathname === '/api/users/2/public-profile') data = peer;
        if (url.pathname === '/api/users/1/profile') data = owner;
        if (url.pathname === '/api/presence/batch') data = { 2: true };
        await route.fulfill({ json: data });
      });

      await page.goto('/chats');
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
      expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
      const navigation = page.getByRole('navigation', { name: 'Основные разделы' });
      await expect(navigation.getByRole('button', { name: 'Чаты' })).toBeVisible();
      const peerChat = page.getByRole('link', { name: /Mobile Peer/ });
      await peerChat.tap();
      await expect(page).toHaveURL(/\/chats\/7$/);
      await expect(page.getByText('Mobile synthetic message', { exact: true })).toBeVisible();

      const row = page.locator('[data-message-id="10"]');
      await row.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 90, clientY: 180 });
      await page.waitForTimeout(520);
      await row.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 90, clientY: 180 });
      const menu = page.getByRole('dialog', { name: 'Действия с сообщением', exact: true });
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('button', { name: 'Ответить' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();

      await page.getByRole('button', { name: /Mobile Peer/ }).tap();
      await expect(page.getByRole('button', { name: 'Закрыть информацию' })).toBeVisible();
      for (const label of ['Медиа', 'Файлы', 'Ссылки', 'Голос']) {
        const tab = page.getByRole('button', { name: label, exact: true });
        await expect(tab).toBeVisible();
        await tab.tap();
        await expect(tab).toHaveAttribute('aria-pressed', 'true');
      }
      await page.getByRole('button', { name: 'Медиа', exact: true }).tap();
      await expect(page.getByText('Загрузить photo.jpg', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Файлы', exact: true }).tap();
      await expect(page.getByText('Загрузить document.pdf', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Ссылки', exact: true }).tap();
      await expect(page.getByRole('link', { name: 'https://media.example.test/reference' })).toBeVisible();
      await page.getByRole('button', { name: 'Голос', exact: true }).tap();
      await expect(page.getByText('Загрузить voice.webm', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      const profileHistoryPoll = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === '/api/chats/7/messages/page' && url.searchParams.has('after');
      });
      await page.getByRole('button', { name: 'Mobile Peer', exact: true }).tap();
      await expect(page).toHaveURL(/\/users\/2$/);
      await profileHistoryPoll;
      for (const label of ['Медиа', 'Файлы', 'Ссылки', 'Голос']) {
        const tab = page.getByRole('button', { name: label, exact: true });
        await expect(tab).toBeVisible();
        await tab.tap();
      }
      await page.getByRole('button', { name: 'Медиа', exact: true }).tap();
      await expect(page.getByText('Загрузить photo.jpg', { exact: true })).toBeVisible();
      await expect(page.getByText('Загрузить clip.mp4', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Файлы', exact: true }).tap();
      await expect(page.getByText('Загрузить document.pdf', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Ссылки', exact: true }).tap();
      await expect(page.getByRole('link', { name: 'https://media.example.test/reference' })).toBeVisible();
      await page.getByRole('button', { name: 'Голос', exact: true }).tap();
      await expect(page.getByText('Загрузить voice.webm', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      // A peer may edit/delete a message or change forwarded-author visibility
      // while this separate profile route remains open. The route must poll the
      // shared history query and discard materials from the old revision.
      await page.getByRole('button', { name: 'Файлы', exact: true }).tap();
      historyRevision = 2;
      emptyMaterials = true;
      const historyPoll = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === '/api/chats/7/messages/page' && url.searchParams.has('after');
      });
      const changedMaterials = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === '/api/chats/7/messages/page' && url.searchParams.get('category') === 'files';
      });
      await historyPoll;
      await changedMaterials;
      await expect(page.getByText('Пока ничего нет', { exact: true })).toBeVisible({ timeout: 15000 });
      await expect(page.getByText('Загрузить document.pdf', { exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Назад' }).tap();
      await expect(page).toHaveURL(/\/chats\/7$/);

      const composer = page.getByRole('textbox', { name: 'Сообщение' });
      await context.grantPermissions(['microphone', 'camera'], { origin: new URL(baseURL).origin });
      await page.getByRole('button', { name: 'Записать голосовое', exact: true }).tap();
      await expect(page.getByRole('button', { name: 'Остановить запись', exact: true })).toBeVisible();
      await page.waitForTimeout(1200);
      await page.getByRole('button', { name: 'Остановить запись', exact: true }).tap();
      await expect(page.getByRole('button', { name: 'Отправить запись', exact: true })).toBeVisible();
      expect(uploads).toHaveLength(0);
      await page.getByRole('button', { name: 'Отправить запись', exact: true }).tap();
      await expect.poll(() => uploads.length).toBe(1);
      expect(uploads[0].toString('latin1')).toContain('filename="voice-message.webm"');

      await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
      const liveVideo = page.locator('.penx-recording video');
      await expect.poll(() => liveVideo.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
      await page.waitForTimeout(1200);
      await page.getByRole('button', { name: 'Пауза записи', exact: true }).tap();
      await expect(page.locator('.penx-recording-draft video')).toBeVisible();
      expect(uploads).toHaveLength(1);
      await page.getByRole('button', { name: 'Отправить запись', exact: true }).tap();
      await expect.poll(() => uploads.length).toBe(2);
      expect(uploads[1].toString('latin1')).toContain('filename="round-video.webm"');

      await composer.tap();
      await page.evaluate(() => {
        Object.defineProperty(window.visualViewport, 'height', { value: 480, configurable: true });
        window.visualViewport.dispatchEvent(new Event('resize'));
      });
      const bounds = await composer.boundingBox();
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(480);
      expect(Number.parseFloat(await composer.evaluate(el => getComputedStyle(el).paddingBottom))).toBeGreaterThan(0);

      emptyMaterials = true;
      await page.reload();
      await page.getByRole('button', { name: /Mobile Peer/ }).tap();
      await page.getByRole('button', { name: 'Голос', exact: true }).tap();
      await expect(page.getByText('Пока ничего нет', { exact: true })).toBeVisible();
    });
  });
}
