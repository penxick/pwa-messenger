import { spawn } from 'node:child_process';
import { readFile,writeFile,unlink,stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID,createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const base=new URL(process.env.PENX_LOAD_URL);
assert.equal(base.protocol,'http:');assert.equal(base.hostname,'127.0.0.1');
const users=JSON.parse(process.env.PENX_LOAD_USERS);
const container=process.env.PENX_LOAD_CONTAINER,invocation=process.env.PENX_LOAD_INVOCATION;
assert.ok((!container&&!invocation)||(/^[a-f0-9]{32}$/.test(invocation||'')&&container===`penx-test-${invocation}`),'Owned optional container target');
const nonce=randomUUID(),memoryFile=resolve(`target/process-memory-${nonce}.jsonl`),stopFile=resolve(`target/process-memory-${nonce}.stop`);
const containerFile=resolve(`target/container-stats-${nonce}.jsonl`);
const sampler=spawn('powershell.exe',['-NoProfile','-NonInteractive','-File','src/test/load/ProcessMemory.ps1','-TargetPid',process.env.PENX_LOAD_PID,'-OutputPath',memoryFile,'-StopPath',stopFile],{windowsHide:true,stdio:'ignore'});
let samplerError;
sampler.on('error',error=>{samplerError=error;});
const samplerExit=new Promise(done=>{sampler.once('exit',code=>done(code));sampler.once('error',()=>done(-1));});
let containerSampler,containerExit,containerSamplerError;
async function stopped(child,exit) {
  if(!child)return;
  const code=await Promise.race([exit,delay(10000).then(()=>null)]);
  if(code===null){child.kill();throw new Error('Sampler shutdown timeout');}return code;
}
const errors=[],latencies={warmup:{},measured:{}};
const state=users.map(()=>({sent:0,requests:0}));
const phases={};
async function operation(user,index,step,phase) {
  const mode=['list','head','delta','delta','list','delta','send','delta','head','read'][step%10];
  let path,body;
  if(mode==='list')path=`/api/chats/user/${user.id}?compact=true`;
  if(mode==='head')path=`/api/chats/${user.chat}/messages/page?limit=50`;
  if(mode==='delta')path=`/api/chats/${user.chat}/messages/page?after=${user.cursor}`;
  if(mode==='read')path=`/api/chats/${user.chat}/read/${user.cursor}`,body={};
  if(mode==='send')path='/api/chats/messages',body={chatId:user.chat,senderId:user.id,text:`Load fixture ${index}-${state[index].requests}`};
  const start=performance.now();
  try {
    const response=await fetch(new URL(path,base),{method:body?'POST':'GET',headers:{Authorization:`Bearer ${user.token}`,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)});
    const raw=await response.text(),elapsed=performance.now()-start;
    (latencies[phase][mode]??=[]).push(elapsed);
    if(response.status!==200){errors.push({phase,mode,status:response.status});return;}
    const value=JSON.parse(raw);
    if(mode==='list')assert.equal(value.length,12);
    if(mode==='head')assert.equal(value.items.length,50);
    if(mode==='delta')assert.equal(value.items.length,0);
    if(mode==='send'){assert.ok(Number.isSafeInteger(value.id)&&value.id>user.cursor);user.cursor=value.id;state[index].sent++;}
  } catch {errors.push({phase,mode,error:'HTTP or response validation failed'});}
  finally {state[index].requests++;}
}
async function phase(name,durationMs) {
  const start=performance.now();phases[name]={startEpochMs:Date.now(),targetMs:durationMs};
  await Promise.all(users.map(async(user,index)=>{
    let step=0,next=start;
    while(performance.now()<start+durationMs){await delay(Math.max(0,next-performance.now()));if(performance.now()>=start+durationMs)break;next=performance.now()+1000;await operation(user,index,step++,name);}
  }));
  phases[name].endEpochMs=Date.now();
}
try {
  let ready=false;
  for(let i=0;i<100;i++){if(samplerError)throw new Error('Memory sampler could not start');try{ready=(await stat(memoryFile)).size>0;}catch{}if(ready)break;await delay(100);}
  assert.ok(ready,'Memory sampler ready');
  if(container) {
    containerSampler=spawn('powershell.exe',['-NoProfile','-NonInteractive','-File','src/test/load/ContainerStats.ps1','-Name',container,'-Invocation',invocation,'-OutputPath',containerFile,'-StopPath',stopFile],{windowsHide:true,stdio:'ignore'});
    containerSampler.on('error',error=>{containerSamplerError=error;});
    containerExit=new Promise(done=>{containerSampler.once('exit',code=>done(code));containerSampler.once('error',()=>done(-1));});
    let ready=false;
    for(let i=0;i<200;i++){if(containerSamplerError||containerSampler.exitCode!==null)throw new Error('Container sampler failed before readiness');try{ready=(await stat(containerFile)).size>0;}catch{}if(ready)break;await delay(100);}
    assert.ok(ready,'Owned container sampler ready');
  }
  await phase('warmup',20000);assert.equal(sampler.exitCode,null,'Memory sampler remains active');
  if(containerSampler)assert.equal(containerSampler.exitCode,null,'Container sampler remains active');
  await phase('measured',180000);
  phases.idle={startEpochMs:Date.now(),targetMs:20000};await delay(20000);phases.idle.endEpochMs=Date.now();
  const recovery=[];
  for(const user of users){const start=performance.now();const response=await fetch(new URL(`/api/chats/${user.chat}/messages/page?after=${user.cursor}`,base),{headers:{Authorization:`Bearer ${user.token}`},signal:AbortSignal.timeout(10000)});const value=await response.json();assert.equal(response.status,200);assert.equal(value.items.length,0);recovery.push({status:200,ms:performance.now()-start});}
  await writeFile(stopFile,'stop');assert.equal(await stopped(sampler,samplerExit),0);
  if(containerSampler)assert.equal(await stopped(containerSampler,containerExit),0);
  const memory=(await readFile(memoryFile,'utf8')).replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(line=>JSON.parse(line.replace(/^\uFEFF/,'')));
  assert.ok(memory.length>=180);
  const memoryCoverage={};
  assert.ok(memory.every(row=>row.workingSetBytes>0&&row.privateBytes>0));
  for(const [name,phase]of Object.entries(phases)){memoryCoverage[name]=memory.filter(row=>row.epochMs>=phase.startEpochMs&&row.epochMs<=phase.endEpochMs).length;assert.ok(memoryCoverage[name]>=(name==='measured'?150:15),'Per-phase memory coverage');}
  const summary={};for(const [phase,modes]of Object.entries(latencies)){summary[phase]={};for(const [mode,rows]of Object.entries(modes)){const v=rows.toSorted((a,b)=>a-b);summary[phase][mode]={count:v.length,p50Ms:v[Math.ceil(v.length*.5)-1],p95Ms:v[Math.ceil(v.length*.95)-1]};}}
  const hash=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
  let containerMetrics=null;
  if(containerSampler) {
    const rows=(await readFile(containerFile,'utf8')).replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(line=>JSON.parse(line.replace(/^\uFEFF/,'')));
    const coverage={};
    assert.ok(rows.length>0&&rows.every(row=>row.containerId===rows[0].containerId&&row.cpuPercent>=0&&row.memoryUsageBytes>0));
    for(const [name,phase]of Object.entries(phases)){coverage[name]=rows.filter(row=>row.collectionStartEpochMs>=phase.startEpochMs&&row.epochMs<=phase.endEpochMs).length;assert.ok(coverage[name]>=(name==='measured'?20:2),'Container phase coverage');}
    containerMetrics={source:'Docker CLI stats --no-stream --no-trunc on immutable nonce-owned ID only;reported CPU% and Linux cache-adjusted CLI memory,not JVM RSS;collection response timestamps',samples:rows,coverage,samplerSha256:await hash('src/test/load/ContainerStats.ps1')};
  }
  const report={scope:'Current-only HTTP/isolated backend datasource (see harness database/version),4independent owners×12chats,1680seed text messages,no attachments;4paced sequential workers nominal1operation/s each,no backlog catch-up (not open-loop arrivals);20s warmup/180s measured/20s idle;external Node client and read-only PowerShell process-memory sampler;not production capacity/paired baseline/leak proof',nodeVersion:process.version,phases,latencies,summary,state,recovery,memory,memoryCoverage,errors,scriptSha256:await hash('src/test/load/chat-load.mjs'),memorySamplerSha256:await hash('src/test/load/ProcessMemory.ps1')};
  report.containerMetrics=containerMetrics;
  await writeFile('target/sustained-chat-client.json',JSON.stringify(report,null,2));
  assert.deepEqual(errors,[]);console.log('SUSTAINED_CHAT_CLIENT_OK measured180s recovery4');
} finally {
  await writeFile(stopFile,'stop');
  await stopped(sampler,samplerExit).catch(()=>{});await stopped(containerSampler,containerExit).catch(()=>{});
  for(const file of [stopFile,memoryFile,containerFile])await unlink(file).catch(()=>{});
}
