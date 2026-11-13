import { test, expect } from '@playwright/test';

const peer = { id: 2, username: 'Test Peer', publicId: 'test_peer' };
const dialog = { chatId: 7, otherUser: peer, lastMessageId: 1, lastMessageText: 'Synthetic message', unreadCount: 0 };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Test Owner', publicId: 'owner' }));
    localStorage.setItem('authToken', 'test-session-only');
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    let data = {};
    if (path === '/api/chats/user/1') data = [dialog];
    else if (path === '/api/chats/7') data = dialog;
    else if (path === '/api/chats/7/messages') data = [{ id: 1, chatId: 7, sender: peer, text: 'Synthetic message', attachments: [] }];
    else if (path === '/api/chats/7/messages/page') data = { items: [{ id: 1, chatId: 7, sender: peer, text: 'Synthetic message', attachments: [] }], hasMore: false, nextBefore: 1, clearedThroughMessageId: 0, recipientReadThrough: 0 };
    else if (path === '/api/users/1/profile') data = { id: 1, username: 'Test Owner', publicId: 'owner' };
    else if (path.endsWith('/public-profile')) data = peer;
    else if (path === '/api/presence/batch') data = Object.fromEntries(new URL(route.request().url()).searchParams.get('ids').split(',').map(id => [id, true]));
    else if (path.startsWith('/api/presence/')) data = { online: true };
    await route.fulfill({ json: data });
  });
});

test('desktop keeps draft and the same chat DOM through settings', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/chats/7');
  await expect(page.getByText('Synthetic message', { exact: true }).last()).toBeVisible();
  const composer = page.getByRole('textbox', { name: 'Сообщение', exact: true });
  await composer.fill('draft to preserve');
  await composer.evaluate(element => { element.dataset.testIdentity = 'original'; });
  await page.getByRole('button', { name: /Настройки/ }).first().click();
  await expect(composer).toHaveValue('draft to preserve');
  await expect(composer).toHaveAttribute('data-test-identity', 'original');
  await page.getByRole('button', { name: 'Профиль' }).click();
  await expect(composer).toHaveValue('draft to preserve');
  expect(errors).toEqual([]);
});

test('existing disk history remains available during a temporary API outage', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('penx_visible_cache_v2_1_messages_7', JSON.stringify({ time: Date.now(), data: [{
      id: 1, chatId: 7, sender: { id: 2, username: 'Test Peer' }, text: 'Synthetic offline snapshot', attachments: [],
    }] }));
  });
  await page.route('**/api/chats/7/messages/page?*', route => route.fulfill({ status: 503, json: { message: 'Synthetic outage' } }));
  await page.goto('/chats/7');
  await expect(page.getByText('Synthetic offline snapshot', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Сообщение', exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('authToken'))).toBe('test-session-only');
});

test('mobile list does not load a hidden conversation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests = [];
  page.on('request', request => { if (request.url().includes('/api/')) requests.push(new URL(request.url()).pathname); });
  await page.goto('/chats');
  await expect(page.getByRole('link', { name: /Test Peer/ })).toBeVisible();
  await page.getByRole('button', { name: /Настройки/ }).first().click();
  await expect(page.getByRole('button', { name: 'Профиль' })).toBeVisible();
  expect(requests.filter(path => path.includes('/messages'))).toHaveLength(0);
  // StrictMode can cancel its first fetch in dev; no independent settings query is allowed.
  expect(requests.filter(path => path === '/api/chats/user/1').length).toBeLessThanOrEqual(2);
});

test('cross-tab logout immediately hides private messages', async ({ page, context }) => {
  await page.goto('/chats/7');
  await expect(page.getByText('Synthetic message', { exact: true }).last()).toBeVisible();
  const other = await context.newPage();
  await other.goto('/login');
  await other.evaluate(() => { localStorage.removeItem('authToken'); localStorage.removeItem('user'); });
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Synthetic message', { exact: true })).toHaveCount(0);
});

