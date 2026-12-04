import { devices, expect, test } from '@playwright/test';

for (const device of ['iPhone 13', 'Pixel 7', 'desktop']) {
  test.describe(device, () => {
    const settings = device === 'desktop' ? { viewport: { width: 1440, height: 900 } } : (() => {
      const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices[device];
      return { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor };
    })();
    test.use(settings);
    test('round player uses inline controls, pauses, seeks and switches videos', async ({ page, context, baseURL }) => {
      test.setTimeout(60000);
      await context.grantPermissions(['microphone', 'camera'], { origin: new URL(baseURL).origin });
      await page.goto('/');
      const fixture = await page.evaluate(async () => {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        const recorder = new MediaRecorder(stream);
        const chunks = [];
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        const done = new Promise(resolve => recorder.onstop = async () => {
          stream.getTracks().forEach(track => track.stop());
          resolve({ bytes: Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer())), type: recorder.mimeType });
        });
        recorder.start(); await new Promise(resolve => setTimeout(resolve, 2200)); recorder.stop(); return done;
      });
      const owner = { id: 1, username: 'Owner' }, peer = { id: 2, username: 'Peer', publicId: 'peer' };
      const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
      const messages = [1, 2].map(id => ({ id, chatId: 7, sender: peer, text: '', createdAt: '2026-11-21T12:00:00Z', attachments: [{ id, fileName: 'round-video.webm', contentType: fixture.type, fileSize: fixture.bytes.length, attachmentType: 'VIDEO', url: `/api/chats/files/${id}.enc`, mediaDurationSeconds: 2 }] }));
      await page.addInitScript(user => { localStorage.setItem('user', JSON.stringify(user)); localStorage.setItem('authToken', 'synthetic-player'); }, owner);
      await page.route('**/api/**', async route => {
        const url = new URL(route.request().url()); if (!url.pathname.startsWith('/api/')) return route.continue();
        if (url.pathname.startsWith('/api/chats/files/')) return route.fulfill({ body: Buffer.from(fixture.bytes), contentType: fixture.type });
        const data = url.pathname === '/api/chats/user/1' ? [chat] : url.pathname === '/api/chats/7' ? chat : url.pathname.endsWith('/messages/page') ? { items: messages, hasMore: false, historyRevision: 1 } : {};
        return route.fulfill({ json: data });
      });
      await page.goto('/chats/7');
      const first = page.locator('[data-message-id="1"]'), second = page.locator('[data-message-id="2"]');
      await first.getByRole('button', { name: 'Загрузить видеосообщение' }).click();
      await expect(first.locator('video')).toBeVisible();
      await expect(first.locator('video')).not.toHaveAttribute('controls', '');
      await first.getByRole('button', { name: 'Воспроизвести видеосообщение' }).click();
      await expect(page.getByText('Видеосообщение', { exact: true })).toBeVisible();
      const speed = page.getByRole('button', { name: 'Скорость воспроизведения' });
      await expect(speed).toBeVisible();
      await speed.click();
      await page.locator('.penx-round-toolbar').getByRole('button', { name: 'Пауза видеосообщения' }).click();
      await expect(first.getByRole('slider', { name: 'Позиция видеосообщения' })).toBeVisible();
      await first.getByRole('slider', { name: 'Позиция видеосообщения' }).focus();
      await page.keyboard.press('ArrowRight');
      await first.getByRole('button', { name: 'Выключить звук' }).click();
      await expect(first.getByRole('button', { name: 'Включить звук' })).toBeVisible();
      expect(await first.locator('video').evaluate(video => video.muted)).toBe(true);
      const slider = first.getByRole('slider', { name: 'Позиция видеосообщения' });
      const ring = await slider.boundingBox();
      await page.mouse.move(ring.x + ring.width / 2, ring.y + 2);
      await page.mouse.down();
      await page.mouse.move(ring.x + ring.width - 2, ring.y + ring.height / 2);
      await page.mouse.up();
      await expect.poll(() => first.locator('video').evaluate(video => video.currentTime)).toBeGreaterThan(0.2);
      await second.getByRole('button', { name: 'Загрузить видеосообщение' }).click();
      await second.getByRole('button', { name: 'Воспроизвести видеосообщение' }).click();
      await expect(page.locator('.penx-round-toolbar').getByRole('button', { name: 'Пауза видеосообщения' })).toBeVisible();
      await page.getByRole('button', { name: 'Закрыть видеосообщение' }).click();
      await expect(page.getByText('Видеосообщение', { exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.scrollingElement.scrollTop)).toBe(0);
    });
  });
}
