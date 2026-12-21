// node --test: the server's checks, allowance and answers, with Google and Claude faked
const test=require('node:test'),assert=require('node:assert');
const L=require('../lib');
const {makeHandler}=require('../handler');

// a fake request/response, like Express's
function call(handler,{method='POST',headers={},body={},origin='https://localhost'}={}){
  const h=Object.fromEntries(Object.entries({origin,...headers}).map(([k,v])=>[k.toLowerCase(),v]));
  const req={method,body,rawBody:Buffer.from(JSON.stringify(body)),get:k=>h[k.toLowerCase()]};
  return new Promise(done=>{
    const res={statusCode:200,headers:{},body:null,
      status(s){this.statusCode=s;return this;},set(k,v){this.headers[k.toLowerCase()]=v;return this;},type(){return this;},
      json(b){this.body=b;done(this);},send(b){this.body=typeof b==='string'&&b?JSON.parse(b):b;done(this);}};
    handler(req,res);
  });
}
function memStore(over={}){
  const phones={},days={};
  return{phones,days,
    config:async()=>({...L.DEFAULTS,...over}),
    used:async(id,day)=>(phones[day+id]||{}).n||0,
    async take(id,day,{perDay,perMinute,globalPerDay,now}){
      const p=phones[day+id]||{n:0,min:-1,m:0},minute=Math.floor(now/60e3),m=p.min===minute?p.m:0,g=days[day]||0;
      if(p.n>=perDay)return{ok:false,reason:'day',used:p.n};
      if(m>=perMinute)return{ok:false,reason:'minute',used:p.n};
      if(g>=globalPerDay)return{ok:false,reason:'global',used:p.n};
      phones[day+id]={n:p.n+1,min:minute,m:m+1};days[day]=g+1;return{ok:true,used:p.n+1};
    },
    async giveBack(id,day){phones[day+id].n--;days[day]--;},
    isPro:async()=>false,
    reports:[],async addReport(id,day,r,now,o={}){const mine=this.reports.filter(x=>x.id===id&&x.day===day);
      if(o.hourly?mine.length:mine.length>=10)return false;this.reports.push({id,day,...r});return true;}};
}
const ok=(over={})=>({ok:true,status:200,text:async()=>JSON.stringify({content:[{type:'text',text:'OK'}],usage:{input_tokens:5,output_tokens:1},...over})});
const quiet={info(){},warn(){},error(){}};
const H={'x-firebase-appcheck':'good','x-install-id':'phone-1234'};
const ask=(tier='fast',extra={})=>({op:'ask',tier,body:{max_tokens:100,messages:[{role:'user',content:'Hi'}],...extra}});
let clock=Date.UTC(2026,11,6,6,0,0);
function setup(cfg,claude){
  const store=memStore(cfg),sent=[];
  const handler=makeHandler({verify:async t=>{if(t!=='good')throw new Error('bad token');},store,
    callClaude:async r=>{sent.push(r);return claude?claude(r):ok();},now:()=>clock,log:quiet});
  return{store,sent,handler};
}

test('a genuine app gets an answer, with the model chosen by the server and the allowance attached',async()=>{
  const {handler,sent}=setup();
  const r=await call(handler,{headers:H,body:ask('fast',{model:'claude-opus-5-5'})});
  assert.equal(r.statusCode,200);
  assert.equal(sent[0].model,'claude-haiku-5-5');
  assert.equal(r.body.content[0].text,'OK');
  assert.deepEqual({plan:r.body.allowance.plan,used:r.body.allowance.used,limit:r.body.allowance.limit},{plan:'early',used:1,limit:40});
  assert.equal(r.headers['access-control-allow-origin'],'https://localhost');
  const s=await call(handler,{headers:H,body:ask('smart')});
  assert.equal(sent[1].model,'claude-sonnet-5-5');assert.equal(s.body.allowance.used,2);
});

test('no App Check token, or a bad one: refused, and Claude is never called',async()=>{
  const {handler,sent}=setup();
  for(const headers of [{'x-install-id':'phone-1234'},{...H,'x-firebase-appcheck':'forged'}]){
    const r=await call(handler,{headers,body:ask()});
    assert.equal(r.statusCode,401);assert.equal(r.body.error.type,'app_check');
  }
  assert.equal(sent.length,0);
});