for (const preview of [false, true]) {
test(`compact avatar loads with authorization and is shared by list and header (${preview})`, async ({ page }) => {
  const avatarUrl = '/api/users/2/avatar?v=' + 'a'.repeat(64) + (preview ? '&preview=true' : '');
  const compact = { ...dialog, otherUser: { ...peer, avatarUrl } };
  let requests = 0;
  await page.route('**/api/chats/user/1?compact=true', route => route.fulfill({ json: [compact] }));
  await page.route('**/api/chats/7?compact=true', route => route.fulfill({ json: compact }));
  await page.route('**/api/users/2/avatar?*', async route => {
    requests++;
    expect(route.request().headers().authorization).toBe('Bearer test-session-only');
    await route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64') });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/chats/7');
  await expect(page.locator('img[src^="blob:"]').first()).toBeVisible();
  const initial = requests;
  await page.getByRole('button', { name: /Настройки/ }).first().click();
  await expect(page.getByRole('button', { name: 'Профиль' })).toBeVisible();
  expect(requests).toBe(initial);
  expect(requests).toBeLessThanOrEqual(2);
});
}

test('sending while initial history is pending preserves both messages', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/chats/7/messages/page?*', async route => {
    await gate;
    await route.fulfill({ json: { items: [{ id: 1, chatId: 7, sender: peer, text: 'Earlier history', attachments: [] }], hasMore: false, nextBefore: 1 } });
  });
  await page.route('**/api/chats/messages', route => route.fulfill({ json: { id: 2, chatId: 7, sender: { id: 1 }, text: 'Sent during load', attachments: [] } }));
  await page.goto('/chats/7');
  await page.getByRole('textbox', { name: 'Сообщение', exact: true }).fill('Sent during load');
  await page.getByTitle('Отправить', { exact: true }).click();
  await expect(page.getByText('Sent during load', { exact: true })).toBeVisible();
  release();
  await expect(page.getByText('Earlier history', { exact: true })).toBeVisible();
  await expect(page.getByText('Sent during load', { exact: true })).toBeVisible();
});

