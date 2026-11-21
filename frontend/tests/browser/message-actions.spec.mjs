import { test, expect } from '@playwright/test';

const peer = { id: 2, username: 'Синтетический собеседник' };
const owner = { id: 1, username: 'Синтетический владелец' };

test('message menu order, multi-selection and delete-for-everyone confirmation', async ({ page }) => {
  let historyRevision = 0;
  let items = [1, 2].map(id => ({
    id, chatId: 7, sender: id === 1 ? owner : peer, text: 'Синтетическое сообщение ' + id,
    createdAt: '2026-11-20T12:00:00Z', attachments: [], version: 0,
  }));
  const actions = [];
  await page.addInitScript(user => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-message-actions-session');
  }, owner);
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    let data = {};
    const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
    if (url.pathname === '/api/chats/user/1') data = [chat];
    if (url.pathname === '/api/chats/7') data = chat;
    if (url.pathname === '/api/chats/7/messages/page') {
      data = { items: url.searchParams.has('after') ? [] : items, hasMore: false, historyRevision };
    }
    if (url.pathname === '/api/chats/7/messages/delete') {
      const action = route.request().postDataJSON();
      actions.push(action);
      items = items.filter(item => !action.ids.includes(item.id));
      historyRevision += 1;
      data = { ok: true };
    }
    await route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
  await expect(page.locator('[data-message-id]')).toHaveCount(2);
  const first = page.locator('[data-message-id="1"]');
  await first.getByText('Синтетическое сообщение 1').click({ button: 'right' });
  const menu = page.getByRole('dialog', { name: 'Действия с сообщением' });
  await expect(menu.getByRole('button')).toHaveText([
    'Ответить', 'Изменить', 'Копировать текст', 'Закрепить', 'Переслать', 'Выбрать', 'Удалить',
  ]);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  const bubble = first.getByText('Синтетическое сообщение 1');
  await bubble.dispatchEvent('pointerdown', { pointerType: 'touch', clientX: 20, clientY: 20 });
  await expect(menu).toBeVisible();
  await bubble.dispatchEvent('pointerup', { pointerType: 'touch', clientX: 20, clientY: 20 });
  await menu.getByRole('button', { name: 'Выбрать' }).click();
  await page.locator('[data-message-id="2"]').getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Удалить', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Удалить 2 сообщения' });
  const both = dialog.getByRole('checkbox', { name: /Также удалить для/ });
  await expect(both).not.toBeChecked();
  await both.check();
  await dialog.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(first).toHaveCount(0);
  expect(actions).toEqual([{ ids: [1, 2], forEveryone: true }]);
});

test('forward options preserve the composer and send the selected privacy setting', async ({ page }) => {
  const received = [];
  const chats = [
    { chatId: 7, otherUser: peer },
    { chatId: 8, otherUser: { id: 3, username: 'Первый адресат' } },
    { chatId: 9, otherUser: { id: 4, username: 'Второй адресат' } },
  ];
  const source = {
    id: 20, chatId: 7, sender: peer, text: 'Текст для пересылки', forwarded: true,
    forwardedAuthorName: 'Первоначальный автор', attachments: [], createdAt: '2026-11-20T12:00:00Z',
  };
  await page.addInitScript(user => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-message-actions-session');
  }, owner);
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    let data = {};
    if (url.pathname === '/api/chats/user/1') data = chats;
    if (url.pathname === '/api/chats/7') data = chats[0];
    if (url.pathname === '/api/chats/7/messages/page') data = {
      items: url.searchParams.has('after') ? [] : [source], hasMore: false, historyRevision: 0,
    };
    if (url.pathname === '/api/chats/7/messages/forward') {
      received.push(route.request().postDataJSON());
      data = [];
    }
    await route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
  await expect(page.getByText('Переслано от Первоначальный автор')).toBeVisible();
  const composer = page.getByPlaceholder('Сообщение', { exact: true });
  await composer.fill('Сохранённый черновик');
  await page.getByText('Текст для пересылки', { exact: true }).click({ button: 'right' });
  await page.getByRole('dialog').getByRole('button', { name: 'Переслать' }).click();
  await page.getByRole('radio', { name: 'Первый адресат' }).check();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  const preview = page.getByRole('button', { name: 'Настройки пересылки' });
  await expect(preview).toContainText('Первоначальный автор');
  await preview.click({ button: 'right' });
  const options = page.getByRole('dialog', { name: 'Настройки пересылки' });
  await options.getByRole('button', { name: 'Скрыть имя отправителя' }).click();
  await expect(options.getByText('Первоначальный автор')).toHaveCount(0);
  await options.getByRole('button', { name: 'Изменить получателя' }).click();
  await page.getByRole('radio', { name: 'Второй адресат' }).check();
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await expect(preview).toContainText('Второй адресат');
  await preview.click();
  await expect(options.getByRole('button', { name: 'Показать имя отправителя' })).toBeVisible();
  await options.getByRole('button', { name: 'Применить изменения' }).click();
  expect(received).toEqual([]);
  await page.getByRole('button', { name: 'Отправить пересылку' }).click();
  await expect(preview).toHaveCount(0);
  await expect(composer).toHaveValue('Сохранённый черновик');
  expect(received).toEqual([{ destinationChatId: 9, ids: [20], hideAuthor: true, clientRequestId: expect.any(String) }]);
});

