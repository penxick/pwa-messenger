import { test, expect } from '@playwright/test';
test('visible avatar loads before delayed observer and reuses blob after reopening', async ({ page }) => {
  let requests = 0;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner' }));
    localStorage.setItem('authToken', 'synthetic-avatar-priority');
    const Native = window.IntersectionObserver;
    const pending = [];
    window.__releaseAvatarObserver = () => { for (const callback of pending.splice(0)) callback(); };
    window.IntersectionObserver = class extends Native {
      constructor(callback, options) { super((entries, observer) => pending.push(() => callback(entries, observer)), options); }
    };
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path.includes('/avatar')) { requests++; await new Promise(r => setTimeout(r, 150)); return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64') }); }
    const chat = { chatId: 7, otherUser: { id: 2, username: 'Priority Peer', avatarUrl: '/api/users/2/avatar?v=abc&preview=true' } };
    return route.fulfill({ json: path === '/api/chats/user/1' ? [chat] : path === '/api/chats/7' ? chat : path.endsWith('/messages/page') ? { items: [], hasMore: false } : {} });
  });
  const started = Date.now(); await page.goto('/chats');
  const row = page.getByRole('link', { name: /Priority Peer/ });
  const avatar = row.locator('img').first();
  await expect(avatar).toHaveAttribute('src', /^blob:/, { timeout: 10000 });
  console.log(`AVATAR_COLD_MS=${Date.now() - started} REQUESTS=${requests}`);
  await page.evaluate(() => window.__releaseAvatarObserver());
  await row.click(); await expect(page.getByRole('textbox', { name: 'Сообщение' })).toBeVisible();
  await page.getByRole('button', { name: '←', exact: true }).click();
  await expect(row).toBeVisible();
  const reopened = Date.now(); await expect(avatar).toHaveAttribute('src', /^blob:/, { timeout: 10000 });
  console.log(`AVATAR_REOPEN_MS=${Date.now() - reopened} REQUESTS=${requests}`);
  expect(requests).toBe(1);
});

test('avatars far outside the visible chat list remain deferred', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner' }));
    localStorage.setItem('authToken', 'synthetic-avatar-deferred');
  });
  const requested = [];
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path.endsWith('/avatar')) {
      requested.push(path);
      return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64') });
    }
    const data = path === '/api/chats/user/1' ? Array.from({ length: 40 }, (_, i) => ({ chatId: i + 10,
      otherUser: { id: i + 10, username: `Peer ${i}`, avatarUrl: `/api/users/${i + 10}/avatar?v=abc&preview=true` } })) : {};
    return route.fulfill({ json: data });
  });
  await page.goto('/chats');
  await expect.poll(() => requested.includes('/api/users/10/avatar')).toBe(true);
  expect(requested).not.toContain('/api/users/49/avatar');
});
