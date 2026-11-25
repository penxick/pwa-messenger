import { test, expect, devices } from '@playwright/test';

const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64');
for (const [name, viewport] of [['mobile', devices['iPhone 13'].viewport], ['desktop', { width: 1440, height: 900 }]]) {
  test(`${name}: publication requires confirmation and story media loads only on open`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner' }));
      localStorage.setItem('authToken', 'synthetic-stories');
    });
    let published = 0, mediaRequests = 0;
    await page.route('**/api/**', async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (!path.startsWith('/api/')) return route.continue();
      if (path === '/api/stories' && request.method() === 'POST') { published++; return route.fulfill({ json: {} }); }
      if (path === '/api/stories') return route.fulfill({ json: [{ authorId: 2, authorName: 'Peer', stories: [{ id: 9, mediaType: 'image/png', createdAt: '2026-11-25T00:00:00Z', viewed: false }] }] });
      if (path === '/api/stories/9/media') { mediaRequests++; return route.fulfill({ contentType: 'image/png', body: image }); }
      return route.fulfill({ json: path === '/api/chats/user/1' ? [] : {} });
    });
    await page.goto('/chats');
    await expect(page.getByText('Моя история')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Peer' })).toBeVisible();
    expect(mediaRequests).toBe(0);
    await page.getByRole('button', { name: 'Создать историю' }).click();
    await expect(page.getByRole('dialog', { name: 'Источник истории' })).toBeVisible();
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Фото или видео из галереи' }).click();
    await (await chooserPromise).setFiles({ name: 'story.png', mimeType: 'image/png', buffer: image });
    await expect(page.getByText('Новая история')).toBeVisible();
    expect(published).toBe(0);
    await page.getByPlaceholder('Описание').fill('Synthetic description');
    await page.getByRole('button', { name: 'Опубликовать' }).click();
    await expect.poll(() => published).toBe(1);
    await expect(page.getByText('Новая история')).toHaveCount(0);
    await page.getByRole('button', { name: 'Peer' }).click();
    await expect.poll(() => mediaRequests).toBeGreaterThan(0);
    await expect(page.getByPlaceholder('Ответить на историю')).toBeVisible();
    if (name === 'mobile') {
      const media = page.locator('.penx-story-media');
      await media.evaluate(element => {
        const touch = new Touch({ identifier: 1, target: element, clientX: 200, clientY: 250 });
        element.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch], changedTouches: [touch] }));
      });
      await page.waitForTimeout(450);
      await media.evaluate(element => {
        const touch = new Touch({ identifier: 1, target: element, clientX: 200, clientY: 250 });
        element.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [touch] }));
        element.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 350 }));
      });
      await expect(page.getByPlaceholder('Ответить на историю')).toBeVisible();
    }
  });
}

test('loads further authors and viewers without duplicate viewers', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner' }));
    localStorage.setItem('authToken', 'synthetic-stories');
  });
  const own = { authorId: 1, authorName: 'Owner', stories: [{ id: 1, mediaType: 'image/png', createdAt: '2026-11-25T00:00:00Z' }] };
  const authors = [own, ...Array.from({ length: 29 }, (_, i) => ({ authorId: i + 2, authorName: `Peer ${i}`, stories: [{ id: i + 2, mediaType: 'image/png', createdAt: '2026-11-25T00:00:00Z' }] }))];
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/stories') return route.fulfill({ json: url.searchParams.get('offset') === '30' ? [{ authorId: 90, authorName: 'Later author', stories: [{ id: 90 }] }] : authors });
    if (url.pathname === '/api/stories/1/views' && route.request().method() === 'GET') {
      const start = Number(url.searchParams.get('offset'));
      return route.fulfill({ json: start ? [{ id: 50, name: 'Viewer 50' }, { id: 51, name: 'Viewer 51' }] : Array.from({ length: 50 }, (_, i) => ({ id: i + 1, name: `Viewer ${i + 1}` })) });
    }
    if (url.pathname === '/api/stories/1/media') return route.fulfill({ contentType: 'image/png', body: image });
    return route.fulfill({ json: url.pathname === '/api/chats/user/1' ? [] : {} });
  });
  await page.goto('/chats');
  await page.getByRole('button', { name: 'Ещё истории' }).click();
  await expect(page.getByText('Later author')).toBeVisible();
  await page.getByRole('button', { name: /Моя история/ }).click();
  await page.getByRole('button', { name: /Просмотры/ }).click();
  await expect(page.getByText('Viewer 50', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Загрузить ещё' }).click();
  await expect(page.getByText('Viewer 51', { exact: true })).toBeVisible();
  await expect(page.getByText('Viewer 50', { exact: true })).toHaveCount(1);
});

test('requests compatible video only when the original cannot be played', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner' }));
    localStorage.setItem('authToken', 'synthetic-stories');
  });
  let originals = 0, conversions = 0;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/stories') return route.fulfill({ json: [{ authorId: 2, authorName: 'Video peer', stories: [{ id: 9, mediaType: 'video/webm', createdAt: '2026-11-25T00:00:00Z' }] }] });
    if (path === '/api/stories/9/media') { originals++; return route.fulfill({ contentType: 'video/webm', body: 'invalid-video' }); }
    if (path === '/api/stories/9/compatible') { conversions++; return route.fulfill({ status: 503, body: '' }); }
    return route.fulfill({ json: path === '/api/chats/user/1' ? [] : {} });
  });
  await page.goto('/chats');
  await expect(page.getByRole('button', { name: 'Video peer' })).toBeVisible();
  expect(conversions).toBe(0);
  await page.getByRole('button', { name: 'Video peer' }).click();
  await expect.poll(() => conversions).toBe(1);
  expect(originals).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: /Не удалось загрузить историю/ })).toBeVisible();
  await page.getByRole('button', { name: /Не удалось загрузить историю/ }).click();
  await expect.poll(() => conversions).toBe(2);
});

test('story authors are not retained after changing account', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('user')) {
      localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner' }));
      localStorage.setItem('authToken', 'synthetic-first');
    }
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/stories') {
      const second = (route.request().headers().authorization || '').includes('synthetic-second');
      return route.fulfill({ json: [{ authorId: second ? 4 : 3, authorName: second ? 'Second account peer' : 'First account peer', stories: [{ id: second ? 4 : 3 }] }] });
    }
    return route.fulfill({ json: path.startsWith('/api/chats/user/') ? [] : {} });
  });
  await page.goto('/chats');
  await expect(page.getByText('First account peer')).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem('user', JSON.stringify({ id: 2, username: 'Second' }));
    localStorage.setItem('authToken', 'synthetic-second');
  });
  await page.reload();
  await expect(page.getByText('Second account peer')).toBeVisible();
  await expect(page.getByText('First account peer')).toHaveCount(0);
});
