import { devices, expect, test } from '@playwright/test';

const owner = { id: 1, username: 'Gesture Owner', publicId: 'gesture_owner' };
const peer = { id: 2, username: 'Gesture Peer', publicId: 'gesture_peer' };
const rules = Object.fromEntries(['presence','email','birthday','forward','avatar','bio'].map(field => [field, { audience: 'EVERYONE', allow: [], deny: [] }]));
async function swipe(page, x1 = 15, y1 = 300, x2 = 160, y2 = 305) {
  await page.evaluate(([x1,y1,x2,y2]) => {
    const target = document.elementFromPoint(x1,y1) || document.body;
    const touch = (x,y) => new Touch({ identifier: 31, target, clientX: x, clientY: y, pageX: x, pageY: y });
    const emit = (type, active, changed) => target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: active, targetTouches: active, changedTouches: changed }));
    const first = touch(x1,y1), last = touch(x2,y2);
    emit('touchstart', [first], [first]); emit('touchmove', [last], [last]); emit('touchend', [], [last]);
  }, [x1,y1,x2,y2]);
}
for (const device of ['iPhone 13','Pixel 7']) test.describe(device, () => {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices[device];
  test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(user => { localStorage.setItem('user', JSON.stringify(user)); localStorage.setItem('authToken','synthetic-gesture-token'); }, owner);
    await page.route('**/api/**', async route => {
      const u = new URL(route.request().url()); if (!u.pathname.startsWith('/api/')) return route.continue();
      let data = {};
      if (u.pathname === '/api/chats/user/1') data = [{ chatId: 7, otherUser: peer, unreadCount: 0 }];
      if (u.pathname === '/api/chats/7') data = { chatId: 7, otherUser: peer };
      if (u.pathname === '/api/chats/7/messages/page') data = { items: [], hasMore: false, historyRevision: 1 };
      if (u.pathname === '/api/users/1/profile') data = owner;
      if (u.pathname === '/api/users/2/public-profile') data = peer;
      if (u.pathname === '/api/users/me/privacy') data = rules;
      await route.fulfill({ json: data });
    });
  });
  test('edge returns from peer profile to its chat, then to chats', async ({ page }) => {
    await page.goto('/chats/8');
    await page.goto('/chats');
    await swipe(page); await expect(page).toHaveURL(/\/chats$/);
    await page.getByRole('link', { name: /Gesture Peer/ }).tap();
    await expect(page).toHaveURL(/\/chats\/7$/);
    await swipe(page, 100, 300, 220, 305); await expect(page).toHaveURL(/\/chats\/7$/);
    await swipe(page, 15, 200, 15, 350); await expect(page).toHaveURL(/\/chats\/7$/);
    await page.getByRole('button', { name: /Gesture Peer/ }).tap();
    await expect(page.getByRole('button', { name: 'Закрыть информацию' })).toBeVisible();
    await swipe(page); await expect(page.getByRole('button', { name: 'Закрыть информацию' })).toHaveCount(0);
    await expect(page).toHaveURL(/\/chats\/7$/);
    await swipe(page); await expect(page).toHaveURL(/\/chats$/);
  });
  test('edge exits profile editing before leaving profile', async ({ page }) => {
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Изм.', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Отм.', exact: true })).toBeVisible();
    await swipe(page);
    await expect(page.getByRole('button', { name: 'Изм.', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/profile$/);
    await swipe(page);
    await expect(page).toHaveURL(/\/settings$/);
  });
  test('edge returns privacy field to privacy, then settings, but not between main tabs', async ({ page }) => {
    await page.goto('/settings');
    await swipe(page); await expect(page).toHaveURL(/\/settings$/);
    await page.getByRole('button', { name: 'Конфиденциальность' }).tap();
    await page.getByRole('button', { name: /Последнее посещение/ }).tap();
    await expect(page.getByRole('radio', { name: 'Никто' })).toBeVisible();
    await swipe(page); await expect(page.getByRole('button', { name: /Последнее посещение/ })).toBeVisible();
    await swipe(page); await expect(page.getByRole('button', { name: 'Конфиденциальность' })).toBeVisible();
    await swipe(page); await expect(page).toHaveURL(/\/settings$/);
  });
});
