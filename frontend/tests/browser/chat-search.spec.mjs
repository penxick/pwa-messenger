import { test, expect } from '@playwright/test';

const owner = { id: 1, username: 'Search Owner', publicId: 'search_owner' };
const peer = { id: 2, username: 'Search Peer', publicId: 'search_peer' };
const newcomer = { id: 3, username: 'Search Newcomer', publicId: 'search_new' };

async function setup(page) {
  const searches = [];
  const opens = [];
  await page.addInitScript(user => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-search-session');
  }, owner);
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    let data = {};
    if (path === '/api/chats/user/1') data = [{ chatId: 7, otherUser: peer, unreadCount: 0 }];
    else if (path === '/api/users/1/profile') data = owner;
    else if (path === '/api/users/search') {
      searches.push(Object.fromEntries(url.searchParams));
      data = [owner, peer, newcomer];
    } else if (path === '/api/chats/private/open') {
      opens.push(request.postDataJSON());
      data = { chatId: 8 };
    } else if (path === '/api/chats/7') data = { chatId: 7, otherUser: peer };
    else if (path === '/api/chats/8') data = { chatId: 8, otherUser: newcomer };
    else if (path.endsWith('/messages/page')) data = { items: [], hasMore: false, nextBefore: null, clearedThroughMessageId: 0, recipientReadThrough: 0 };
    else if (path.endsWith('/messages')) data = [];
    else if (path === '/api/presence/batch') data = { 2: true, 3: true };
    else if (path.startsWith('/api/presence/')) data = { online: true };
    else if (path.endsWith('/public-profile')) data = peer;
    await route.fulfill({ json: data });
  });
  await page.goto('/chats');
  await expect(page.getByRole('link', { name: /Search Peer/ })).toBeVisible();
  return { searches, opens, input: page.getByPlaceholder('Поиск по имени или @publicId') };
}

test('search coalesces rapid edits and normalizes public ID before requesting compact users', async ({ page }) => {
  const { searches, input } = await setup(page);
  // Pause the debounce timer so this tests coalescing without wall-clock races.
  await page.clock.install();
  await input.fill('@S');
  await page.clock.runFor(100);
  await input.fill('@Se');
  await page.clock.runFor(100);
  await input.fill(' @SEARCH ');
  await page.clock.runFor(279);
  expect(searches).toEqual([]);
  await page.clock.runFor(1);
  await expect.poll(() => searches.length).toBe(1);
  expect(searches[0]).toEqual({ query: 'search', requesterId: '1', compact: 'true' });
  await expect(page.getByText(peer.username, { exact: true })).toHaveCount(1);
  await expect(page.getByText(newcomer.username, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Search Owner @search_owner/ })).toHaveCount(0);
});

test('existing search result opens its chat without creating another private chat', async ({ page }) => {
  const { input, opens } = await setup(page);
  await input.fill('Search Peer');
  await page.getByRole('button', { name: /Search Peer @search_peer/ }).click();
  await expect(page).toHaveURL(/\/chats\/7$/);
  expect(opens).toEqual([]);
});

test('new public ID result opens an empty chat and records account-scoped recent search', async ({ page }) => {
  const { input, opens } = await setup(page);
  await input.fill('@search_new');
  await page.getByRole('button', { name: /Search Newcomer @search_new/ }).click();
  await expect(page).toHaveURL(/\/chats\/8$/);
  await expect(page.getByText('Сообщений пока нет', { exact: true })).toBeVisible();
  await expect(page.getByText(newcomer.username, { exact: true }).first()).toBeVisible();
  expect(opens).toEqual([{ currentUserId: 1, targetUserPublicId: 'search_new' }]);
  const recent = await page.evaluate(() => JSON.parse(localStorage.getItem('penx_search_recent_1')));
  expect(recent.map(person => person.id)).toEqual([3]);
});
