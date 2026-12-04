import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { startBrowserFixture } from './browser-fixture.mjs';
const require=createRequire(resolve('../frontend/package.json'));
const {chromium,expect}=require('@playwright/test');
const fixture=await startBrowserFixture(),chat=process.env.PENX_UI_CHAT_ID;
const errors=[],requests=[],samples=[],received=new Map();
let browser,windowStart,windowEnd;
function category(path) {
  if(path.endsWith('/messages/page'))return 'history';
  if(/^\/api\/chats\/user\//.test(path))return 'list';
  if(path==='/api/chats/messages')return 'send';
  if(path.includes('/read/'))return 'read';
  if(path.includes('/presence'))return 'presence';
  return 'other';
}
try {
  browser=await chromium.launch({channel:'chrome',headless:true});
  const pages=[];
  for(const [role,key] of [['A','PENX_UI_A_JSON'],['B','PENX_UI_B_JSON']]) {
    const account=JSON.parse(process.env[key]);
    const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
    await context.addInitScript(value=>{localStorage.setItem('user',JSON.stringify(value.user));localStorage.setItem('authToken',value.token);},account);
    const page=await context.newPage();
    page.on('pageerror',()=>errors.push('Unexpected page exception'));
    page.on('console',message=>{if(message.type()==='error')errors.push('Unexpected console error');});
    page.on('request',request=>{const path=new URL(request.url()).pathname;if(path.startsWith('/api/'))requests.push({role,category:category(path),at:performance.now()});});
    page.on('response',async response=>{
      const path=new URL(response.url()).pathname;
      if(path.startsWith('/api/')&&response.status()>=400)errors.push(`${role} ${path} ${response.status()}`);
      if(role==='B'&&path===`/api/chats/${chat}/messages/page`&&response.status()===200) {
        try {for(const item of (await response.json()).items)if(/^Delivery probe \d+$/.test(item.text||''))received.set(item.text,item.id);}
        catch {errors.push('Receiver history parsing failed');}
      }
    });
    await page.goto(`${fixture.origin}/chats/${chat}`);
    await expect(page.getByText('Delivery seed',{exact:true}).last()).toBeVisible();pages.push(page);
  }
  const [a,b]=pages;
  await b.bringToFront();
  await b.evaluate(()=>{
    window.__deliveryProbe={expected:null,seen:null};
    let queued=false;
    function matches(text) {
      const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),nodes=[];let node;
      while((node=walker.nextNode()))if(node.nodeValue===text&&!node.parentElement.closest('[role="link"]')&&node.parentElement.getClientRects().length)nodes.push(node);
      return nodes;
    }
    new MutationObserver(()=>{
      const probe=window.__deliveryProbe;
      if(queued||!probe.expected||probe.seen||!matches(probe.expected).length)return;
      queued=true;
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const nodes=matches(probe.expected),rect=nodes[0]?.parentElement.getBoundingClientRect();
        if(rect&&rect.bottom>0&&rect.top<innerHeight)probe.seen={epoch:performance.timeOrigin+performance.now(),count:nodes.length,visibility:document.visibilityState};
        queued=false;
      }));
    }).observe(document.body,{childList:true,subtree:true,characterData:true});
  });
  let visibility;
  for(let i=0;i<32;i++) {
    if(i===2){windowStart=performance.now();visibility=await Promise.all(pages.map(page=>page.evaluate(()=>({state:document.visibilityState,focused:document.hasFocus()}))));}
    const phaseDelayMs=(i*1379)%4500;
    // Workload scheduling only: existing application polling intervals are untouched.
    await delay(phaseDelayMs);
    assert.equal(await b.evaluate(()=>document.visibilityState),'visible');
    const text=`Delivery probe ${i}`;
    await b.evaluate(text=>{window.__deliveryProbe.expected=text;window.__deliveryProbe.seen=null;},text);
    const sent=await a.evaluate(async ({chat,text})=>{
      const user=JSON.parse(localStorage.getItem('user'));
      const body=JSON.stringify({chatId:Number(chat),senderId:user.id,text});
      const start=performance.timeOrigin+performance.now();
      const response=await fetch('/api/chats/messages',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${localStorage.getItem('authToken')}`},body});
      const raw=await response.text(),ack=performance.timeOrigin+performance.now();
      if(!response.ok)throw new Error('Synthetic send failed');
      return {start,ack,id:JSON.parse(raw).id};
    },{chat,text});
    assert.ok(Number.isSafeInteger(sent.id)&&sent.id>0,'Positive synthetic message id');
    await b.waitForFunction(()=>window.__deliveryProbe.seen!==null,{},{timeout:15000});
    const seen=await b.evaluate(()=>window.__deliveryProbe.seen);
    assert.equal(seen.count,1);assert.equal(seen.visibility,'visible');
    await expect.poll(()=>received.get(text)).toBe(sent.id);
    const row={phaseDelayMs,sendAckMs:sent.ack-sent.start,sendToDomRafMs:seen.epoch-sent.start,ackToDomRafMs:seen.epoch-sent.ack};
    assert.ok(row.sendAckMs>=0&&row.sendToDomRafMs>=0);
    if(i>=2)samples.push(row);
  }
  windowEnd=performance.now();assert.ok(windowEnd-windowStart>=60000,'Complete request window must be observed');
  assert.equal(samples.length,30);
  assert.deepEqual(errors,[]);
  const summary={};
  for(const key of ['sendAckMs','sendToDomRafMs','ackToDomRafMs']){const v=samples.map(row=>row[key]).sort((a,b)=>a-b);summary[key]={p50:v[14],p95:v[28]};}
  const minute={A:{},B:{}};
  const minuteEvents=requests.filter(value=>value.at>=windowStart&&value.at<windowStart+60000)
    .map(({role,category,at})=>({role,category,offsetMs:at-windowStart}));
  for(const request of minuteEvents)minute[request.role][request.category]=(minute[request.role][request.category]||0)+1;
  const html=await readFile('../frontend/dist/index.html','utf8'),entry=html.match(/src="([^"]+\.js)"/)[1];
  const hash=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
  const report={scope:'Current-only loopback HTTP/H2,2JWT contexts,1text chat,no avatars;sender fetch from A (not UI click),B foreground once;natural existing polling,no focus/refetch per sample;2warmup+30samples with deterministic0..4499ms phase delays;DOM message excluding sidebar+double rAF/viewport check,not physical paint;cross-page epoch timestamps;no historical baseline/Push/device',
    measuredAtUtc:new Date().toISOString(),browser:browser.version(),javaVersion:process.env.PENX_MEASURE_JAVA,nodeVersion:process.version,
    database:process.env.PENX_MEASURE_DATABASE,databaseVersion:process.env.PENX_MEASURE_DATABASE_VERSION,
    entry,entrySha256:await hash('../frontend/dist'+entry),scriptSha256:await hash('src/test/browser/delivery-measurement.mjs'),
    javaFixtureSha256:await hash('src/test/java/com/penx/messenger/RealBrowserHttpTest.java'),proxySha256:await hash('src/test/browser/browser-fixture.mjs'),pollPolicySha256:await hash('../frontend/src/api/polling.js'),
    count:samples.length,summary,samples,requestWindow:{durationMs:60000,observedMs:windowEnd-windowStart,visibility,counts:minute,events:minuteEvents}};
  await writeFile('target/delivery-measurement.json',JSON.stringify(report,null,2));
  console.log('DELIVERY_MEASUREMENT_OK 30samples natural_polling matched_GET unique_DOM full60s_window');
} finally {
  if(browser)await browser.close();
  await fixture.close();
}
