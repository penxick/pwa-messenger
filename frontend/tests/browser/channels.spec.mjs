import {test,expect,devices} from '@playwright/test';

for(const [name,viewport] of [['mobile',devices['iPhone 13'].viewport],['desktop',{width:1440,height:900}]]) {
  test(`${name}: create public channel`,async({page})=>{
    await page.setViewportSize(viewport);
    await page.addInitScript(()=>{localStorage.setItem('user',JSON.stringify({id:1,username:'Owner'}));localStorage.setItem('authToken','synthetic-channel');});
    let created;
    await page.route('**/api/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname;if(!path.startsWith('/api/'))return route.continue();
      if(path==='/api/channels'&&req.method()==='POST'){created=req.postDataJSON();return route.fulfill({json:{id:8,name:created.name}});}
      if(path==='/api/chats/user/1')return route.fulfill({json:created?[{chatId:8,type:'CHANNEL',groupName:created.name,myRole:'OWNER'}]:[]});
      if(path==='/api/chats/8')return route.fulfill({json:{chatId:8,type:'CHANNEL',groupName:created?.name||'News',myRole:'OWNER',myPermissions:{canPost:true}}});
      if(path.endsWith('/messages/page'))return route.fulfill({json:{items:[],hasMore:false}});return route.fulfill({json:{}});});
    await page.goto('/chats');await page.getByRole('button',{name:'Создать беседу или канал'}).click();await page.getByRole('button',{name:'Создать канал',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Создать канал'});await dialog.getByLabel('Название').fill('Новости');await dialog.getByLabel('Публичный адрес').fill('novosti');await dialog.getByRole('button',{name:'Создать',exact:true}).click();
    await expect.poll(()=>created).toMatchObject({name:'Новости',visibility:'PUBLIC',slug:'novosti'});await expect(page).toHaveURL(/\/chats\/8$/);await expect(page.locator('.penx-chat-contact-name')).toHaveText('Новости');
  });
}

test('subscriber cannot publish but can comment on a post',async({page})=>{
  await page.addInitScript(()=>{localStorage.setItem('user',JSON.stringify({id:2,username:'Peer'}));localStorage.setItem('authToken','synthetic-channel');});
  let sent;
  await page.route('**/api/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname;if(!path.startsWith('/api/'))return route.continue();
    if(path==='/api/chats/user/2')return route.fulfill({json:[{chatId:8,type:'CHANNEL',groupName:'Новости',myRole:'MEMBER'}]});
    if(path==='/api/chats/8')return route.fulfill({json:{chatId:8,type:'CHANNEL',groupName:'Новости',myRole:'MEMBER',myPermissions:{canPost:false},commentsEnabled:true}});
    if(path.endsWith('/messages/page'))return route.fulfill({json:{items:[{id:5,chatId:8,sender:{id:1,username:'Новости'},text:'Первая публикация',createdAt:'2026-11-25T12:00:00Z',attachments:[],viewCount:1,commentCount:0}],hasMore:false}});
    if(path==='/api/channels/8/posts/5/comments'&&req.method()==='POST'){sent=req.postDataJSON();return route.fulfill({json:{id:1}});}
    if(path.endsWith('/comments'))return route.fulfill({json:[]});if(path.endsWith('/views'))return route.fulfill({status:204});return route.fulfill({json:{}});});
  await page.goto('/chats/8');await expect(page.getByText('Первая публикация')).toBeVisible();await expect(page.getByRole('textbox',{name:'Сообщение'})).toHaveCount(0);
  await page.getByRole('button',{name:'Комментарии · 0'}).click();const comments=page.getByRole('dialog',{name:'Комментарии'});await comments.getByLabel('Комментарий').fill('Спасибо');await comments.getByRole('button',{name:'Отправить'}).click();await expect.poll(()=>sent).toMatchObject({text:'Спасибо'});
});