for (const width of [390, 1440]) {
test(`long chat list loads protected avatars only near the viewport (${width})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  const chats = Array.from({ length: 100 }, (_, index) => ({ ...dialog, chatId: index + 10,
    otherUser: { id: index + 10, username: `Viewport Peer ${index}`, publicId: `viewport_${index}`,
      avatarUrl: `/api/users/${index + 10}/avatar?v=${'a'.repeat(64)}&preview=true` } }));
  const requested = new Set();
  await page.route('**/api/chats/user/1?compact=true', route => route.fulfill({ json: chats }));
  await page.route('**/api/users/*/avatar?*', route => {
    expect(route.request().headers().authorization).toBe('Bearer test-session-only');
    requested.add(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64') });
  });
  await page.goto('/chats');
  await expect(page.getByRole('link', { name: /Viewport Peer 0/ })).toBeVisible();
  await expect.poll(() => requested.size).toBeGreaterThan(0);
  expect(requested.has('/api/users/109/avatar')).toBe(false);
  expect(requested.size).toBeLessThan(25);
  await page.getByRole('link', { name: /Viewport Peer 99/ }).scrollIntoViewIfNeeded();
  await expect.poll(() => requested.has('/api/users/109/avatar')).toBe(true);
  expect(requested.size).toBeLessThan(40);
});
}

test('offscreen avatar blobs are evicted under cache pressure and reload on return', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const revoke = URL.revokeObjectURL.bind(URL);
    window.revokedAvatarUrls = [];
    URL.revokeObjectURL = url => { window.revokedAvatarUrls.push(url); revoke(url); };
  });
  const chats = Array.from({ length: 100 }, (_, index) => ({ ...dialog, chatId: index + 10,
    otherUser: { id: index + 10, username: `Budget Peer ${index}`, publicId: `budget_${index}`,
      avatarUrl: `/api/users/${index + 10}/avatar?v=${'b'.repeat(64)}&preview=true` } }));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64');
  const body = Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]);
  await page.route('**/api/chats/user/1?compact=true', route => route.fulfill({ json: chats }));
  await page.route('**/api/users/*/avatar?*', route => route.fulfill({ contentType: 'image/png', body }));
  await page.goto('/chats');
  const first = page.getByRole('link', { name: /Budget Peer 0/ }).locator('img');
  await expect.poll(() => first.evaluate(image => image.getAttribute('src')?.startsWith('blob:'))).toBe(true);
  const original = await first.getAttribute('src');
  for (const index of [30, 60, 99]) {
    const row = page.getByRole('link', { name: new RegExp(`Budget Peer ${index}(?:[^0-9]|$)`) });
    await row.scrollIntoViewIfNeeded();
    await expect.poll(() => row.locator('img').evaluate(image => image.getAttribute('src')?.startsWith('blob:'))).toBe(true);
  }
  await expect.poll(() => page.evaluate(url => window.revokedAvatarUrls.includes(url), original)).toBe(true);
  await first.scrollIntoViewIfNeeded();
  await expect(first).toHaveAttribute('src', /^blob:/);
  expect(await first.getAttribute('src')).not.toBe(original);
  await expect.poll(() => first.evaluate(image => image.naturalWidth)).toBe(1);
});

test('protected avatars still load when IntersectionObserver is unavailable', async ({ page }) => {
  await page.addInitScript(() => { window.IntersectionObserver = undefined; });
  const avatarUrl = `/api/users/2/avatar?v=${'a'.repeat(64)}&preview=true`;
  await page.route('**/api/chats/user/1?compact=true', route => route.fulfill({ json: [{ ...dialog, otherUser: { ...peer, avatarUrl } }] }));
  await page.route('**/api/users/2/avatar?*', route => {
    expect(route.request().headers().authorization).toBe('Bearer test-session-only');
    return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64') });
  });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/chats');
  await expect(page.locator('img[src^="blob:"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('older page preserves scroll position while polling adds a new message', async ({ page }) => {
  const message = id => ({ id, chatId: 7, sender: peer, text: `History row ${id}`, attachments: [] });
  let releaseOlder;
  const gate = new Promise(resolve => { releaseOlder = resolve; });
  await page.route('**/api/chats/7/messages/page?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has('before')) {
      await gate;
      return route.fulfill({ json: { items: Array.from({ length: 30 }, (_, i) => message(i + 1)), hasMore: false, nextBefore: 1 } });
    }
    const items = params.has('after') ? [message(61)] : Array.from({ length: 30 }, (_, i) => message(i + 31));
    await route.fulfill({ json: { items, hasMore: !params.has('after'), nextBefore: 31 } });
  });
  await page.goto('/chats/7');
  const older = page.getByRole('button', { name: 'Загрузить предыдущие сообщения' });
  await older.click();
  const anchor = page.getByText('History row 31', { exact: true });
  await expect(anchor).toBeVisible();
  // The older request is held while the regular five-second poll completes.
  await expect(page.getByText('History row 61', { exact: true })).toHaveCount(1, { timeout: 10000 });
  const before = await anchor.boundingBox();
  releaseOlder();
  await expect(page.getByText('History row 1', { exact: true })).toHaveCount(1);
  await expect.poll(async () => Math.abs((await anchor.boundingBox()).y - before.y)).toBeLessThan(2);
  await expect(page.getByText('History row 61', { exact: true })).toHaveCount(1);
  await expect(older).toHaveCount(0);
});

test('late polling response preserves an already loaded older page', async ({ page }) => {
  const message = id => ({ id, chatId: 7, sender: peer, text: `Reverse row ${id}`, attachments: [] });
  let releasePoll, started;
  const gate = new Promise(resolve => { releasePoll = resolve; });
  const polling = new Promise(resolve => { started = resolve; });
  await page.route('**/api/chats/7/messages/page?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has('after')) { started(); await gate; }
    const items = params.has('after') ? [message(61)] : Array.from({ length: 30 }, (_, i) => message(i + (params.has('before') ? 1 : 31)));
    await route.fulfill({ json: { items, hasMore: !params.has('before') && !params.has('after'), nextBefore: params.has('before') ? 1 : 31 } });
  });
  await page.goto('/chats/7');
  await polling;
  const older = page.getByRole('button', { name: 'Загрузить предыдущие сообщения' });
  await older.click();
  await expect(page.getByText('Reverse row 1', { exact: true })).toHaveCount(1);
  releasePoll();
  await expect(page.getByText('Reverse row 61', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Reverse row 1', { exact: true })).toHaveCount(1);
  await expect(older).toHaveCount(0);
});

for (const readingOlder of [false, true]) {
test(`delayed image respects scroll position (reading older: ${readingOlder})`, async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/chats/files/test-image', async route => {
    await gate;
    await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="600"><rect width="240" height="600" fill="blue"/></svg>' });
  });
  await page.route('**/api/chats/7/messages/page?*', route => route.fulfill({ json: { items: Array.from({ length: 30 }, (_, i) => ({ id: i + 1, chatId: 7, sender: peer, text: `Media row ${i + 1}`, attachments: i === 29 ? [{ id: 1, url: '/api/chats/files/test-image', attachmentType: 'IMAGE', fileSize: 1024, fileName: 'Delayed image' }] : [] })), hasMore: false, nextBefore: 1 } }));
  await page.goto('/chats/7');
  await expect(page.getByText('Загрузка вложения...', { exact: true })).toBeVisible();
  if (readingOlder) {
    await page.getByText('Загрузка вложения...', { exact: true }).evaluate(element => {
      let box = element.parentElement;
      while (box && getComputedStyle(box).overflowY !== 'auto') box = box.parentElement;
      box.scrollTop = 0;
      box.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
  }
  release();
  const img = page.getByAltText('Delayed image');
  if (readingOlder) {
    await expect(img).toHaveCount(0);
    await expect(page.getByText('Media row 1', { exact: true })).toBeInViewport();
    return;
  }
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate(element => {
    let box = element.parentElement;
    while (box && getComputedStyle(box).overflowY !== 'auto') box = box.parentElement;
    return { top: box.scrollTop, bottom: box.scrollHeight - box.scrollTop - box.clientHeight };
  }).then(position => readingOlder ? position.top : position.bottom)).toBeLessThan(2);
});
}


test('image above the reading position preserves the visible text anchor', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/chats/files/above-image', async route => {
    await gate;
    await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="600"><rect width="240" height="600" fill="blue"/></svg>' });
  });
  await page.route('**/api/chats/7/messages/page?*', route => route.fulfill({ json: { items: Array.from({ length: 50 }, (_, i) => ({ id: i + 1, chatId: 7, sender: peer, text: `Anchor row ${i + 1}`, attachments: i === 9 ? [{ id: 1, url: '/api/chats/files/above-image', attachmentType: 'IMAGE', fileSize: 1024, fileName: 'Above image' }] : [] })), hasMore: false, nextBefore: 1 } }));
  await page.goto('/chats/7');
  await page.getByText('Anchor row 10', { exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByText('Загрузка вложения...', { exact: true })).toBeVisible();
  const anchor = page.getByText('Anchor row 15', { exact: true });
  await anchor.evaluate(element => {
    let box = element.parentElement;
    while (box && getComputedStyle(box).overflowY !== 'auto') box = box.parentElement;
    box.scrollTop += element.getBoundingClientRect().top - box.getBoundingClientRect().top - 20;
    box.dispatchEvent(new Event('scroll', { bubbles: true }));
  });
  const before = await anchor.boundingBox();
  release();
  await expect.poll(() => page.getByAltText('Above image').evaluate(img => img.complete && img.naturalHeight > 0)).toBe(true);
  await expect.poll(async () => Math.abs((await anchor.boundingBox()).y - before.y)).toBeLessThan(2);
  await page.getByText('Anchor row 50', { exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByAltText('Above image')).toHaveCount(0);
  await page.getByText('Anchor row 10', { exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByAltText('Above image')).toBeVisible();
});

test('switching conversations aborts an unfinished attachment download', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const original = window.fetch;
    window.attachmentAborted = false;
    window.attachmentStarts = 0;
    window.fetch = (url, options) => {
      if (String(url).includes('/api/chats/files/pending')) {
        window.attachmentStarts++;
        return new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            window.attachmentAborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          }, { once: true });
        });
      }
      return original(url, options);
    };
  });
  await page.route('**/api/chats/7/messages/page?*', route => route.fulfill({ json: { items: [{ id: 1, chatId: 7, sender: peer, text: 'Pending media', attachments: [{ id: 1, url: '/api/chats/files/pending', attachmentType: 'IMAGE', fileSize: 1024, fileName: 'Pending' }] }], hasMore: false, nextBefore: 1 } }));
  await page.goto('/chats/7');
  await expect(page.getByText('Загрузка вложения...', { exact: true })).toBeVisible();
  const started = await page.evaluate(() => window.attachmentStarts);
  await page.evaluate(() => { history.pushState({}, '', '/settings'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect.poll(() => page.evaluate(() => window.attachmentAborted)).toBe(true);
  await page.evaluate(() => { window.attachmentAborted = false; history.pushState({}, '', '/chats/7'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect.poll(() => page.evaluate(() => window.attachmentStarts)).toBeGreaterThan(started);
  await page.evaluate(() => { history.pushState({}, '', '/chats/8'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect.poll(() => page.evaluate(() => window.attachmentAborted)).toBe(true);
});

test('returning to a hidden chat does not expose an evicted attachment URL', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const original = window.fetch;
    window.largeFileStarts = 0;
    window.fetch = (url, options) => {
      if (String(url).includes('/api/chats/files/large-cache-test')) {
        window.largeFileStarts++;
        if (window.largeFileStarts === 1) return Promise.resolve(new Response(new Blob([new Uint8Array(33 * 1024 * 1024)])));
        return new Promise((resolve, reject) => {
          window.finishLargeFile = () => resolve(new Response(new Blob(['replacement'])));
          options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
        });
      }
      return original(url, options);
    };
  });
  await page.route('**/api/chats/7/messages/page?*', route => route.fulfill({ json: { items: [{ id: 1, chatId: 7, sender: peer, text: 'Large fixture', attachments: [{ id: 1, url: '/api/chats/files/large-cache-test', attachmentType: 'FILE', fileName: 'large-cache.bin' }] }], hasMore: false, nextBefore: 1 } }));
  await page.goto('/chats/7');
  await page.getByRole('button', { name: /Загрузить large-cache.bin/ }).click();
  const file = page.getByRole('link', { name: /large-cache.bin/ });
  await expect(file).toHaveAttribute('href', /^blob:/);
  const oldUrl = await file.getAttribute('href');
  await page.evaluate(() => { history.pushState({}, '', '/settings'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.getByRole('button', { name: 'Профиль' })).toBeVisible();
  await expect.poll(() => page.evaluate(async url => { try { await fetch(url); return true; } catch { return false; } }, oldUrl)).toBe(false);
  await page.evaluate(() => { history.pushState({}, '', '/chats/7'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect.poll(() => page.evaluate(() => window.largeFileStarts)).toBe(2);
  await expect(file).toHaveCount(0);
  await page.evaluate(() => window.finishLargeFile());
  await expect(file).toHaveAttribute('href', /^blob:/);
  expect(await file.getAttribute('href')).not.toBe(oldUrl);
});

test('ordinary files download only after an explicit request', async ({ page }) => {
  let downloads = 0;
  await page.route('**/api/chats/files/document', async route => {
    downloads++;
    await route.fulfill({ contentType: 'application/octet-stream', body: 'synthetic file' });
  });
  await page.route('**/api/chats/7/messages/page?*', route => route.fulfill({ json: { items: [{ id: 1, chatId: 7, sender: peer, text: 'File message', attachments: [{ id: 1, url: '/api/chats/files/document', attachmentType: 'FILE', fileName: 'document.bin' }] }], hasMore: false, nextBefore: 1 } }));
  await page.goto('/chats/7');
  const load = page.getByRole('button', { name: /Загрузить document.bin/ });
  await expect(load).toBeVisible();
  expect(downloads).toBe(0);
  await load.click();
  await expect(page.getByRole('link', { name: /document.bin/ })).toHaveAttribute('href', /^blob:/);
  expect(downloads).toBe(1);
});


for (const denied of [false, true]) {
  test(`remote history removal hides cached messages (denied: ${denied})`, async ({ page }) => {
    let removed = false;
    await page.route('**/api/chats/7/messages/page?*', route => {
      if (removed && denied) return route.fulfill({ status: 403, json: { message: 'Нет доступа' } });
      return route.fulfill({ json: { items: removed ? [] : [{ id: 1, chatId: 7, sender: peer, text: 'Remote private message', attachments: [] }], hasMore: false, nextBefore: 1, clearedThroughMessageId: removed ? 1 : 0 } });
    });
    await page.goto('/chats/7');
    await expect(page.getByText('Remote private message', { exact: true })).toBeVisible();
    removed = true;
    await expect(page.getByText('Remote private message', { exact: true })).toHaveCount(0, { timeout: 10000 });
    if (denied) await expect(page.getByRole('alert')).toContainText('Нет доступа');
  });
}

for (const denied of [false, true]) {
  test(`open materials remove loaded images after remote removal (denied: ${denied})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    let removed = false;
    let downloads = 0;
    const item = { id: 1, chatId: 7, sender: peer, text: 'Private image', attachments: [{ id: 1, url: '/api/chats/files/private-image', attachmentType: 'IMAGE', fileSize: 1024, fileName: 'Private attachment' }] };
    await page.route('**/api/chats/files/private-image', async route => {
      downloads++;
      await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="blue"/></svg>' });
    });
    await page.route('**/api/chats/7/messages/page?*', route => {
      if (removed && denied) return route.fulfill({ status: 403, json: { message: 'Нет доступа' } });
      return route.fulfill({ json: { items: removed ? [] : [item], hasMore: false, nextBefore: 1, clearedThroughMessageId: removed ? 1 : 0 } });
    });
    await page.goto('/chats/7');
    await expect(page.getByAltText('Private attachment')).toBeVisible();
    const blob = await page.getByAltText('Private attachment').getAttribute('src');
    await page.getByRole('button', { name: /Test Peer/ }).click();
    const panel = page.getByRole('complementary');
    await expect(panel.getByAltText('Private attachment')).toBeVisible();
    expect(downloads).toBe(1);
    removed = true;
    await expect(page.getByAltText('Private attachment')).toHaveCount(0, { timeout: 10000 });
    await expect.poll(() => page.evaluate(url => fetch(url).then(() => false, () => true), blob)).toBe(true);
    if (denied) await expect(panel).toHaveCount(0);
    else await expect(panel).toContainText('Пока ничего нет');
  });
}

