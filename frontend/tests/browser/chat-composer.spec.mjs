import { test, expect } from '@playwright/test';

test.use({ locale: 'en-US', timezoneId: 'Asia/Krasnoyarsk' });

test('groups calendar dates locally and preserves new input during an in-flight send', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = { id: 1, username: 'Compose Fixture' };
  const peer = { id: 2, username: 'Compose Peer', publicId: 'compose_peer' };
  const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
  const creations = [
    { id: 10, createdAt: '2026-11-20T16:15:00', text: 'Before midnight' },
    { id: 11, createdAt: '2026-11-20T18:31:00', text: 'After midnight' },
    { id: 12, createdAt: '2026-11-21T03:48:00Z', text: 'Same day' },
  ].map(message => ({ ...message, sender: peer, chatId: 7, attachments: [] }));
  const sends = [];
  let releaseFirst;
  const firstSend = new Promise(resolve => { releaseFirst = resolve; });

  await page.addInitScript(user => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-compose-session');
  }, owner);
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    let data = {};
    if (url.pathname === '/api/chats/user/1') data = [chat];
    if (url.pathname === '/api/chats/7') data = chat;
    if (url.pathname === '/api/chats/7/messages/page') {
      const older = url.searchParams.has('before');
      data = {
        items: older ? [creations[0]] : url.searchParams.has('after') || url.searchParams.has('category') ? [] : creations.slice(1),
        hasMore: !older && !url.searchParams.has('after') && !url.searchParams.has('category'),
        nextBefore: older ? 10 : 11,
        historyRevision: 1,
      };
    }
    if (url.pathname === '/api/chats/messages') {
      const payload = route.request().postDataJSON();
      sends.push(payload);
      if (sends.length === 1) await firstSend;
      data = { id: 12 + sends.length, text: payload.text, chatId: 7, sender: owner, attachments: [], createdAt: '2026-11-21T18:30:00Z' };
    }
    await route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
  await expect(page.locator('.penx-chat-day')).toHaveText(['21 ноября']);
  await expect(page.locator('[data-message-id="11"]')).toContainText('01:31');
  const olderPage = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/chats/7/messages/page' && url.searchParams.has('before');
  });
  await page.getByRole('button', { name: 'Загрузить предыдущие сообщения', exact: true }).click();
  await olderPage;
  await expect(page.locator('.penx-chat-day')).toHaveText(['20 ноября', '21 ноября']);
  await expect(page.locator('[data-message-id="10"]')).toContainText('23:15');
  const composer = page.getByRole('textbox', { name: 'Сообщение' });
  await composer.fill('Первая строка');
  await composer.press('End');
  await composer.press('Shift+Enter');
  await page.keyboard.insertText('Вторая строка');
  await expect(composer).toHaveValue('Первая строка\nВторая строка');
  await composer.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  expect(sends).toHaveLength(0);
  await composer.press('Enter');
  await expect.poll(() => sends.length).toBe(1);
  await expect(composer).toHaveValue('');
  await composer.fill('Следующий черновик');
  await composer.press('Enter');
  expect(sends).toHaveLength(1);
  releaseFirst();
  await expect(page.getByText('Первая строка Вторая строка', { exact: true })).toBeVisible();
  await expect(composer).toHaveValue('Следующий черновик');
  await composer.press('Enter');
  await expect.poll(() => sends.length).toBe(2);
  expect(sends[0].text).toBe('Первая строка\nВторая строка');
  expect(sends[1].text).toBe('Следующий черновик');
  expect(sends[1].clientRequestId).not.toBe(sends[0].clientRequestId);
  await expect(page.locator('.penx-chat-day')).toHaveText(['20 ноября', '21 ноября', '22 ноября']);
  await page.getByRole('button', { name: /Compose Peer/ }).click();
  for (const tab of ['Медиа', 'Файлы', 'Ссылки', 'Голос']) {
    await expect(page.getByRole('button', { name: tab, exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Закрыть информацию' }).click();
  await expect(composer).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { value: 525, configurable: true });
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  const composerBounds = await composer.boundingBox();
  expect(composerBounds.y + composerBounds.height).toBeLessThan(525);
  expect(composerBounds.y).toBeGreaterThan(440);
});
