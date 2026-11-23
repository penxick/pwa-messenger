import { test, expect } from '@playwright/test';

test('429 keeps the rejected text and new typing, blocks retries, and permits a later send', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = { id: 1, username: 'Rate Fixture' };
  const peer = { id: 2, username: 'Rate Peer', publicId: 'rate_peer' };
  const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
  const sends = [];
  let rejectFirst;
  const firstResponse = new Promise(resolve => { rejectFirst = resolve; });
  await page.addInitScript(user => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-rate-session');
  }, owner);
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    let data = {};
    if (url.pathname === '/api/chats/user/1') data = [chat];
    if (url.pathname === '/api/chats/7') data = chat;
    if (url.pathname === '/api/chats/7/messages/page') data = { items: [], hasMore: false, historyRevision: 1 };
    if (url.pathname === '/api/chats/messages') {
      const payload = route.request().postDataJSON();
      sends.push(payload);
      if (sends.length === 1) {
        await firstResponse;
        return route.fulfill({ status: 429, headers: { 'Retry-After': '2' }, json: { message: 'limit' } });
      }
      data = { id: 40, chatId: 7, sender: owner, text: payload.text, attachments: [], createdAt: new Date().toISOString() };
    }
    await route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
  const input = page.getByRole('textbox', { name: 'Сообщение' });
  const send = page.getByRole('button', { name: 'Отправить', exact: true });
  await input.fill('Первый текст');
  await send.click();
  await expect.poll(() => sends.length).toBe(1);
  await input.fill('Новый текст');
  rejectFirst();
  await expect(input).toHaveValue('Первый текст\nНовый текст');
  await expect(page.getByRole('alert')).toContainText('Слишком много сообщений');
  await expect(send).toBeDisabled();
  await input.press('Enter');
  expect(sends).toHaveLength(1);
  await expect(send).toBeEnabled({ timeout: 5000 });
  await send.click();
  await expect.poll(() => sends.length).toBe(2);
  expect(sends[1].text).toBe('Первый текст\nНовый текст');
});