test('materials denial clears the conversation before the next history poll', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let restored = false;
  await page.route('**/api/chats/7/messages/page?*', route => {
    const category = new URL(route.request().url()).searchParams.get('category');
    if (category && !restored) return route.fulfill({ status: 403, json: { message: 'Нет доступа' } });
    return route.fulfill({ json: { items: [{ id: 1, chatId: 7, sender: peer, text: 'Previously allowed', attachments: [] }], hasMore: false, nextBefore: 1 } });
  });
  await page.goto('/chats/7');
  await expect(page.getByText('Previously allowed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Test Peer/ }).click();
  await expect(page.getByRole('alert')).toContainText('Нет доступа');
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await expect(page.getByText('Previously allowed', { exact: true })).toHaveCount(0);
  restored = true;
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(page.getByText('Previously allowed', { exact: true })).toBeVisible();
});

test('chat summary refresh does not restart presence polling', async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1440, height: 900 });
  let presenceRequests = 0;
  let summaries = 0;
  await page.route('**/api/presence/batch?*', async route => {
    presenceRequests++;
    await route.fulfill({ json: { 2: true } });
  });
  await page.route('**/api/chats/user/1?*', async route => {
    summaries++;
    await route.fulfill({ json: [{ ...dialog, lastMessageText: `Summary ${summaries}` }] });
  });
  await page.goto('/chats/7');
  await expect(page.getByText('● В сети', { exact: true }).last()).toBeVisible();
  await expect.poll(() => summaries).toBeGreaterThan(0);
  const initialPresence = presenceRequests;
  const initialSummaries = summaries;
  await page.clock.runFor(6500);
  await expect.poll(() => summaries).toBeGreaterThan(initialSummaries);
  await expect(page.getByText(`Summary ${summaries}`, { exact: true })).toBeVisible();
  expect(presenceRequests).toBe(initialPresence);
});

