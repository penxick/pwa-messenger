import { devices, expect, test } from '@playwright/test';

const account = { id: 1, username: 'Проверка', publicId: 'penx_check' };
const peer = { id: 2, username: 'Собеседник', publicId: 'penx_peer' };

for (const name of ['Desktop Chrome', 'iPhone 13', 'Pixel 7']) {
  test.describe(name, () => {
    const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices[name];
    test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });
    test('updates a privacy audience and exception, shows voice preview, fits the viewport', async ({ page }, info) => {
      const rules = Object.fromEntries(['presence','email','birthday','forward','avatar','bio']
        .map(field => [field, { audience: 'EVERYONE', allow: [], deny: [] }]));
      await page.addInitScript(user => {
        localStorage.setItem('user', JSON.stringify(user));
        localStorage.setItem('authToken', 'synthetic-redesign-token');
      }, account);
      await page.route('**/api/**', async route => {
        const url = new URL(route.request().url());
        if (!url.pathname.startsWith('/api/')) return route.continue();
        let data = {};
        if (url.pathname === '/api/users/me/privacy') data = rules;
        if (url.pathname === '/api/users/me/privacy/email') data = rules.email = route.request().postDataJSON();
        if (url.pathname === '/api/users/search') data = [peer];
        if (url.pathname === '/api/users/1/profile') data = account;
        if (url.pathname === '/api/chats/user/1') data = [{
          chatId: 7, otherUser: peer, lastMessageAt: '2026-11-20T19:19:00Z',
          lastMessageId: 5, lastMessageType: 'ATTACHMENT', lastAttachmentType: 'AUDIO',
        }];
        await route.fulfill({ json: data });
      });
      await page.goto('/chats');
      await expect(page.getByText('Голосовое сообщение', { exact: true })).toBeVisible();
      const nav = page.getByRole('navigation', { name: 'Основные разделы' });
      const settings = nav.getByRole('button', { name: 'Настройки' });
      if (devices[name].hasTouch) await settings.tap(); else await settings.click();
      await page.getByRole('button', { name: 'Конфиденциальность' }).click();
      await page.getByRole('button', { name: /Электронная почта/ }).click();
      await page.getByRole('radio', { name: 'Никто' }).check();
      await page.getByRole('button', { name: /Никогда не разрешать/ }).click();
      await page.getByRole('textbox', { name: /Найти/ }).fill('penx_peer');
      await page.getByRole('button', { name: 'Найти' }).click();
      await page.getByRole('button', { name: /Собеседник/ }).click();
      await page.screenshot({ path: info.outputPath('privacy.png') });
      await page.getByRole('button', { name: 'Сохранить' }).click();
      await expect(page.getByRole('button', { name: /Электронная почта Никто/ })).toBeVisible();
      expect(rules.email).toEqual({ audience: 'NOBODY', allow: [], deny: [2] });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  });
}
