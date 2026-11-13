import { test, expect } from '@playwright/test';

// Inspect the real development QueryClient without adding debug hooks to the app.
test.skip(({ baseURL }) => new URL(baseURL).port === '5180', 'Source-module cache inspection runs on Vite; production UI clear/denied is covered by shell.spec.');

async function setup(page, withOlder = false) {
  const state = { denied: 0, cleared: 0, clearRequests: [], olderSeen: false };
  const peer = { id: 2, username: 'Cache Peer', publicId: 'cache_peer' };
  const message = { id: 1, chatId: 7, sender: peer, text: 'Synthetic cached history', attachments: [] };
  await page.addInitScript(message => {
    localStorage.setItem('user', JSON.stringify({ id: 1, username: 'Cache Owner' }));
    localStorage.setItem('authToken', 'synthetic-cache-only');
    localStorage.setItem('penx_visible_cache_v2_1_messages_7', JSON.stringify({ time: Date.now(), data: [message] }));
  }, message);
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    let data = {};
    if (path === '/api/chats/user/1') data = [{ chatId: 7, otherUser: peer }];
    else if (path === '/api/chats/7') data = { chatId: 7, otherUser: peer };
    else if (path.endsWith('/messages/page')) {
      if (url.searchParams.has('before')) state.olderSeen = true;
      // In older-first cases, head polls keep their old response until older is requested.
      const changed = !withOlder || state.olderSeen;
      const cleared = changed ? state.cleared : 0;
      if (!url.searchParams.has('category') && changed && state.denied) return route.fulfill({ status: state.denied, json: { message: 'Synthetic access denied' } });
      if (cleared && !url.searchParams.has('category')) state.clearRequests.push(url.searchParams.has('before') ? 'older' : 'head');
      const items = cleared ? (url.searchParams.has('before') ? [{ ...message, id: 6, text: 'Synthetic allowed older-page result' }] : []) : [message];
      data = { items, hasMore: withOlder && !cleared && !url.searchParams.has('before') && !url.searchParams.has('category'), nextBefore: 1, clearedThroughMessageId: cleared };
    } else if (path === '/api/users/1/profile') data = { id: 1 };
    else if (path.endsWith('/public-profile')) data = peer;
    return route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
  await expect(page.getByText(message.text, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Cache Peer/ }).click();
  await expect(page.getByRole('complementary')).toBeVisible();
  await expect.poll(() => snapshot(page).then(value => value.materials)).toBeGreaterThan(0);
  await page.evaluate(async () => {
    const { queryClient } = await import('/src/api/queryClient.js');
    const { endSession } = await import('/src/api/session.js');
    const value = { pages: [{ items: [{ id: 1, text: 'Synthetic cached category' }], hasMore: false }], pageParams: [null] };
    for (const [category, cursor] of [['files', 0], ['links', 3], ['audio', 3], ['media', 5], ['media', 9]]) {
      queryClient.setQueryData(['account', '1', 'materials', 7, category, cursor], value);
    }
    queryClient.setQueryData(['account', '2', 'materials', 7, 'media', 0], value);
    queryClient.setQueryData(['account', '1', 'materials', 8, 'media', 0], value);
    window.cacheAbortObserved = false;
    window.cachePendingDone = queryClient.fetchQuery({ queryKey: ['account', '1', 'materials', 7, 'files', 1],
      queryFn: ({ signal }) => {
        signal.addEventListener('abort', () => {
          window.cacheAbortObserved = true;
          if (window.cacheLogoutDuringAbort) queueMicrotask(endSession);
          if (window.cacheSendDuringAbort) queueMicrotask(() => {
            queryClient.setQueryData(['account', '1', 'history', '7'], current => ({ ...current,
              items: [...current.items, { id: 6, chatId: 7, sender: { id: 1 }, text: 'Concurrent cached send', attachments: [] }] }));
          });
        });
        // Deliberately ignore cancellation: its eventual result must not repopulate the cache.
        return new Promise(resolve => { window.finishCacheRequest = () => resolve(value); });
      } }).catch(() => {});
  });
  return state;
}

async function refreshHistory(page) {
  await page.evaluate(async () => {
    const { queryClient, accountKey } = await import('/src/api/queryClient.js');
    await queryClient.refetchQueries({ queryKey: accountKey(1, 'history', 7), exact: true });
  });
}

