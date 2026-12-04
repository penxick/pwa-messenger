import { test, expect, devices } from '@playwright/test';

const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices['iPhone 13'];
const { defaultBrowserType: unusedBrowser, ...android } = devices['Pixel 7'];
void unusedBrowser;
for (const [name, settings] of [['mobile', { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor }], ['android', android], ['desktop', { viewport: { width: 1440, height: 900 } }]]) {
  test.describe(name, () => {
    test.use(settings);
    test('scroll down control preserves reading position and follows new messages only at bottom', async ({ page }) => {
      const owner = { id: 1, username: 'Scroll Owner' };
      const peer = { id: 2, username: 'Scroll Peer', publicId: 'scroll_peer' };
      const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
      const messages = Array.from({ length: 70 }, (_, i) => ({ id: i + 1, chatId: 7, sender: peer,
        text: `History ${i}`, attachments: [], createdAt: '2026-11-20T12:00:00Z' }));
      await page.addInitScript(user => { localStorage.setItem('user', JSON.stringify(user)); localStorage.setItem('authToken', 'synthetic-scroll'); }, owner);
      await page.route('**/api/**', async route => {
        const u = new URL(route.request().url());
        if (!u.pathname.startsWith('/api/')) return route.continue();
        let data = {};
        if (u.pathname === '/api/chats/user/1') data = [chat];
        if (u.pathname === '/api/chats/7') data = chat;
        if (u.pathname === '/api/chats/7/messages/page') data = { items: u.searchParams.has('after') ? [] : messages, hasMore: false, historyRevision: 1 };
        await route.fulfill({ json: data });
      });
      await page.goto('/chats/7');
      const box = page.locator('.penx-chat-history-frame > div').first();
      const jump = page.getByRole('button', { name: 'К последним сообщениям' });
      await expect(page.getByText('History 69', { exact: true })).toBeVisible();
      await expect(jump).toHaveCount(0);
      const beforeFrame = await box.boundingBox();
      const composer = page.getByRole('textbox', { name: 'Сообщение' });
      const beforeComposer = await composer.boundingBox();
      await box.evaluate(element => { element.scrollTop = 100; });
      await expect(jump).toBeVisible();
      const afterFrame = await box.boundingBox();
      const afterComposer = await composer.boundingBox();
      const button = await jump.boundingBox();
      expect(Math.abs(afterFrame.height - beforeFrame.height)).toBeLessThan(1);
      expect(Math.abs(afterComposer.y - beforeComposer.y)).toBeLessThan(1);
      expect(button.y + button.height).toBeLessThanOrEqual(afterFrame.y + afterFrame.height);
      const before = await box.evaluate(element => element.scrollTop);
      await page.evaluate(async peerValue => {
        const { queryClient, accountKey } = await import('/src/api/queryClient.js');
        queryClient.setQueryData(accountKey(1, 'history', 7), data => ({ ...data,
          items: [...data.items, { id: 71, chatId: 7, sender: peerValue, text: 'Incoming', attachments: [], createdAt: '2026-11-20T12:01:00Z' }] }));
      }, peer);
      await expect(page.getByText('Incoming', { exact: true })).toHaveCount(1);
      expect(Math.abs(await box.evaluate(element => element.scrollTop) - before)).toBeLessThan(3);
      await expect(jump).toBeVisible();
      if (name !== 'desktop') {
        await page.getByRole('textbox', { name: 'Сообщение' }).focus();
        await page.evaluate(() => { const vv = window.visualViewport; Object.defineProperty(vv, 'height', { configurable: true, value: vv.height - 250 }); vv.dispatchEvent(new Event('resize')); });
        await expect(jump).toBeVisible();
      }
      await jump.click();
      await expect(jump).toHaveCount(0);
      await expect.poll(() => box.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThanOrEqual(8);
      await page.evaluate(async peerValue => {
        const { queryClient, accountKey } = await import('/src/api/queryClient.js');
        queryClient.setQueryData(accountKey(1, 'history', 7), data => ({ ...data,
          items: [...data.items, { id: 72, chatId: 7, sender: peerValue, text: 'Incoming at bottom', attachments: [], createdAt: '2026-11-20T12:02:00Z' }] }));
      }, peer);
      await expect(page.getByText('Incoming at bottom', { exact: true })).toBeVisible();
      await expect.poll(() => box.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThanOrEqual(8);
      await expect(jump).toHaveCount(0);
      expect(await page.evaluate(() => document.scrollingElement.scrollTop)).toBe(0);
    });
  });
}
