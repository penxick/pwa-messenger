import { devices, expect, test } from '@playwright/test';

for (const name of ['iPhone 13', 'Pixel 7']) {
  test.describe(name, () => {
    const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices[name];
    test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });

    test('keyboard resizes only chat history while typing and sending', async ({ page }) => {
      const owner = { id: 1, username: 'Keyboard Owner' };
      const peer = { id: 2, username: 'Keyboard Peer', publicId: 'keyboard_peer' };
      const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
      const items = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, chatId: 7, sender: peer,
        text: `Synthetic history ${i}`, attachments: [], createdAt: '2026-11-20T12:00:00Z' }));
      const sends = [];
      await page.addInitScript(user => {
        localStorage.setItem('user', JSON.stringify(user));
        localStorage.setItem('authToken', 'synthetic-keyboard-session');
      }, owner);
      await page.route('**/api/**', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (!url.pathname.startsWith('/api/')) return route.continue();
        let data = {};
        if (url.pathname === '/api/chats/user/1') data = [chat];
        if (url.pathname === '/api/chats/7') data = chat;
        if (url.pathname === '/api/chats/7/messages/page') data = { items: url.searchParams.has('after') ? [] : items, hasMore: false, historyRevision: 1 };
        if (url.pathname === '/api/chats/messages') {
          const payload = request.postDataJSON(); sends.push(payload);
          data = { id: 61, chatId: 7, sender: owner, text: payload.text, attachments: [], createdAt: '2026-11-20T12:01:00Z' };
        }
        await route.fulfill({ json: data });
      });
      await page.goto('/chats/7');
      const header = page.getByRole('button', { name: /Keyboard Peer/ });
      const input = page.getByRole('textbox', { name: 'Сообщение' });
      await expect(header).toBeVisible();
      await expect(page.getByText('Synthetic history 59', { exact: true })).toBeVisible();
      const originalHeader = await header.boundingBox();
      const initialInput = await input.boundingBox();
      await input.focus();
      await page.evaluate(() => {
        const vv = window.visualViewport;
        window.__keyboardHeight = vv.height;
        Object.defineProperty(vv, 'height', { configurable: true, value: vv.height - 300 });
        Object.defineProperty(vv, 'offsetTop', { configurable: true, value: 0 });
        Object.defineProperty(vv, 'pageTop', { configurable: true, value: 0 });
        vv.dispatchEvent(new Event('resize'));
      });
      const openedHeader = await header.boundingBox();
      const openedInput = await input.boundingBox();
      expect(Math.abs(openedHeader.y - originalHeader.y)).toBeLessThan(2);
      expect(openedInput.y + openedInput.height).toBeLessThanOrEqual(viewport.height - 300);
      expect(viewport.height - 300 - openedInput.y - openedInput.height).toBeLessThan(32);
      expect(await page.evaluate(() => document.scrollingElement.scrollTop)).toBe(0);
      await page.evaluate(() => { document.scrollingElement.scrollTop = 120; });
      expect(await page.evaluate(() => document.scrollingElement.scrollTop)).toBe(0);
      await expect.poll(async () => {
        const last = await page.getByText('Synthetic history 59', { exact: true }).boundingBox();
        const composer = await input.boundingBox();
        return Boolean(last && composer && last.y >= openedHeader.y + openedHeader.height && last.y + last.height <= composer.y);
      }).toBe(true);
      await input.fill('Keyboard message');
      await page.getByRole('button', { name: 'Отправить', exact: true }).tap();
      await expect.poll(() => sends.length).toBe(1);
      expect(sends[0].text).toBe('Keyboard message');
      await expect(page.getByText('Keyboard message', { exact: true })).toBeVisible();
      await page.evaluate(() => {
        const vv = window.visualViewport;
        Object.defineProperty(vv, 'offsetTop', { configurable: true, value: 24 });
        Object.defineProperty(vv, 'pageTop', { configurable: true, value: 24 });
        vv.dispatchEvent(new Event('scroll'));
      });
      await expect.poll(async () => Math.abs((await header.boundingBox()).y - originalHeader.y - 24)).toBeLessThan(2);
      expect(await page.evaluate(() => document.scrollingElement.scrollTop)).toBe(0);
      await page.evaluate(() => {
        const vv = window.visualViewport;
        Object.defineProperty(vv, 'height', { configurable: true, value: window.__keyboardHeight });
        Object.defineProperty(vv, 'offsetTop', { configurable: true, value: 0 });
        Object.defineProperty(vv, 'pageTop', { configurable: true, value: 0 });
        vv.dispatchEvent(new Event('resize'));
      });
      await expect.poll(async () => Math.abs((await header.boundingBox()).y - originalHeader.y)).toBeLessThan(2);
      expect(Math.abs((await input.boundingBox()).y - initialInput.y)).toBeLessThan(2);
      expect(await page.evaluate(() => document.scrollingElement.scrollTop)).toBe(0);
    });
  });
}
