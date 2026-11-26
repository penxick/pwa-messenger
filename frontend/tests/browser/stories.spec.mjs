import { test, expect, devices } from '@playwright/test';

const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64');
test('shares only after explicit confirmation with selected audience and exclusions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner' })); localStorage.setItem('authToken', 'synthetic-story-settings'); });
  let body = null;
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/stories' && request.method() === 'POST') { body = request.postData(); return route.fulfill({ json: {} }); }
    if (path === '/api/stories') return route.fulfill({ json: [] });
    if (path === '/api/groups/candidates') return route.fulfill({ json: [{ id: 2, username: 'Peer A', publicId: 'peer_a' }, { id: 3, username: 'Peer B', publicId: 'peer_b' }] });
    return route.fulfill({ json: path === '/api/chats/user/1' ? [] : {} });
  });
  await page.goto('/chats');
  await page.getByRole('button', { name: 'Создать историю' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Фото или видео из галереи' }).click();
  await (await chooser).setFiles({ name: 'story.png', mimeType: 'image/png', buffer: image });
  await page.getByRole('button', { name: 'Далее' }).click();
  await expect(page.getByText('Личный аккаунт')).toBeVisible();
  expect(body).toBeNull();
  await page.getByText('Выбранные пользователи', { exact: true }).click();
  await page.getByText('Peer A').click();
  await page.getByRole('button', { name: 'Готово' }).click();
  await page.getByRole('button', { name: /Добавить исключения/ }).click();
  await page.getByText('Peer B').click();
  await page.getByRole('button', { name: 'Готово' }).click();
  await page.getByRole('switch', { name: 'Опубликовать в моём профиле' }).check();
  expect(body).toBeNull();
  await page.getByRole('button', { name: 'Опубликовать историю' }).click();
  await expect.poll(() => body).not.toBeNull();
  expect(body).toMatch(/name="visibility"\r\n\r\nSELECTED/);
  expect(body).toMatch(/name="selectedUserIds"\r\n\r\n2/);
  expect(body).toMatch(/name="excludedUserIds"\r\n\r\n3/);
  expect(body).toMatch(/name="saveToProfile"\r\n\r\ntrue/);
});

test('story avatar remains centered in the ring with its plus visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner', avatarUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=' })); localStorage.setItem('authToken', 'synthetic-story-avatar'); });
  await page.route('**/api/**', async route => { const path = new URL(route.request().url()).pathname; if (!path.startsWith('/api/')) return route.continue(); return route.fulfill({ json: path === '/api/chats/user/1' || path === '/api/stories' ? [] : {} }); });
  await page.goto('/chats');
  const ring = page.locator('.penx-story-avatar').first(), picture = ring.locator('img'), plus = ring.locator('b');
  await expect(picture).toBeVisible(); await expect(plus).toBeVisible();
  const bounds = await ring.boundingBox(), photo = await picture.boundingBox();
  expect(Math.abs((bounds.x + bounds.width / 2) - (photo.x + photo.width / 2))).toBeLessThan(1);
  expect(Math.abs((bounds.y + bounds.height / 2) - (photo.y + photo.height / 2))).toBeLessThan(1);
});

test('selects and excludes users across multiple candidate pages', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner' })); localStorage.setItem('authToken', 'synthetic-paged-audience'); });
  let body;
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/groups/candidates') {
      const offset = Number(url.searchParams.get('offset'));
      return route.fulfill({ json: Array.from({ length: Math.max(0, Math.min(50, 101 - offset)) }, (_, i) => ({ id: offset + i + 2, username: `Contact ${offset + i + 1}` })) });
    }
    if (url.pathname === '/api/stories' && route.request().method() === 'POST') { body = route.request().postData(); return route.fulfill({ json: {} }); }
    return route.fulfill({ json: url.pathname === '/api/stories' || url.pathname === '/api/chats/user/1' ? [] : {} });
  });
  await page.goto('/chats'); await page.getByRole('button', { name: 'Создать историю' }).click();
  const chooser = page.waitForEvent('filechooser'); await page.getByRole('button', { name: 'Фото или видео из галереи' }).click();
  await (await chooser).setFiles({ name: 'story.png', mimeType: 'image/png', buffer: image }); await page.getByRole('button', { name: 'Далее' }).click();
  await page.getByText('Выбранные пользователи', { exact: true }).click();
  await page.getByRole('button', { name: 'Загрузить ещё' }).click();
  await expect(page.getByText('Contact 51', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Загрузить ещё' }).click();
  await page.getByText('Contact 101', { exact: true }).click(); await page.getByRole('button', { name: 'Готово' }).click();
  await page.getByRole('button', { name: /Добавить исключения/ }).click();
  await page.getByText('Contact 1', { exact: true }).click(); await page.getByRole('button', { name: 'Готово' }).click();
  await page.getByRole('button', { name: 'Опубликовать историю' }).click();
  await expect.poll(() => body).toBeTruthy();
  expect(body).toMatch(/name="selectedUserIds"\r\n\r\n102/);
  expect(body).toMatch(/name="excludedUserIds"\r\n\r\n2/);
});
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
    await page.getByRole('button', { name: 'Далее' }).click();
    await expect(page.getByRole('dialog', { name: 'Поделиться историей' })).toBeVisible();
    expect(published).toBe(0);
    await page.getByRole('button', { name: 'Опубликовать историю' }).click();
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