test('presence list uses one batch for several peers', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const batches = [];
  await page.route('**/api/chats/user/1?*', route => route.fulfill({ json: [2, 3, 4].map(id => ({ ...dialog, chatId: id + 5, otherUser: { ...peer, id, username: `Peer ${id}` } })) }));
  await page.route('**/api/presence/batch?*', route => {
    const ids = new URL(route.request().url()).searchParams.get('ids');
    batches.push(ids);
    return route.fulfill({ json: { 2: true, 3: true, 4: true } });
  });
  await page.goto('/chats');
  await expect(page.getByTitle('В сети')).toHaveCount(3);
  expect(batches.length).toBeGreaterThan(0);
  expect(batches.every(ids => ids === '2,3,4')).toBe(true);
  // StrictMode can cancel an initial request; neither attempt may fan out per peer.
  expect(batches.length).toBeLessThanOrEqual(2);
});

test('presence pauses while hidden and refreshes when visible again', async ({ page }) => {
  await page.clock.install();
  let calls = 0;
  let online = true;
  await page.route('**/api/presence/batch?*', route => {
    calls++;
    return route.fulfill({ json: { 2: online } });
  });
  await page.goto('/chats/7');
  await expect(page.getByText('● В сети', { exact: true }).last()).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });
  const before = calls;
  online = false;
  await page.clock.runFor(30000);
  expect(calls).toBe(before);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });
  await page.clock.runFor(100);
  await expect(page.getByText('Не в сети', { exact: true })).toBeVisible();
  expect(calls).toBeGreaterThan(before);
});

