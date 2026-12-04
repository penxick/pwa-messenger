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

    test('all six privacy settings save audiences and both exception lists', async ({ page }) => {
      const owner = { id: 1, username: 'Privacy Owner', publicId: 'privacy_owner' };
      const allowed = { id: 3, username: 'Allowed Person', publicId: 'privacy_allowed' };
      const denied = { id: 4, username: 'Denied Person', publicId: 'privacy_denied' };
      const fields = [
        ['presence', 'Последнее посещение'], ['email', 'Электронная почта'],
        ['birthday', 'День рождения'], ['forward', 'Пересылка сообщений'],
        ['avatar', 'Фотография профиля'], ['bio', 'О себе'],
      ];
      const rules = Object.fromEntries(fields.map(([field]) => [field, { audience: 'EVERYONE', allow: [], deny: [] }]));
      const saved = [];
      await page.addInitScript(user => {
        localStorage.setItem('user', JSON.stringify(user));
        localStorage.setItem('authToken', 'synthetic-privacy-matrix');
      }, owner);
      await page.route('**/api/**', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (!url.pathname.startsWith('/api/')) return route.continue();
        let data = {};
        if (url.pathname === '/api/users/me/privacy' && request.method() === 'GET') data = rules;
        if (url.pathname.startsWith('/api/users/me/privacy/') && request.method() === 'PUT') {
          const field = url.pathname.split('/').at(-1);
          rules[field] = request.postDataJSON();
          saved.push(field);
          data = rules[field];
        }
        if (url.pathname === '/api/users/search') {
          data = url.searchParams.get('query') === 'privacy_allowed' ? [allowed] : [denied];
        }
        if (url.pathname === '/api/users/1/profile') data = owner;
        await route.fulfill({ json: data });
      });

      const activate = locator => devices[name].hasTouch ? locator.tap() : locator.click();
      await page.goto('/settings');
      await activate(page.getByRole('button', { name: 'Конфиденциальность' }));
      for (const [index, [field, label]] of fields.entries()) {
        await activate(page.getByRole('button', { name: new RegExp(label) }));
        await expect(page.getByRole('radio', { name: 'Контакты' })).toHaveCount(0);
        const audience = ['Все', 'Никто'][index % 2];
        await page.getByRole('radio', { name: audience }).check();
        await activate(page.getByRole('button', { name: /Всегда разрешать/ }));
        await page.getByRole('textbox', { name: 'Найти по @publicId' }).fill('privacy_allowed');
        await activate(page.getByRole('button', { name: 'Найти' }));
        await activate(page.getByRole('button', { name: /Allowed Person/ }));
        await activate(page.getByRole('button', { name: /Никогда не разрешать/ }));
        await page.getByRole('textbox', { name: 'Найти по @publicId' }).fill('privacy_denied');
        await activate(page.getByRole('button', { name: 'Найти' }));
        await activate(page.getByRole('button', { name: /Denied Person/ }));
        await activate(page.getByRole('button', { name: 'Сохранить' }));
        await expect(page.getByRole('button', { name: new RegExp(`${label} ${audience}`) })).toBeVisible();
        expect(rules[field]).toEqual({
          audience: ['EVERYONE', 'NOBODY'][index % 2], allow: [3], deny: [4],
        });
      }
      expect(saved).toEqual(fields.map(([field]) => field));
    });

    test('legacy CONTACTS privacy settings display and save as NOBODY with exceptions intact', async ({ page }) => {
      const owner = { id: 1, username: 'Privacy Owner', publicId: 'privacy_owner' };
      const fields = ['presence', 'email', 'birthday', 'forward', 'avatar', 'bio'];
      const rules = Object.fromEntries(fields.map(field => [field, { audience: 'EVERYONE', allow: [], deny: [] }]));
      rules.birthday = { audience: 'CONTACTS', allow: [3], deny: [4] };
      const writes = [];
      await page.addInitScript(user => {
        localStorage.setItem('user', JSON.stringify(user));
        localStorage.setItem('authToken', 'synthetic-legacy-privacy');
      }, owner);
      await page.route('**/api/**', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (!url.pathname.startsWith('/api/')) return route.continue();
        let data = {};
        if (url.pathname === '/api/users/me/privacy' && request.method() === 'GET') data = rules;
        if (url.pathname === '/api/users/me/privacy/birthday' && request.method() === 'PUT') {
          data = request.postDataJSON();
          writes.push(data);
        }
        if (url.pathname === '/api/users/1/profile') data = owner;
        await route.fulfill({ json: data });
      });

      await page.goto('/settings');
      await page.getByRole('button', { name: 'Конфиденциальность' }).click();
      await expect(page.getByRole('button', { name: /День рождения Никто/ })).toBeVisible();
      await page.getByRole('button', { name: /День рождения Никто/ }).click();
      await expect(page.getByRole('radio', { name: 'Никто' })).toBeChecked();
      await expect(page.getByRole('radio', { name: 'Контакты' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Сохранить' }).click();

      expect(writes).toEqual([{ audience: 'NOBODY', allow: [3], deny: [4] }]);
    });
  });
}
