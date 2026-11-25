import { test, expect, devices } from '@playwright/test';

for (const [name, viewport] of [['mobile', devices['iPhone 13'].viewport], ['desktop', { width: 1440, height: 900 }]]) {
  test(`${name}: create and open a group`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner' })); localStorage.setItem('authToken', 'synthetic-group'); });
    let created = null;
    await page.route('**/api/**', async route => {
      const req = route.request(), path = new URL(req.url()).pathname;
      if (!path.startsWith('/api/')) return route.continue();
      if (path === '/api/groups/candidates') return route.fulfill({ json: [{ id: 2, username: 'Peer', publicId: 'peer' }] });
      if (path === '/api/groups' && req.method() === 'POST') { created = req.postDataJSON(); return route.fulfill({ json: { id: 7, name: created.name } }); }
      if (path === '/api/groups/7/invite/rotate') return route.fulfill({ json: { token: 'synthetic-invite' } });
      if (path === '/api/chats/user/1') return route.fulfill({ json: created ? [{ chatId: 7, type: 'GROUP', groupName: created.name }] : [] });
      if (path === '/api/chats/7') return route.fulfill({ json: { chatId: 7, type: 'GROUP', groupName: created?.name || 'Group' } });
      if (path.endsWith('/messages/page')) return route.fulfill({ json: { items: [], hasMore: false } });
      return route.fulfill({ json: {} });
    });
    await page.goto('/chats');
    await page.getByRole('button', { name: 'Создать беседу или канал' }).click();
    await page.getByRole('button', { name: 'Создать беседу', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Создать беседу' });
    await expect(dialog.getByText('Peer')).toBeVisible();
    await dialog.getByPlaceholder('Название беседы').fill('Наша беседа');
    await dialog.getByPlaceholder('Описание (необязательно)').fill('Описание');
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'Создать', exact: true }).click();
    await expect.poll(() => created).toMatchObject({ name: 'Наша беседа', memberIds: [2] });
    await expect(dialog.locator('input[readonly]')).toHaveValue(/\/invite\/synthetic-invite$/);
    await dialog.getByRole('button', { name: 'Открыть беседу' }).click();
    await expect(page).toHaveURL(/\/chats\/7$/);
    await expect(page.locator('.penx-chat-contact-name')).toHaveText('Наша беседа');
  });
}

test('invitation survives login without losing its token', async ({ page }) => {
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/group-invites/synthetic-token' && req.method() === 'GET') return route.fulfill({ json: { id: 7, name: 'Наша беседа', memberCount: 2 } });
    if (path === '/api/group-invites/synthetic-token' && req.method() === 'POST') return route.fulfill({ json: { id: 7 } });
    if (path === '/api/users/login') return route.fulfill({ json: { user: { id: 1, username: 'Owner' }, token: 'synthetic-token' } });
    return route.fulfill({ json: path === '/api/chats/user/1' ? [] : {} });
  });
  await page.goto('/invite/synthetic-token');
  await expect(page.getByText('Наша беседа')).toBeVisible();
  await page.getByRole('button', { name: 'Войти и вступить' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByPlaceholder('Public ID').fill('owner');
  await page.getByPlaceholder('Пароль').fill('synthetic-password');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).toHaveURL(/\/invite\/synthetic-token$/);
  await page.getByRole('button', { name: 'Вступить', exact: true }).click();
  await expect(page).toHaveURL(/\/chats\/7$/);
});

test('owner manages roles and invitation inside a group', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner' })); localStorage.setItem('authToken', 'synthetic-group'); });
  const calls = [];
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/groups/7/invite/rotate') { calls.push('rotate'); return route.fulfill({ json: { token: 'synthetic-invite' } }); }
    if (path === '/api/groups/7/members/2' && req.method() === 'PATCH') { calls.push(req.postDataJSON()); return route.fulfill({ status: 204 }); }
    if (path === '/api/groups/7') return route.fulfill({ json: { id: 7, name: 'Group', memberCount: 2, myRole: 'OWNER' } });
    if (path === '/api/groups/7/members') return route.fulfill({ json: [{ id: 1, username: 'Owner', role: 'OWNER' }, { id: 2, username: 'Peer', role: 'MEMBER' }] });
    if (path === '/api/chats/user/1') return route.fulfill({ json: [{ chatId: 7, type: 'GROUP', groupName: 'Group' }] });
    if (path === '/api/chats/7') return route.fulfill({ json: { chatId: 7, type: 'GROUP', groupName: 'Group' } });
    if (path.endsWith('/messages/page')) return route.fulfill({ json: { items: [], hasMore: false } });
    return route.fulfill({ json: {} });
  });
  await page.goto('/chats/7');
  await page.locator('.penx-chat-contact-profile').click();
  const dialog = page.getByRole('dialog', { name: 'Информация о беседе' });
  await expect(dialog.getByText('Peer')).toBeVisible();
  await dialog.getByRole('button', { name: 'Администратор', exact: true }).click();
  await expect.poll(() => calls).toContainEqual({ role: 'ADMIN' });
  await dialog.getByRole('button', { name: 'Создать пригласительную ссылку' }).click();
  await expect(dialog.locator('input[readonly]')).toHaveValue(/\/invite\/synthetic-invite$/);
});