test('the daily allowance runs out, then comes back the next day (IST midnight)',async()=>{
  const {handler}=setup({perDay:3,perMinute:99});
  for(let i=0;i<3;i++)assert.equal((await call(handler,{headers:H,body:ask()})).statusCode,200);
  const r=await call(handler,{headers:H,body:ask()});
  assert.equal(r.statusCode,429);assert.equal(r.body.error.type,'daily_limit');assert.equal(r.body.allowance.used,3);
  assert.match(r.body.error.message,/3 AI requests/);
  // another phone still has its own
  assert.equal((await call(handler,{headers:{...H,'x-install-id':'phone-9999'},body:ask()})).statusCode,200);
  const st=await call(handler,{headers:H,body:{op:'status'}});
  assert.equal(st.body.allowance.used,3);assert.equal(st.body.allowance.limit,3);
  const save=clock;clock=L.nextMidnightIST(clock)+1000;
  assert.equal((await call(handler,{headers:H,body:ask()})).statusCode,200);
  clock=save;
});

test('bursts, and the ceiling for everyone together',async()=>{
  {const {handler}=setup({perMinute:2});
    await call(handler,{headers:H,body:ask()});await call(handler,{headers:H,body:ask()});
    const r=await call(handler,{headers:H,body:ask()});assert.equal(r.body.error.type,'slow_down');}
  {const {handler}=setup({globalPerDay:1});
    await call(handler,{headers:H,body:ask()});
    const r=await call(handler,{headers:{...H,'x-install-id':'phone-5678'},body:ask()});assert.equal(r.body.error.type,'busy_today');}
});

test('a failed answer gives the request back; Claude’s own key or credit problems are not shown as the person’s',async()=>{
  const {handler,store}=setup({},()=>({ok:false,status:401,text:async()=>'{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'}));
  const r=await call(handler,{headers:H,body:ask()});
  assert.equal(r.statusCode,503);assert.equal(r.body.error.type,'setup');assert.doesNotMatch(r.body.error.message,/x-api-key/);
  assert.equal(await store.used('phone-1234',L.dayIST(clock)),0);
  // a 400 about thinking passes through, so the app can retry without it
  const {handler:h2}=setup({},()=>({ok:false,status:400,text:async()=>'{"type":"error","error":{"type":"invalid_request_error","message":"thinking: not supported"}}'}));
  const r2=await call(h2,{headers:H,body:ask()});assert.equal(r2.statusCode,400);assert.match(r2.body.error.message,/thinking/);
});

test('only what the app uses gets through',()=>{
  const c=L.cleanAsk;
  assert.equal(c({tier:'best',body:{max_tokens:10,messages:[{role:'user',content:'x'}]}}).ok,false);
  assert.equal(c({tier:'fast',body:{max_tokens:99999,messages:[{role:'user',content:'x'}]}}).ok,false);
  assert.equal(c({tier:'fast',body:{max_tokens:10,messages:[]}}).ok,false);
  assert.equal(c({tier:'fast',body:{max_tokens:10,messages:[{role:'user',content:'x'}],tools:[{type:'bash_20250124',name:'bash'}]}}).ok,false);
  const w=c({tier:'smart',body:{max_tokens:10,messages:[{role:'user',content:'x'}],tools:[{type:'web_search_20250305',name:'web_search',max_uses:50}]}});
  assert.equal(w.ok,true);assert.equal(w.req.tools[0].max_uses,5);
  const img=c({tier:'smart',body:{max_tokens:10,messages:[{role:'user',content:[{type:'image',source:{type:'base64',media_type:'image/jpeg',data:'AAAA'}},{type:'text',text:'read'}]}]}});
  assert.equal(img.ok,true);
  assert.equal(c({tier:'smart',body:{max_tokens:10,messages:[{role:'user',content:[{type:'image',source:{type:'url',url:'http://x'}}]}]}}).ok,false);
  const t=c({tier:'smart',body:{max_tokens:10,messages:[{role:'user',content:'x'}],thinking:{type:'disabled'},output_config:{effort:'low'},metadata:{user_id:'x'}}});
  assert.deepEqual(Object.keys(t.req).sort(),['max_tokens','messages','model','output_config','thinking']);
});

test('paused, early access and (later) Pro',async()=>{
  {const {handler}=setup({enabled:false});const r=await call(handler,{headers:H,body:ask()});assert.equal(r.body.error.type,'paused');}
  {const {handler}=setup({freeForAll:false,freePerDay:0});const r=await call(handler,{headers:H,body:ask()});
    assert.equal(r.statusCode,402);assert.equal(r.body.error.type,'pro_needed');assert.equal(r.body.allowance.plan,'free');}
  assert.deepEqual(L.planFor({...L.DEFAULTS,freeForAll:false},true),{plan:'pro',perDay:40});
});