test('public profile requests compact avatar with authorization', async ({ page }) => {
  let profileCalls = 0, avatarCalls = 0;
  await page.route('**/api/users/2/public-profile?compact=true', route => {
    profileCalls++;
    return route.fulfill({ json: { ...peer, bio: 'Profile fixture', avatarUrl: '/api/users/2/avatar?v=abcdef012345' } });
  });
  await page.route('**/api/users/2/avatar?*', route => {
    avatarCalls++;
    expect(route.request().headers().authorization).toBe('Bearer test-session-only');
    return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64') });
  });
  await page.goto('/users/2');
  await expect(page.getByText('Profile fixture', { exact: true })).toBeVisible();
  await expect(page.locator('img[src^="blob:"]').last()).toBeVisible();
  expect(profileCalls).toBeGreaterThan(0);
  expect(avatarCalls).toBeGreaterThan(0);
});

for (const subscribed of [false, true]) {
  test(`push status checks subscription despite granted permission (${subscribed})`, async ({ page }) => {
    await page.addInitScript(value => {
      Object.defineProperty(window, 'PushManager', { configurable: true, value: function () {} });
      Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' });
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
        getRegistration: async () => ({ pushManager: { getSubscription: async () => value ? { endpoint: 'https://fixture.invalid/push' } : null } }),
      } });
    }, subscribed);
    await page.goto('/settings');
    await expect(page.getByRole('button', { name: subscribed ? '🔔 Уведомления: включены' : '🔕 Включить уведомления', exact: true })).toBeEnabled();
  });
}

test('logout unsubscribes locally even when push API fails', async ({ page }) => {
  await page.addInitScript(() => {
    window.fixtureUnsubscribed = false;
    Object.defineProperty(window, 'PushManager', { configurable: true, value: function () {} });
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' });
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
      getRegistration: async () => ({ pushManager: { getSubscription: async () => ({
        endpoint: 'https://fixture.invalid/push', unsubscribe: async () => { window.fixtureUnsubscribed = true; return true; },
      }) } }),
    } });
  });
  let calls = 0;
  await page.route('**/api/push/unsubscribe', route => {
    calls++;
    expect(route.request().headers().authorization).toBe('Bearer test-session-only');
    return route.fulfill({ status: 503, json: { message: 'Synthetic outage' } });
  });
  await page.goto('/settings');
  await page.getByRole('button', { name: /Выйти/ }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(calls).toBe(1);
  expect(await page.evaluate(() => window.fixtureUnsubscribed)).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('authToken'))).toBeNull();
});