for (const hasTouch of [false, true]) {
  test.describe(hasTouch ? 'touch author attribution' : 'desktop author attribution', () => {
    test.use({ hasTouch, viewport: hasTouch ? { width: 390, height: 844 } : { width: 1280, height: 800 } });
    test('opens the original author’s private chat and preserves privacy after reload', async ({ page }) => {
      const openRequests = [];
      const profileRequests = [];
      const items = [
        { id: 31, forwardedAuthorId: 33, forwardedAuthorName: 'Открытый автор' },
        { id: 32, forwardedAuthorId: null, forwardedAuthorName: 'Устаревший автор' },
        { id: 33, forwardedAuthorId: null, forwardedAuthorName: null },
        { id: 34, forwardedAuthorId: 1, forwardedAuthorName: 'Мой автор' },
      ].map(message => ({
        ...message, chatId: 7, sender: peer, forwarded: true,
        text: 'Пересланный текст ' + message.id, attachments: [], createdAt: '2026-11-20T12:00:00Z',
      }));
      await page.addInitScript(user => {
        localStorage.setItem('user', JSON.stringify(user));
        localStorage.setItem('authToken', 'synthetic-message-actions-session');
      }, owner);
      await page.route('**/api/**', async route => {
        const url = new URL(route.request().url());
        if (!url.pathname.startsWith('/api/')) return route.continue();
        let data = {};
        const chat = { chatId: 7, otherUser: { ...peer, publicId: 'synthetic_peer' } };
        if (url.pathname === '/api/chats/user/1') data = [chat];
        if (url.pathname === '/api/chats/7') data = chat;
        if (url.pathname === '/api/chats/7/messages/page') data = {
          items: url.searchParams.has('after') ? [] : items, hasMore: false, historyRevision: 0,
        };
        if (url.pathname.endsWith('/public-profile')) {
          profileRequests.push(url.pathname);
          if (url.pathname === '/api/users/2/public-profile') data = chat.otherUser;
        }
        if (url.pathname === '/api/chats/private/open') {
          const request = route.request().postDataJSON();
          openRequests.push(request);
          data = { chatId: request.targetUserId === 33 ? 77 : 7 };
        }
        if (url.pathname === '/api/chats/77/messages/page') data = { items: [], hasMore: false };
        await route.fulfill({ json: data });
      });
      await page.goto('/chats/7');
      await page.reload();
      const author = page.getByRole('button', { name: 'Открытый автор' });
      await expect(author).toBeVisible();
      await expect(page.locator('[data-message-id="32"]')).toContainText('Устаревший автор');
      for (const name of ['Устаревший автор', 'Пересланное сообщение', 'Мой автор']) {
        await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
        await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
      }
      if (hasTouch) await author.tap();
      else await author.click();
      await expect(page).toHaveURL(/\/chats\/77$/);
      expect(openRequests).toEqual([{ currentUserId: 1, targetUserId: 33 }]);
      expect(profileRequests).toEqual([]);
      await page.goBack();
      await expect(page).toHaveURL(/\/chats\/7$/);
      if (!hasTouch) {
        await page.getByRole('button', { name: /Синтетический собеседник/ }).click();
        await page.getByRole('complementary').getByRole('button', { name: '@synthetic_peer' }).click();
      } else {
        await page.getByRole('button', { name: '@synthetic_peer' }).tap();
      }
      await expect.poll(() => openRequests.at(-1)).toEqual({ currentUserId: 1, targetUserId: 2 });
      await expect(page).toHaveURL(/\/chats\/7$/);
    });
  });
}