test('the browser check before a request (CORS) and the IST day',async()=>{
  const {handler}=setup();
  const r=await call(handler,{method:'OPTIONS',headers:{}});
  assert.equal(r.statusCode,204);assert.match(r.headers['access-control-allow-headers'],/x-firebase-appcheck/);
  const o=await call(handler,{method:'OPTIONS',headers:{},origin:'https://evil.example'});
  assert.equal(o.headers['access-control-allow-origin'],undefined);
  assert.equal(L.dayIST(Date.UTC(2026,11,6,18,29)),'2026-12-06');
  assert.equal(L.dayIST(Date.UTC(2026,11,6,18,31)),'2026-12-07');
  assert.equal(new Date(L.nextMidnightIST(Date.UTC(2026,11,6,6))).toISOString(),'2026-12-06T18:30:00.000Z');
});

test('a report is kept, cleaned (quotes and keys taken out), and limited to 10 a phone a day',async()=>{
  const {handler,store}=setup();
  const r=await call(handler,{headers:H,body:{op:'report',report:{msg:'Macros for “paneer sandwich” failed: bad key sk-ant-api03-abcdef',where:'macros',ver:'1.121',junk:'x'.repeat(999)}}});
  assert.equal(r.statusCode,200);assert.equal(store.reports.length,1);
  const k=store.reports[0];assert.match(k.msg,/“…”/);assert.doesNotMatch(k.msg,/paneer|abcdef/);assert.equal(k.junk,undefined);assert.ok(k.sig.startsWith('macros|'));
  for(let i=0;i<9;i++)await call(handler,{headers:H,body:{op:'report',report:{msg:'again '+i}}});
  const over=await call(handler,{headers:H,body:{op:'report',report:{msg:'one too many'}}});
  assert.equal(over.statusCode,429);assert.equal(store.reports.length,10);
  const empty=await call(handler,{headers:H,body:{op:'report',report:{}}});assert.equal(empty.statusCode,400);
});
test('a report needs the genuine app too',async()=>{
  const {handler,store}=setup();
  const r=await call(handler,{headers:{...H,'x-firebase-appcheck':'bad'},body:{op:'report',report:{msg:'hi'}}});
  assert.equal(r.statusCode,401);assert.equal(store.reports.length,0);
});
test('the server reports its own Claude key failing (the phone sees the plain message)',async()=>{
  const {handler,store}=setup({},async()=>({ok:false,status:401,text:async()=>JSON.stringify({type:'error',error:{type:'authentication_error',message:'invalid x-api-key'}})}));
  const r=await call(handler,{headers:H,body:ask()});
  assert.equal(r.statusCode,503);assert.equal(r.body.error.type,'setup');
  assert.equal(store.reports.length,1);assert.equal(store.reports[0].where,'server');assert.match(store.reports[0].msg,/401/);
});

test('oneUseTokens: each App Check token works once, so a copied token can\'t be replayed with new install ids',async()=>{
  // App Check's replay protection, faked: consume marks the token used; a used token comes back alreadyConsumed
  const used=new Set(),asked=[];
  const verify=async(t,o)=>{asked.push(!!(o&&o.consume));if(!/^good/.test(t))throw new Error('bad token');
    const was=used.has(t);if(o&&o.consume)used.add(t);return{appId:'app',token:{},alreadyConsumed:o&&o.consume?was:undefined};};
  const mk=cfg=>{const store=memStore(cfg),sent=[];return{sent,handler:makeHandler({verify,store,callClaude:async r=>{sent.push(r);return ok();},now:()=>clock,log:quiet})};};
  // on: the first use answers, the same token again is refused (whatever the install id), a new token answers
  const on=mk({oneUseTokens:true});
  const tok={'x-firebase-appcheck':'good-1'};
  assert.equal((await call(on.handler,{headers:{...H,...tok},body:ask()})).statusCode,200);
  for(const id of ['phone-1234','phone-5678']){
    const r=await call(on.handler,{headers:{...tok,'x-install-id':id},body:ask()});
    assert.equal(r.statusCode,401);assert.equal(r.body.error.type,'app_check');}
  assert.equal(on.sent.length,1);
  assert.equal((await call(on.handler,{headers:{...H,'x-firebase-appcheck':'good-2'},body:ask()})).statusCode,200);
  assert.ok(asked.every(Boolean),'consume is asked for every check');
  // off (the default, while older app versions are about): a token can be used again, and nothing is consumed
  asked.length=0;const off=mk({});
  for(let i=0;i<2;i++)assert.equal((await call(off.handler,{headers:{...H,'x-firebase-appcheck':'good-3'},body:ask()})).statusCode,200);
  assert.ok(asked.every(x=>x===false),'no consume while it is off');
});
