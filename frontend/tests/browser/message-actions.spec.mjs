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
