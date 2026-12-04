import { test, expect } from '@playwright/test';

for (const [device, viewport] of [['mobile', { width: 390, height: 844 }], ['desktop', { width: 1440, height: 900 }]]) {
test(`${device}: story reply opens the referenced story and preserves text after access is revoked`, async ({ page }) => {
  await page.setViewportSize(viewport);
  const owner = { id: 1, username: 'Owner' }, peer = { id: 2, username: 'Peer', publicId: 'peer' };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64');
  let available = true, mediaRequests = 0;
  await page.addInitScript(user => { localStorage.setItem('user', JSON.stringify(user)); localStorage.setItem('authToken', 'synthetic'); }, owner);
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/stories/42/reference') return route.fulfill({ json: available ? { available: true, authorId: 2, authorName: 'Peer', mediaType: 'image/png', description: 'Exact story' } : { available: false } });
    if (path === '/api/stories/42/thumbnail' || path === '/api/stories/42/media') { if (path.endsWith('/media')) mediaRequests++; return route.fulfill({ contentType: 'image/png', body: png }); }
    const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
    const message = { id: 1, chatId: 7, sender: owner, text: 'Reply remains', attachments: [], storyReplyId: 42, createdAt: '2026-11-20T12:00:00Z' };
    const data = path === '/api/chats/user/1' ? [chat] : path === '/api/chats/7' ? chat : path === '/api/chats/7/messages/page' ? { items: [message], hasMore: false, historyRevision: 1 } : {};
    return route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
  await expect(page.getByText('Reply remains')).toBeVisible();
  await page.getByRole('button', { name: /Ответ на историю/ }).click();
  await expect(page.getByRole('dialog', { name: 'История' })).toBeVisible();
  await expect(page.getByText('Exact story')).toBeVisible();
  expect(mediaRequests).toBeGreaterThan(0);
  const requestsBeforeRevoke = mediaRequests;
  await page.getByRole('button', { name: 'Закрыть историю' }).click();
  available = false;
  await page.getByRole('button', { name: /Ответ на историю/ }).click();
  await expect(page.getByText('История недоступна')).toBeVisible();
  await expect(page.getByText('Reply remains')).toBeVisible();
  expect(mediaRequests).toBe(requestsBeforeRevoke);
});
}

test('closing a deleted own story returns to the chat', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Owner' })); localStorage.setItem('authToken', 'synthetic'); });
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/stories/42/reference') return route.fulfill({ json: { storyId: 42, available: true, authorId: 1, authorName: 'Owner', mediaType: 'image/png' } });
    if (path === '/api/stories/42' && request.method() === 'DELETE') return route.fulfill({ status: 204 });
    if (path === '/api/stories/42/thumbnail' || path === '/api/stories/42/media') return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64') });
    const peer = { id: 2, username: 'Peer' }, chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
    return route.fulfill({ json: path === '/api/chats/user/1' ? [chat] : path === '/api/chats/7' ? chat : path === '/api/chats/7/messages/page' ? { items: [{ id: 1, chatId: 7, sender: peer, text: 'Reply remains', attachments: [], storyReplyId: 42, createdAt: '2026-11-20T12:00:00Z' }], hasMore: false } : {} });
  });
  await page.goto('/chats/7');
  await page.getByRole('button', { name: /Ответ на историю/ }).click();
  await expect(page.getByRole('dialog', { name: 'История' })).toBeVisible();
  await page.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'История' })).toHaveCount(0);
  await expect(page.getByText('Reply remains')).toBeVisible();
});