test('channel invitation survives login',async({page})=>{
  await page.route('**/api/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname;if(!path.startsWith('/api/'))return route.continue();
    if(path==='/api/channel-invites/synthetic-token'&&req.method()==='GET')return route.fulfill({json:{id:8,name:'Новости',subscriberCount:2}});
    if(path==='/api/channel-invites/synthetic-token'&&req.method()==='POST')return route.fulfill({json:{id:8}});
    if(path==='/api/users/login')return route.fulfill({json:{user:{id:1,username:'Owner'},token:'synthetic-token'}});return route.fulfill({json:path==='/api/chats/user/1'?[]:{}});});
  await page.goto('/channel-invite/synthetic-token');await page.getByRole('button',{name:'Войти и подписаться'}).click();await page.getByPlaceholder('Public ID').fill('owner');await page.getByPlaceholder('Пароль').fill('synthetic-password');await page.getByRole('button',{name:'Войти',exact:true}).click();await expect(page).toHaveURL(/\/channel-invite\/synthetic-token$/);await page.getByRole('button',{name:'Подписаться',exact:true}).click();await expect(page).toHaveURL(/\/chats\/8$/);
});

test('open comments refresh while preserving a draft',async({page})=>{
  await page.addInitScript(()=>{localStorage.setItem('user',JSON.stringify({id:2,username:'Peer'}));localStorage.setItem('authToken','synthetic-channel');});
  let newComment=false;
  await page.route('**/api/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname;if(!path.startsWith('/api/'))return route.continue();
    if(path==='/api/chats/user/2')return route.fulfill({json:[{chatId:8,type:'CHANNEL',groupName:'Новости',myRole:'MEMBER'}]});
    if(path==='/api/chats/8')return route.fulfill({json:{chatId:8,type:'CHANNEL',groupName:'Новости',myRole:'MEMBER',myPermissions:{canPost:false},commentsEnabled:true}});
    if(path.endsWith('/messages/page'))return route.fulfill({json:{items:[{id:5,chatId:8,sender:{id:1,username:'Новости'},text:'Публикация',createdAt:'2026-11-25T12:00:00Z',attachments:[]}],hasMore:false}});
    if(path.endsWith('/comments'))return route.fulfill({json:newComment?[{id:9,senderId:1,senderName:'Автор',text:'Новый ответ'}]:[]});
    if(path.endsWith('/views'))return route.fulfill({status:204});return route.fulfill({json:{}});});
  await page.goto('/chats/8');await page.getByRole('button',{name:/Комментарии/}).click();
  const comments=page.getByRole('dialog',{name:'Комментарии'});await comments.getByLabel('Комментарий').fill('Черновик');newComment=true;
  await expect(comments.getByText('Новый ответ',{exact:true})).toBeVisible({timeout:8000});
  await expect(comments.getByLabel('Комментарий')).toHaveValue('Черновик');
});

test('channel post ownership works without exposing the author id',async({page})=>{
  await page.addInitScript(()=>{localStorage.setItem('user',JSON.stringify({id:1,username:'Owner'}));localStorage.setItem('authToken','synthetic-channel');});
  await page.route('**/api/**',async route=>{const path=new URL(route.request().url()).pathname;if(!path.startsWith('/api/'))return route.continue();
    if(path==='/api/chats/user/1')return route.fulfill({json:[{chatId:8,type:'CHANNEL',groupName:'Новости',myRole:'OWNER'}]});
    if(path==='/api/chats/8')return route.fulfill({json:{chatId:8,type:'CHANNEL',groupName:'Новости',myRole:'OWNER',myPermissions:{canPost:true,canDeleteMessages:true},commentsEnabled:true}});
    if(path.endsWith('/messages/page'))return route.fulfill({json:{items:[{id:5,chatId:8,own:true,sender:{username:'Новости'},text:'Мой пост',createdAt:'2026-11-25T12:00:00Z',attachments:[]}],hasMore:false}});
    if(path.endsWith('/views'))return route.fulfill({status:204});return route.fulfill({json:{}});});
  await page.goto('/chats/8');const row=page.locator('.penx-message-row').filter({hasText:'Мой пост'});await expect(row).toHaveClass(/penx-message-row--mine/);
  await row.getByRole('button',{name:/Действия/}).click();await expect(page.getByRole('button',{name:'Изменить',exact:true})).toBeVisible();
});