test('message retry reuses request ID but a new intentional send gets a new ID', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(crypto, 'randomUUID', { value: undefined }));
  const attempts = [];
  await page.route('**/api/chats/messages', route => {
    const payload = route.request().postDataJSON();
    attempts.push(payload);
    if (attempts.length === 1) return route.fulfill({ status: 503, json: { message: 'Synthetic lost response' } });
    return route.fulfill({ json: { id: 100 + attempts.length, chatId: 7, sender: { id: 1 }, text: payload.text, attachments: [] } });
  });
  await page.goto('/chats/7');
  const composer = page.getByRole('textbox', { name: 'Сообщение', exact: true });
  await composer.fill(' retry fixture ');
  await composer.press('Enter');
  await expect(page.getByText('Synthetic lost response', { exact: true })).toBeVisible();
  await expect(composer).toHaveValue(' retry fixture ');
  await composer.press('Enter');
  await expect(composer).toHaveValue('');
  await composer.fill('retry fixture');
  await composer.press('Enter');
  await expect(composer).toHaveValue('');
  expect(attempts).toHaveLength(3);
  expect(attempts[0].clientRequestId).toMatch(/^[a-f0-9-]{36}$/);
  expect(attempts[1].clientRequestId).toBe(attempts[0].clientRequestId);
  expect(attempts[2].clientRequestId).not.toBe(attempts[0].clientRequestId);
});

for (const failure of [503, 'network']) {
test(`chat list recovers from a temporary failure without focus or navigation (${failure})`, async ({ page }) => {
  await page.clock.install();
  let failing = false, recovered = false, failures = 0;
  await page.route('**/api/chats/user/1?compact=true', route => {
    if (failing) {
      failures++;
      return failure === 'network' ? route.abort('failed') : route.fulfill({ status: failure, json: { message: 'Synthetic list outage' } });
    }
    return route.fulfill({ json: [{ ...dialog, otherUser: { ...peer, username: recovered ? 'Recovered Peer' : peer.username } }] });
  });
  await page.goto('/chats');
  await expect(page.getByRole('link', { name: /Test Peer/ })).toBeVisible();
  failing = true;
  await page.clock.runFor(6100);
  await expect.poll(() => failures).toBe(1);
  await expect(page.getByRole('link', { name: /Test Peer/ })).toBeVisible();
  failing = false; recovered = true;
  await page.clock.runFor(13000);
  await expect(page.getByRole('link', { name: /Recovered Peer/ })).toBeVisible();
});
}

test('chat list does not repeatedly poll a forbidden endpoint', async ({ page }) => {
  await page.clock.install();
  let forbidden = false, denied = 0;
  await page.route('**/api/chats/user/1?compact=true', route => {
    if (forbidden) { denied++; return route.fulfill({ status: 403, json: { message: 'Synthetic access denied' } }); }
    return route.fulfill({ json: [dialog] });
  });
  await page.goto('/chats');
  await expect(page.getByRole('link', { name: /Test Peer/ })).toBeVisible();
  forbidden = true;
  await page.clock.runFor(6100);
  await expect.poll(() => denied).toBe(1);
  await page.clock.runFor(65000);
  expect(denied).toBe(1);
});

test('history recovers from a transient server failure without a focus change', async ({ page }) => {
  await page.clock.install();
  let failing = false, restored = 0, failures = 0;
  await page.route('**/api/chats/7/messages/page?*', route => {
    if (failing) { failures++; return route.fulfill({ status: 503, json: { message: 'Temporary history outage' } }); }
    return route.fulfill({ json: { items: restored
      ? [{ id: restored + 1, chatId: 7, sender: peer, text: `Recovered message ${restored}`, attachments: [] }]
      : [{ id: 1, chatId: 7, sender: peer, text: 'Before outage', attachments: [] }],
      hasMore: false, nextBefore: 1, clearedThroughMessageId: 0, recipientReadThrough: 0 } });
  });
  await page.goto('/chats/7');
  await expect(page.getByText('Before outage', { exact: true })).toBeVisible();
  failing = true;
  await page.clock.runFor(5100);
  await expect(page.getByRole('alert')).toContainText('Temporary history outage');
  expect(failures).toBe(1);
  await expect(page.getByText('Before outage', { exact: true })).toBeVisible();
  failing = false; restored = 1;
  await page.clock.runFor(11000);
  await expect(page.getByText('Recovered message 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Before outage', { exact: true })).toBeVisible();
  failing = true;
  await page.clock.runFor(5100);
  await expect.poll(() => failures).toBe(2);
  failing = false; restored = 2;
  await page.clock.runFor(11000);
  await expect(page.getByText('Recovered message 2', { exact: true })).toBeVisible();
});