async function snapshot(page) {
  return page.evaluate(async () => {
    const { queryClient, accountKey } = await import('/src/api/queryClient.js');
    const all = queryClient.getQueryCache().getAll();
    const materials = all.filter(query => query.queryKey[1] === '1' && query.queryKey[2] === 'materials' && String(query.queryKey[3]) === '7');
    const history = queryClient.getQueryData(accountKey(1, 'history', 7));
    const historyQuery = queryClient.getQueryCache().find({ queryKey: accountKey(1, 'history', 7), exact: true });
    return { historyItems: history?.items?.length || 0, denied: history?.accessDenied === true,
      resetStateItems: historyQuery?.resetState?.data?.items?.length || 0,
      materials: materials.length, obsolete: materials.filter(query => Number(query.queryKey[5] || 0) < 5).length,
      current: Boolean(queryClient.getQueryData(['account', '1', 'materials', 7, 'media', 5])),
      future: Boolean(queryClient.getQueryData(['account', '1', 'materials', 7, 'media', 9])),
      otherAccount: Boolean(queryClient.getQueryData(['account', '2', 'materials', 7, 'media', 0])),
      otherChat: Boolean(queryClient.getQueryData(['account', '1', 'materials', 8, 'media', 0])),
      aborted: window.cacheAbortObserved };
  });
}

for (const status of [403, 404]) {
  test(`history ${status} releases revoked Query data and aborts pending materials`, async ({ page }) => {
    const state = await setup(page);
    state.denied = status;
    await refreshHistory(page);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect.poll(() => snapshot(page)).toMatchObject({ historyItems: 0, resetStateItems: 0, denied: true, materials: 0, aborted: true, otherAccount: true, otherChat: true });
    await page.evaluate(async () => { window.finishCacheRequest(); await window.cachePendingDone; });
    expect(await snapshot(page)).toMatchObject({ historyItems: 0, denied: true, materials: 0 });
    state.denied = 0;
    await page.getByRole('button', { name: 'Повторить', exact: true }).click();
    await expect(page.getByText('Synthetic cached history', { exact: true })).toBeVisible();
  });
}

test('logout during older-page cleanup cannot recreate the ended account cache', async ({ page }) => {
  const state = await setup(page, true);
  await page.evaluate(() => { window.cacheLogoutDuringAbort = true; });
  state.cleared = 5;
  await page.getByRole('button', { name: 'Загрузить предыдущие сообщения', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  const retained = await page.evaluate(async () => {
    const { queryClient } = await import('/src/api/queryClient.js');
    return queryClient.getQueryCache().getAll().filter(query => query.queryKey[0] === 'account' && query.queryKey[1] === '1').length;
  });
  expect(retained).toBe(0);
});

test('advanced clear removes only obsolete materials, including late results', async ({ page }) => {
  const state = await setup(page);
  await page.evaluate(() => { window.cacheSendDuringAbort = true; });
  state.cleared = 5;
  await refreshHistory(page);
  await expect(page.getByText('Synthetic cached history', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Concurrent cached send', { exact: true })).toBeVisible();
  await expect.poll(() => snapshot(page)).toMatchObject({ obsolete: 0, resetStateItems: 0, aborted: true, current: true, future: true, otherAccount: true, otherChat: true });
  await page.evaluate(async () => { window.finishCacheRequest(); await window.cachePendingDone; });
  expect(await snapshot(page)).toMatchObject({ obsolete: 0, current: true, future: true });
});

test('older page can first discover a clear without retaining obsolete materials', async ({ page }) => {
  const state = await setup(page, true);
  state.cleared = 5;
  await page.getByRole('button', { name: 'Загрузить предыдущие сообщения', exact: true }).click();
  await expect(page.getByText('Synthetic cached history', { exact: true })).toHaveCount(0);
  expect(state.clearRequests[0]).toBe('older');
  await refreshHistory(page);
  await expect.poll(() => snapshot(page)).toMatchObject({ obsolete: 0, resetStateItems: 0, aborted: true, current: true, future: true, otherAccount: true, otherChat: true });
  await page.evaluate(async () => { window.finishCacheRequest(); await window.cachePendingDone; });
  expect(await snapshot(page)).toMatchObject({ obsolete: 0 });
});

for (const status of [403, 404]) {
  test(`older ${status} revokes cached history before the next head poll`, async ({ page }) => {
    const state = await setup(page, true);
    state.denied = status;
    await page.getByRole('button', { name: 'Загрузить предыдущие сообщения', exact: true }).click();
    await expect(page.getByText('Synthetic access denied', { exact: true }).first()).toBeVisible();
    expect(await snapshot(page)).toMatchObject({ historyItems: 0, resetStateItems: 0, denied: true, materials: 0, aborted: true, otherAccount: true, otherChat: true });
  });
}
