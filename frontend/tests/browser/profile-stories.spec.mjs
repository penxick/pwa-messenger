import { test, expect } from '@playwright/test';

test('profile archive loads protected media and author can delete', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(() => { localStorage.setItem('user',JSON.stringify({id:1,username:'Synthetic'})); localStorage.setItem('authToken','synthetic-token'); });
  let media=0,deleted=0;
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=','base64');
  await page.route('**/api/**',async route=>{const p=new URL(route.request().url()).pathname;if(!p.startsWith('/api/'))return route.continue();
    if(p==='/api/users/1/profile')return route.fulfill({json:{id:1,username:'Synthetic',publicId:'synthetic'}});
    if(p==='/api/stories/profile/1')return route.fulfill({json:[{id:42,mediaType:'image/png',description:'Saved story'}]});
    if(p==='/api/stories/42/thumbnail'||p==='/api/stories/42/media'){if(p.endsWith('/media'))media++;return route.fulfill({contentType:'image/png',body:png});}
    if(p==='/api/stories/42'&&route.request().method()==='DELETE'){deleted++;return route.fulfill({status:204});}
    return route.fulfill({json:p==='/api/chats/user/1'?[]:{}});
  });
  await page.goto('/profile');
  const open=page.getByRole('button',{name:'Открыть историю из профиля'});await expect(open).toBeVisible();expect(media).toBe(0);await open.click();
  await expect(page.getByText('Saved story')).toBeVisible();await expect.poll(()=>media).toBeGreaterThan(0);
  await page.getByRole('button',{name:'Удалить историю'}).click();await expect.poll(()=>deleted).toBe(1);await expect(open).toHaveCount(0);
});
