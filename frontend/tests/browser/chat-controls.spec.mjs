import { test, expect } from '@playwright/test';

const peer = { id: 2, username: 'Controls Peer', publicId: 'controls_peer' };

async function setup(page, fail = '') {
  let chats = [{ chatId: 7, otherUser: peer, lastMessageText: 'Synthetic controls fixture', unreadCount: 0, pinned: false, notificationsMuted: false }];
  const mutations = [];
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Controls Owner', publicId: 'controls_owner' }));
    localStorage.setItem('authToken', 'synthetic-controls-session');
  });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    let data = {};
    if (request.method() === 'PUT' || request.method() === 'DELETE') {
      mutations.push({ path, method: request.method(), body: request.postDataJSON(), forEveryone: url.searchParams.get('forEveryone') });
      if (path.endsWith(fail) && fail) return route.fulfill({ status: 500, json: { message: 'Synthetic control failure' } });
      if (path.endsWith('/pin')) chats[0].pinned = request.postDataJSON().pinned;
      if (path.endsWith('/mute')) chats[0].notificationsMuted = request.postDataJSON().muted;
      if (request.method() === 'DELETE') chats = [];
    }
    if (path === '/api/chats/user/1') data = chats;
    else if (path === '/api/users/1/profile') data = { id: 1, username: 'Controls Owner', publicId: 'controls_owner' };
    else if (path === '/api/presence/batch') data = { 2: true };
    await route.fulfill({ json: data });
  });
  await page.goto('/chats');
  await expect(page.getByRole('link', { name: /Controls Peer/ })).toBeVisible();
  return mutations;
}

async function menu(page) {
  await page.getByRole('link', { name: /Controls Peer/ }).click({ button: 'right' });
  return page.getByRole('dialog', { name: 'Действия с чатом', exact: true });
}

test('context menu persists pin/unpin and mute/unmute without opening the chat', async ({ page }) => {
  const mutations = await setup(page);
  for (const label of ['Закрепить', 'Открепить', 'Выключить уведомления', 'Включить уведомления']) {
    const dialog = await menu(page);
    await dialog.getByRole('button', { name: new RegExp(label) }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/chats$/);
  }
  expect(mutations.map(item => item.body)).toEqual([{ pinned: true }, { pinned: false }, { muted: true }, { muted: false }]);
});

for (const control of ['pin', 'mute']) {
  test(`failed ${control} restores the previous menu state`, async ({ page }) => {
    await setup(page, `/${control}`);
    let dialog = await menu(page);
    const label = control === 'pin' ? 'Закрепить' : 'Выключить уведомления';
    await dialog.getByRole('button', { name: new RegExp(label) }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Synthetic control failure', { exact: true })).toBeVisible();
    dialog = await menu(page);
    await expect(dialog.getByRole('button', { name: new RegExp(label) })).toBeVisible();
  });
}

for (const forEveryone of [false, true]) {
  test(`delete confirmation cancels safely then deletes with forEveryone=${forEveryone}`, async ({ page }) => {
    const mutations = await setup(page);
    async function openDelete() {
      const actions = await menu(page);
      await actions.getByRole('button', { name: /Удалить/ }).click();
      return page.getByRole('dialog', { name: 'Удалить чат', exact: true });
    }
    let confirmation = await openDelete();
    await confirmation.getByRole('button', { name: 'Отмена', exact: true }).click();
    expect(mutations).toEqual([]);
    await expect(page.getByRole('link', { name: /Controls Peer/ })).toBeVisible();
    confirmation = await openDelete();
    await confirmation.getByRole('button', { name: forEveryone ? `Удалить у меня и ${peer.username}` : 'Удалить только у себя', exact: true }).click();
    await expect(confirmation).toBeHidden();
    await expect(page.getByRole('link', { name: /Controls Peer/ })).toHaveCount(0);
    expect(mutations).toEqual([{ path: '/api/chats/7', method: 'DELETE', body: null, forEveryone: String(forEveryone) }]);
  });
}
