import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { startBrowserFixture } from './browser-fixture.mjs';
const require = createRequire(resolve('../frontend/package.json'));
const { chromium, expect } = require('@playwright/test');
const account = JSON.parse(process.env.PENX_UI_A_JSON);
const ids = JSON.parse(process.env.PENX_PIN_IDS);
const fixture = await startBrowserFixture();
let browser, mutations = 0;
const errors = [];
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(value => { localStorage.setItem('user',JSON.stringify(value.user));localStorage.setItem('authToken',value.token); },account);
  const page = await context.newPage();
  page.on('pageerror', () => errors.push('Unexpected page exception'));
  page.on('console', message => { if(message.type() === 'error') errors.push('Unexpected console error'); });
  page.on('request', request => { if(request.method() === 'PUT' && /\/pin$/.test(new URL(request.url()).pathname)) mutations++; });
  page.on('response', response => { const path = new URL(response.url()).pathname;if(path.startsWith('/api/') && response.status() >= 400) errors.push(`${path} ${response.status()}`); });
  async function rows() {
    return page.evaluate(async id => {
      const response = await fetch(`/api/chats/user/${id}?compact=true`,{ headers:{ Authorization:`Bearer ${localStorage.getItem('authToken')}` } });
      if(!response.ok) throw new Error('Pin list denied');return response.json();
    },account.user.id);
  }
  async function order(expected, count) {
    await expect.poll(async () => (await rows()).map(row => row.chatId)).toEqual(expected);
    await expect.poll(() => page.getByRole('link',{name:/pinpeer/}).evaluateAll((links,ids) => links.map(link => ids[Number(link.textContent.match(/pinpeer(\d{2})/)[1])]),ids)).toEqual(expected);
    await expect(page.getByTitle('Закреплено')).toHaveCount(count);
    assert.equal((await rows()).filter(row => row.pinned).length,count);
  }
  async function menu(index) {
    const name = `pinpeer${String(index).padStart(2,'0')}`;
    await page.getByRole('link',{name:new RegExp(name)}).click({button:'right'});
    return page.getByRole('dialog',{name:'Действия с чатом',exact:true});
  }
  async function toggle(index,pinned) {
    const dialog = await menu(index);
    const pending = page.waitForResponse(response => response.request().method() === 'PUT' && new URL(response.url()).pathname === `/api/chats/${ids[index]}/pin`);
    await dialog.getByRole('button',{name: pinned ? /Закрепить/ : /Открепить/}).click();
    assert.equal((await pending).status(),200);
  }
  async function reload() {
    const pending = page.waitForResponse(response => new URL(response.url()).pathname === `/api/chats/user/${account.user.id}`);
    await page.reload();assert.equal((await pending).status(),200);
  }
  await page.goto(`${fixture.origin}/chats`);
  await order([...ids.slice(0,9),ids[10],ids[9]],9);
  await toggle(9,true);await order(ids,10);
  await reload();await order(ids,10);
  const before = mutations;
  const dialog = await menu(10);
  await dialog.getByRole('button',{name:/Закрепить/}).click();
  await expect(page.getByText('Можно закрепить максимум 10 переписок',{exact:true})).toBeVisible();
  await order(ids,10);assert.equal(mutations,before);
  // Dismiss any remaining menu before the next row action.
  await page.keyboard.press('Escape');
  await toggle(0,false);await order([...ids.slice(1,10),ids[10],ids[0]],9);
  await toggle(10,true);const final = [...ids.slice(1),ids[0]];
  await order(final,10);await reload();await order(final,10);
  assert.equal(mutations,3);assert.deepEqual(errors,[]);
  console.log('REAL_PINS_OK order limit10 no_extra_mutation unpin replacement reload');
} finally {
  if(browser) await browser.close();
  await fixture.close();
}
