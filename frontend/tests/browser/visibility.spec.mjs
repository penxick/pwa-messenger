import { test, expect } from '@playwright/test';

async function setup(page, many = false) {
  const peer = { id: 2, username: 'Visibility Peer', publicId: 'visibility_peer' };
  const avatar = id => `/api/users/${id}/avatar?v=${'a'.repeat(64)}&preview=true`;
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Visibility Owner' }));
    localStorage.setItem('authToken', 'synthetic-visibility');
  });
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path.includes('/avatar') || path === '/api/chats/files/visible.png') return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64') });
    let data = {};
    if (path === '/api/chats/user/1') data = many ? Array.from({ length: 100 }, (_, i) => ({ chatId: i + 10,
      otherUser: { id: i + 10, username: `Visibility ${i}`, publicId: `v_${i}`, avatarUrl: avatar(i + 10) } })) : [{ chatId: 7, otherUser: peer }];
    else if (path === '/api/chats/7') data = { chatId: 7, otherUser: peer };
    else if (path.endsWith('/messages/page')) data = { items: [{ id: 1, chatId: 7, sender: peer, text: 'Visibility fixture', attachments: [{ id: 1, url: '/api/chats/files/visible.png', fileName: 'Visible image', attachmentType: 'IMAGE', fileSize: 100 }] }], hasMore: false };
    else if (path.endsWith('/public-profile')) data = peer;
    else if (path === '/api/users/1/profile') data = { id: 1 };
    return route.fulfill({ json: data });
  });
}

test('attachments and materials work without IntersectionObserver', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => { window.IntersectionObserver = undefined; });
  await setup(page);
  await page.goto('/chats/7');
  await expect(page.getByAltText('Visible image')).toBeVisible();
  await page.getByRole('button', { name: /Visibility Peer/ }).click();
  await expect(page.getByRole('complementary').getByAltText('Visible image')).toBeVisible();
  expect(errors).toEqual([]);
});

test('one native observer per root and margin serves a hundred avatars', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const Native = window.IntersectionObserver, records = [], ids = new WeakMap(); let next = 0;
    window.visibilityCounts = () => records.filter(record => record.active).map(record => ({ root: record.root, margin: record.margin, targets: record.targets.size }));
    window.IntersectionObserver = class extends Native {
      constructor(callback, options = {}) {
        super(callback, options);
        if (options.root && !ids.has(options.root)) ids.set(options.root, ++next);
        this.record = { root: options.root ? ids.get(options.root) : 0, margin: options.rootMargin || '0px', targets: new Set(), active: true };
        records.push(this.record);
      }
      observe(target) { this.record.targets.add(target); this.record.active = true; super.observe(target); }
      unobserve(target) { this.record.targets.delete(target); super.unobserve(target); }
      disconnect() { this.record.active = false; this.record.targets.clear(); super.disconnect(); }
    };
  });
  await setup(page, true);
  await page.goto('/chats');
  await expect(page.getByText('Visibility 99', { exact: true })).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => {
    const groups = new Map();
    for (const row of window.visibilityCounts()) { const key = `${row.root}:${row.margin}`; groups.set(key, (groups.get(key) || 0) + 1); }
    return Math.max(0, ...groups.values());
  })).toBe(1);
  const counts = await page.evaluate(() => window.visibilityCounts());
  expect(counts.reduce((n, row) => n + row.targets, 0)).toBeGreaterThanOrEqual(100);
});

test('avatar keeps a valid placeholder while its protected image loads', async ({ page }) => {
  await setup(page, true);
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  await page.route('**/api/users/*/avatar**', async route => {
    await wait;
    await route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64') });
  });
  await page.goto('/chats');
  const avatar = page.getByText('Visibility 0', { exact: true }).locator('..').locator('..').locator('img').first();
  await expect(avatar).toHaveAttribute('src', /^data:image\/svg\+xml/);
  await expect.poll(() => avatar.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
  release();
  await expect(avatar).toHaveAttribute('src', /^blob:/);
});
