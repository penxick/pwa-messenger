import { devices, expect, test } from '@playwright/test';

for (const name of ['iPhone 13', 'Pixel 7']) {
  test.describe(name, () => {
    const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices[name];
    test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });
    test('chat list retains full mobile width after returning from a conversation', async ({ page }) => {
      const owner = { id: 1, username: 'Mobile Owner' };
      const peer = { id: 2, username: 'Width Peer', publicId: 'width_peer' };
      const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
      await page.addInitScript(user => {
        localStorage.setItem('user', JSON.stringify(user));
        localStorage.setItem('authToken', 'synthetic-width-session');
      }, owner);
      await page.route('**/api/**', async route => {
        const path = new URL(route.request().url()).pathname;
        if (!path.startsWith('/api/')) return route.continue();
        const data = path === '/api/chats/user/1' ? [chat] : path === '/api/chats/7' ? chat
          : path === '/api/users/1/profile' ? owner : path === '/api/chats/7/messages/page'
            ? { items: [], hasMore: false, historyRevision: 1 } : {};
        await route.fulfill({ json: data });
      });
      await page.goto('/chats');
      const row = page.getByRole('link', { name: /Width Peer/ });
      await expect(row).toBeVisible();
      const initial = await row.boundingBox();
      expect(initial.width).toBeGreaterThan(viewport.width * 0.85);
      await row.tap();
      await expect(page.getByRole('textbox', { name: 'Сообщение' })).toBeVisible();
      await page.getByRole('button', { name: '←', exact: true }).tap();
      await expect(row).toBeVisible();
      const returned = await row.boundingBox();
      expect(returned.width).toBeGreaterThan(viewport.width * 0.85);
      expect(Math.abs(returned.width - initial.width)).toBeLessThan(2);
      await expect(page.getByRole('textbox', { name: 'Сообщение' })).toHaveCount(0);
      expect(await page.evaluate(() => document.scrollingElement.scrollTop)).toBe(0);
    });
  });
}
