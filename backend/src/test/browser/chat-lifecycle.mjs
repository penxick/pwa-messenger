import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { startBrowserFixture } from './browser-fixture.mjs';
const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const fixture = await startBrowserFixture();
let browser, removedChat = null;
const errors = [];
const trace = [];
function expectedOldPath(url) {
  const path = new URL(url).pathname, base = `/api/chats/${removedChat}`;
  return removedChat && (path === base || path.startsWith(base + '/'))
    && /^\/api\/chats\/\d+(?:\/messages\/page|\/read\/\d+)?$/.test(path);
}
function watch(page) {
  page.on('pageerror', () => errors.push('Uncaught page error'));
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith('/api/chats') || path === '/api/users/search') trace.push({ method: response.request().method(), path, status: response.status() });
    if (path.startsWith('/api/') && response.status() >= 400 && !(expectedOldPath(response.url()) && [403, 404].includes(response.status()))) errors.push(`${response.request().method()} ${path} ${response.status()}`);
  });
  page.on('console', message => {
    if (message.type() === 'error' && !(message.location().url && expectedOldPath(message.location().url) && /403|404/.test(message.text()))) errors.push('Unexpected console error');
  });
}
async function session(key, viewport) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(account => {
    localStorage.setItem('user', JSON.stringify(account.user)); localStorage.setItem('authToken', account.token);
  }, JSON.parse(process.env[key]));
  const page = await context.newPage(); watch(page); await page.goto(`${fixture.origin}/chats`);
  return { context, page };
}
const link = (page, name) => page.getByRole('link', { name: new RegExp(name) });
async function menu(page, name) {
  await link(page, name).click({ button: 'right' });
  return page.getByRole('dialog', { name: 'Действия с чатом', exact: true });
}
async function toggle(page, name, label) {
  const actions = await menu(page, name); await actions.getByRole('button', { name: new RegExp(label) }).click();
  await expect(actions).toBeHidden();
}
async function row(page, chatId) {
  return page.evaluate(async id => {
    const user = JSON.parse(localStorage.getItem('user'));
    const response = await fetch(`/api/chats/user/${user.id}?compact=true`, { headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` } });
    if (!response.ok) throw new Error('Synthetic state inspection failed');
    return (await response.json()).find(chat => String(chat.chatId) === String(id)) || null;
  }, chatId);
}
async function freshList(page) {
  const pending = page.waitForResponse(response => /^\/api\/chats\/user\/\d+$/.test(new URL(response.url()).pathname)
    && response.request().method() === 'GET');
  await page.reload();
  const response = await pending; assert.equal(response.status(), 200);
  return response.json();
}
async function send(page, text) {
  const composer = page.getByRole('textbox', { name: 'Сообщение', exact: true });
  await composer.fill(text); await composer.press('Enter'); await expect(composer).toHaveValue('');
}
async function remove(page, peer, everyone) {
  const actions = await menu(page, peer); await actions.getByRole('button', { name: /Удалить/ }).click();
  const confirmation = page.getByRole('dialog', { name: 'Удалить чат', exact: true });
  await confirmation.getByRole('button', { name: everyone ? `Удалить у меня и ${peer}` : 'Удалить только у себя', exact: true }).click();
  await expect(confirmation).toBeHidden(); await expect(link(page, peer)).toHaveCount(0);
}
async function openNew(page) {
  const input = page.getByPlaceholder('Поиск по имени или @publicId');
  await input.fill('@lifecycleb');
  const result = page.getByRole('button', { name: /lifecycleb @lifecycleb/ }).filter({ has: page.locator('strong') });
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === '/api/chats/private/open' && r.request().method() === 'POST'),
    result.click(),
  ]);
  assert.equal(response.status(), 200);
  await expect(page).toHaveURL(/\/chats\/\d+$/);
  await expect(page.getByText('Сообщений пока нет', { exact: true })).toBeVisible();
  return Number(new URL(page.url()).pathname.split('/').at(-1));
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const accountA = await session('PENX_UI_A_JSON', { width: 1440, height: 900 });
  const { page: b } = await session('PENX_UI_B_JSON', { width: 390, height: 844 });
  const a = accountA.page;
  await a.bringToFront(); const openStart = performance.now(); const initial = await openNew(a);
  const openMs = performance.now() - openStart;
  await b.bringToFront();
  assert.equal((await freshList(b)).some(chat => Number(chat.chatId) === initial), false);
  await expect(link(b, 'lifecyclea')).toHaveCount(0);
  await a.bringToFront(); const deliveryStart = performance.now(); await send(a, 'Lifecycle first message');
  await b.bringToFront(); await expect(link(b, 'lifecyclea')).toContainText('Lifecycle first message', { timeout: 15000 });
  const deliveryMs = performance.now() - deliveryStart;
  const badge = b.getByLabel('1 непрочитанных сообщений', { exact: true });
  await expect(badge).toBeVisible(); await expect(badge).toHaveCSS('background-color', 'rgb(160, 32, 240)');
  await toggle(b, 'lifecyclea', 'Выключить уведомления'); await b.reload();
  await expect(badge).toBeVisible(); await expect(badge).toHaveCSS('background-color', 'rgb(88, 98, 115)');
  assert.equal((await row(b, initial)).notificationsMuted, true);
  await link(b, 'lifecyclea').click(); await expect(b.getByText('Lifecycle first message', { exact: true }).last()).toBeVisible();
  await expect.poll(async () => (await row(b, initial)).unreadCount).toBe(0);
  await b.getByRole('button', { name: '←', exact: true }).click();
  await expect(badge).toHaveCount(0, { timeout: 15000 });
  await link(b, 'lifecyclea').click();
  await a.bringToFront(); await expect(a.getByTitle('Прочитано', { exact: true }).last()).toBeVisible({ timeout: 15000 });
  await a.getByRole('button', { name: 'Назад к чатам', exact: true }).click();
  const a2 = await accountA.context.newPage(); watch(a2); await a2.goto(`${fixture.origin}/chats`);
  await expect(link(a2, 'lifecycleb')).toBeVisible(); await a.bringToFront();
  await toggle(a, 'lifecycleb', 'Закрепить'); await toggle(a, 'lifecycleb', 'Выключить уведомления');
  await a.reload(); await expect(a.getByTitle('Закреплено')).toBeVisible();
  assert.equal((await row(a, initial)).pinned, true); assert.equal((await row(a, initial)).notificationsMuted, true);
  await a2.bringToFront(); await expect(a2.getByTitle('Закреплено')).toBeVisible({ timeout: 15000 });
  let actions = await menu(a2, 'lifecycleb'); await expect(actions.getByRole('button', { name: /Включить уведомления/ })).toBeVisible();
  await actions.getByRole('button', { name: /Включить уведомления/ }).click();
  await toggle(a2, 'lifecycleb', 'Открепить'); await a2.reload();
  assert.equal((await row(a2, initial)).pinned, false); assert.equal((await row(a2, initial)).notificationsMuted, false);
  await expect(a2.getByTitle('Закреплено')).toHaveCount(0);
  actions = await menu(a2, 'lifecycleb');
  await expect(actions.getByRole('button', { name: /Закрепить/ })).toBeVisible();
  await expect(actions.getByRole('button', { name: /Выключить уведомления/ })).toBeVisible();
  await a2.close(); await a.bringToFront(); await a.goto(`${fixture.origin}/chats/${initial}`);
  await remove(a, 'lifecycleb', false);
  assert.equal(await row(a, initial), null);
  await b.bringToFront(); await expect(b.getByText('Lifecycle first message', { exact: true }).last()).toBeVisible();
  await send(b, 'Lifecycle resumed message');
  await a.bringToFront(); await expect(link(a, 'lifecycleb')).toBeVisible({ timeout: 15000 });
  await link(a, 'lifecycleb').click(); await expect(a.getByText('Lifecycle resumed message', { exact: true }).last()).toBeVisible({ timeout: 15000 });
  await expect(a.getByText('Lifecycle first message', { exact: true })).toHaveCount(0);
  removedChat = initial; await remove(a, 'lifecycleb', true);
  await b.bringToFront(); await expect(b.getByText('Lifecycle first message', { exact: true }).last()).not.toBeVisible({ timeout: 15000 });
  await expect(b.getByText('Lifecycle resumed message', { exact: true }).last()).not.toBeVisible();
  assert.equal(await row(b, initial), null);
  await b.getByRole('button', { name: '←', exact: true }).click();
  await expect(link(b, 'lifecyclea')).toHaveCount(0, { timeout: 15000 });
  await a.bringToFront();
  const recreated = await openNew(a); assert.notEqual(recreated, initial);
  await b.bringToFront();
  assert.equal((await freshList(b)).some(chat => Number(chat.chatId) === recreated), false);
  await expect(link(b, 'lifecyclea')).toHaveCount(0);
  await a.bringToFront(); await send(a, 'Lifecycle recreated message');
  await b.bringToFront(); await expect(link(b, 'lifecyclea')).toContainText('Lifecycle recreated message', { timeout: 15000 });
  await link(b, 'lifecyclea').click(); await expect(b.getByText('Lifecycle recreated message', { exact: true }).last()).toBeVisible();
  await expect(b.getByText('Lifecycle first message', { exact: true })).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log(`REAL_LIFECYCLE_OK initial=${initial} recreated=${recreated} openMs=${openMs.toFixed(1)} deliveryMs=${deliveryMs.toFixed(1)} single_observations_only`);
} catch (error) {
  console.log('SYNTHETIC_LIFECYCLE_TRACE', JSON.stringify(trace.slice(-25)));
  throw error;
} finally {
  if (browser) await browser.close();
  await fixture.close();
}