for (const sentId of [3, 105]) {
test(`send acknowledgement cannot skip a peer message before its ID (${sentId})`, async ({ page }) => {
  await page.clock.install();
  let incoming = false;
  const cursors = [];
  const message = (id, text, sender = peer) => ({ id, chatId: 7, sender, text, attachments: [] });
  await page.route('**/api/chats/7/messages/page?*', route => {
    const after = new URL(route.request().url()).searchParams.get('after');
    if (after !== null) cursors.push(Number(after));
    const rows = incoming ? Array.from({ length: sentId - 1 }, (_, i) => i + 2 === sentId
      ? message(sentId, 'Own acknowledgement', { id: 1 })
      : message(i + 2, i === 0 ? 'Peer arrived before send' : `Catchup fixture ${i + 2}`)) : [message(1, 'Initial fixture')];
    const filtered = after === null ? rows : rows.filter(m => m.id > Number(after));
    return route.fulfill({ json: { items: filtered.slice(0, 50), hasMore: filtered.length > 50, nextBefore: 1 } });
  });
  await page.route('**/api/chats/messages', route => {
    incoming = true;
    return route.fulfill({ json: message(sentId, 'Own acknowledgement', { id: 1 }) });
  });
  await page.goto('/chats/7');
  await expect(page.getByText('Initial fixture', { exact: true })).toBeVisible();
  const composer = page.getByRole('textbox', { name: 'Сообщение', exact: true });
  await composer.fill('Own acknowledgement'); await composer.press('Enter');
  await expect(composer).toHaveValue('');
  await page.clock.runFor(5100);
  await expect(page.getByText('Peer arrived before send', { exact: true })).toBeVisible();
  expect(cursors[0]).toBe(1);
  if (sentId === 105) {
    await expect(page.getByText('Catchup fixture 104', { exact: true })).toBeVisible();
    expect(cursors.slice(0, 3)).toEqual([1, 51, 101]);
  }
});
}

for (const destination of ['/chats/8', '/chats']) {
test(`late microphone permission releases tracks after leaving the chat (${destination})`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    window.fixtureStopped = 0; window.fixtureRecorders = 0; window.fixtureMicRequested = false; window.fixtureMicRequests = 0;
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      getUserMedia: () => { window.fixtureMicRequests++; window.fixtureMicRequested = true; return new Promise(resolve => { window.fixtureReleaseMic = () => resolve({ getTracks: () => [{ stop: () => window.fixtureStopped++ }] }); }); },
    } });
    window.MediaRecorder = class {
      static isTypeSupported() { return true; }
      constructor() { window.fixtureRecorders++; this.state = 'inactive'; }
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; }
    };
  });
  await page.goto('/chats/7');
  await page.getByRole('textbox', { name: 'Сообщение', exact: true }).evaluate(el => { el.dataset.recordingFixture = 'original'; });
  await page.getByRole('button', { name: 'Записать голосовое', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixtureMicRequested)).toBe(true);
  await page.getByRole('button', { name: 'Записать голосовое', exact: true }).click();
  expect(await page.evaluate(() => window.fixtureMicRequests)).toBe(1);
  await page.evaluate(path => { history.pushState({}, '', path); dispatchEvent(new PopStateEvent('popstate')); }, destination);
  await expect(page.locator('[data-recording-fixture="original"]')).toBeHidden();
  await page.evaluate(() => window.fixtureReleaseMic());
  await expect.poll(() => page.evaluate(() => window.fixtureStopped)).toBe(1);
  expect(await page.evaluate(() => window.fixtureRecorders)).toBe(0);
});
}

test('theme updates the preserved desktop composer and survives reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/chats/7');
  const composer = page.getByRole('textbox', { name: 'Сообщение', exact: true });
  await composer.fill('theme draft');
  await composer.evaluate(el => { el.dataset.themeFixture = 'same'; });
  await page.getByRole('button', { name: /Настройки/ }).first().click();
  await page.getByRole('button', { name: /^Тема\s*›$/ }).click();
  await page.getByRole('button', { name: /^Белая/ }).click();
  await expect(composer).toHaveCSS('color', 'rgb(17, 24, 39)');
  await expect(composer).toHaveValue('theme draft');
  await expect(composer).toHaveAttribute('data-theme-fixture', 'same');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('appTheme')).mode)).toBe('white');
  await page.evaluate(() => { history.pushState({}, '', '/chats/7'); dispatchEvent(new PopStateEvent('popstate')); });
  await page.reload();
  await expect(composer).toHaveCSS('color', 'rgb(17, 24, 39)');
});

test('custom chat background updates the active conversation and survives reload', async ({ page }) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64');
  await page.route('https://images.unsplash.com/**', route => route.fulfill({ contentType: 'image/png', body: png }));
  page.on('dialog', dialog => dialog.accept());
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/chats/7');
  const composer = page.getByRole('textbox', { name: 'Сообщение', exact: true });
  await composer.fill('background draft');
  await page.getByRole('button', { name: /Настройки/ }).first().click();
  await page.getByRole('button', { name: /^Тема чатов/ }).click();
  await page.locator('input[type="file"][accept="image/*"]').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: png });
  const background = () => page.getByText('Synthetic message', { exact: true }).last().evaluate(el => {
    while (el && getComputedStyle(el).overflowY !== 'auto') el = el.parentElement;
    return el ? getComputedStyle(el).backgroundImage : '';
  });
  await expect.poll(background).toContain('data:image/png;base64,');
  await expect(composer).toHaveValue('background draft');
  await page.evaluate(() => { history.pushState({}, '', '/chats/7'); dispatchEvent(new PopStateEvent('popstate')); });
  await page.reload();
  await expect(page.getByText('Synthetic message', { exact: true }).last()).toBeVisible();
  await expect.poll(background).toContain('data:image/png;base64,');
});
