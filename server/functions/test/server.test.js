// node --test: the server's checks, allowance and answers, with Google and Claude faked
const test=require('node:test'),assert=require('node:assert');
const L=require('../lib');
const {makeHandler,firestoreStore}=require('../handler');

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
    async take(id,day,{perDay,perMinute,globalPerDay,now,count=true,field=null,max=0}){
      const p=phones[day+id]||{n:0,min:-1,m:0},minute=Math.floor(now/60e3),m=p.min===minute?p.m:0,g=days[day]||0,f=(field&&p[field])||0;
      if(count&&p.n>=perDay)return{ok:false,reason:'day',used:p.n};
      if(field&&f>=max)return{ok:false,reason:'use',used:p.n};
      if(m>=perMinute)return{ok:false,reason:'minute',used:p.n};
      if(g>=globalPerDay)return{ok:false,reason:'global',used:p.n};
      const n=p.n+(count?1:0);phones[day+id]={...p,n,...(field?{[field]:f+1}:{}),min:minute,m:m+1};days[day]=g+1;return{ok:true,used:n};
    },
    async giveBack(id,day,{count=true,field=null}={}){if(count)phones[day+id].n--;if(field)phones[day+id][field]--;days[day]--;},
    gifts:{},paid:{},tries:0,codes:{},
    async gift(id){return this.trying[id]?{kind:'try'}:this.gifts[id]||null;},
    trying:{},async tryPaid(id){this.trying[id]=!this.trying[id];return{kind:'try',on:this.trying[id]};},
    async isPro(token){return this.paid[token]||{ok:false,until:0,key:'pro-x'};},
    async claim(id,code){const g=this.codes[code];if(!g||(g.phone&&g.phone!==id))return null;g.phone=id;this.gifts[id]={kind:'gift',tag:code.slice(0,4)};return g;},
    async people(what,x){return what==='add'&&!x.name?null:{what,...x,people:[]};},
    async mayTry(){return this.tries<10;},async badTry(){this.tries++;},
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
    callClaude:async r=>{sent.push(r);return claude?claude(r):ok();},now:()=>clock,log:quiet,
    owner:c=>c==='OWNERCODE'});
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
  assert.equal(L.planFor({...L.DEFAULTS,freeForAll:false},{gift:{kind:'tester'}}).plan,'pro');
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

// ── Pro, once it's paid ──
const use=(tier,u)=>({...ask(tier),...(u?{use:u}:{})});
test('without Pro: 3 meals a day, the words of spoken ones checked for free, and nothing else',async()=>{
  const {handler,sent}=setup({freeForAll:false,perMinute:99});
  const go=b=>call(handler,{headers:H,body:b});
  for(const u of ['meal','meal',null]){assert.equal((await go(use('fast','voice'))).statusCode,200);const r=await go(use('fast',u));assert.equal(r.statusCode,200);assert.equal(r.body.allowance.plan,'free');}
  const full=await go(use('fast','meal'));
  assert.equal(full.statusCode,429);assert.equal(full.body.error.type,'daily_limit');assert.match(full.body.error.message,/3 free meals/);assert.equal(full.body.allowance.used,3);
  const n=sent.length;
  for(const b of [use('smart','coach'),use('smart'),use('smart','meal'),use('fast','coach')]){const r=await go(b);assert.equal(r.statusCode,402);assert.equal(r.body.error.type,'pro_needed');}
  assert.equal(sent.length,n);
  for(let i=0;i<3;i++)assert.equal((await go(use('fast','voice'))).statusCode,200);
  assert.equal((await go(use('fast','voice'))).statusCode,429);
});
test('someone who pays: 40 a day over all their phones, 3 coach reviews, not held back by the ceiling for everyone',async()=>{
  const {handler,store}=setup({freeForAll:false,perMinute:99,globalPerDay:0});
  store.paid.tok={ok:true,until:9e12,renews:true,key:'pro-k1'};
  const go=(b,id='phone-1234')=>call(handler,{headers:{...H,'x-install-id':id,'x-pro-token':'tok'},body:b});
  for(let i=0;i<3;i++)assert.equal((await go(use('smart','coach'))).statusCode,200);
  const r=await go(use('smart','coach'));assert.equal(r.statusCode,429);assert.match(r.body.error.message,/3 reviews/);
  assert.equal((await go(use('smart'))).statusCode,200);
  const b=await go(use('fast','meal'),'phone-2222');
  assert.equal(b.body.allowance.used,5);assert.equal(b.body.allowance.why,'paid');assert.equal(b.body.allowance.limit,40);assert.equal(b.body.allowance.until,9e12);
  // a purchase Google Play doesn't know, or that has ended, isn't Pro
  const no=await call(handler,{headers:{...H,'x-install-id':'phone-3333','x-pro-token':'made-up'},body:use('smart','coach')});
  assert.equal(no.statusCode,402);
  assert.equal((await call(handler,{headers:{...H,'x-install-id':'phone-3333','x-pro-token':'made-up'},body:{op:'status'}})).body.allowance.checked,false);
});
test('a failed review gives back its place among the 3 as well',async()=>{
  const {handler,store}=setup({freeForAll:false,perMinute:99},()=>({ok:false,status:529,text:async()=>'{}'}));
  store.gifts['phone-1234']={kind:'gift',tag:'ABCD'};
  for(let i=0;i<5;i++)assert.equal((await call(handler,{headers:H,body:use('smart','coach')})).statusCode,529);
});
test('the day in paidFrom: everyone hears of it before, then it switches by itself',async()=>{
  const at=clock;clock=Date.UTC(2027,0,31,18,0,0);   // 31 Jan, 11:30 PM IST
  const {handler,store}=setup({paidFrom:'2027-02-01',perMinute:99});store.gifts['phone-test']={kind:'tester',tag:'K7Q2'};
  const st=(id='phone-1234')=>call(handler,{headers:{...H,'x-install-id':id},body:{op:'status'}}).then(r=>r.body.allowance);
  let a=await st();assert.equal(a.plan,'early');assert.equal(a.paidFrom,'2027-02-01');
  a=await st('phone-test');assert.equal(a.why,'tester');assert.equal(a.tag,'K7Q2');
  clock+=3600e3;
  a=await st();assert.equal(a.plan,'free');assert.equal(a.limit,3);assert.equal(a.paidFrom,undefined);
  a=await st('phone-test');assert.equal(a.plan,'pro');assert.equal(a.why,'tester');
  clock=at;
});
test('free Pro: a code works for one person; wrong codes and people who aren’t Yash get nowhere',async()=>{
  const {handler,store}=setup({freeForAll:false});store.codes.ABCD2345={};
  const go=(b,id='phone-1234')=>call(handler,{headers:{...H,'x-install-id':id},body:b});
  assert.equal((await go({op:'claim',code:'nope'})).statusCode,404);
  const r=await go({op:'claim',code:'abcd-2345'});assert.equal(r.statusCode,200);assert.equal(r.body.allowance.why,'gift');assert.equal(r.body.allowance.plan,'pro');
  assert.equal((await go({op:'claim',code:'ABCD2345'},'phone-9999')).statusCode,404);
  assert.equal((await go({op:'free',do:'list',owner:'guess'})).statusCode,403);
  assert.deepEqual((await go({op:'claim',code:'owner-code'})).body,{owner:true});
  const l=await go({op:'free',do:'add',name:' <b>Neha ',owner:'OWNERCODE'});assert.equal(l.body.name,'b Neha');
  assert.equal((await go({op:'free',do:'add',owner:'OWNERCODE'})).statusCode,400);
  store.tries=10;assert.equal((await go({op:'claim',code:'ABCD2345'})).statusCode,429);
});
test('the real owner check, codes, and what Google Play says about a purchase',()=>{
  assert.equal(L.isOwner('anything'),false);assert.equal(L.isOwner(''),false);
  const c=L.newCode();assert.ok(L.okCode(c));assert.equal(L.tidyCode(L.showCode(c).toLowerCase()),c);
  const now=Date.UTC(2027,1,10),sub=(st,exp,id='pro')=>({subscriptionState:'SUBSCRIPTION_STATE_'+st,acknowledgementState:'ACKNOWLEDGEMENT_STATE_PENDING',lineItems:[{productId:id,expiryTime:exp,autoRenewingPlan:{autoRenewEnabled:true}}]});
  const F='2027-03-01T00:00:00Z',P='2027-02-01T00:00:00Z';
  for(const [d,ok] of [[sub('ACTIVE',F),true],[sub('IN_GRACE_PERIOD',F),true],[sub('CANCELED',F),true],[sub('CANCELED',P),false],[sub('EXPIRED',P),false],[sub('ON_HOLD',F),false],[sub('PAUSED',F),false],[sub('PENDING',F),false],[sub('ACTIVE',F,'other'),false],[{},false]])
    assert.equal(L.readSub(d,now).ok,ok,JSON.stringify(d));
  assert.equal(L.readSub(sub('ACTIVE',F),now).ack,false);
});
test('an invite link opens a page with the code; nothing else does',async()=>{
  const {handler}=setup();
  const get=path=>new Promise(done=>{const res={statusCode:200,set(){},status(s){this.statusCode=s;return this;},type(){return this;},json(b){done([this.statusCode,b]);},send(b){done([this.statusCode,b]);}};handler({method:'GET',path,get:()=>null},res);});
  const [st,html]=await get('/pro/ABCD2345');assert.equal(st,200);assert.match(html,/ABCD-2345/);assert.match(html,/intent:\/\/pro\/ABCD2345#Intent;scheme=yashfit/);
  for(const p of ['/','/pro/','/pro/%3Cscript%3E','/pro/ABC','/pro/TEST-PAYS'])assert.equal((await get(p))[0],404,p);
});

test('TEST-PAYS: one phone sees the paid page while Pro is still free, can buy there, and goes back',async()=>{
  const {handler,store}=setup({});store.gifts['phone-test']={kind:'tester',tag:'K7Q2'};
  const go=(body,id='phone-test',headers={})=>call(handler,{headers:{...H,'x-install-id':id,...headers},body});
  const a=(await go({op:'claim',code:'test-pays'})).body.allowance;assert.equal(a.plan,'free');assert.equal(a.limit,3);
  assert.equal((await go({op:'status'},'phone-9999')).body.allowance.plan,'early');
  store.paid['tok-ok']={ok:true,until:9e15,renews:true,key:'k'};
  const b=(await go({op:'status'},'phone-test',{'x-pro-token':'tok-ok'})).body.allowance;assert.equal(b.plan,'pro');assert.equal(b.why,'paid');
  const c=(await go({op:'claim',code:'TESTPAYS'})).body.allowance;assert.equal(c.plan,'early');assert.equal(c.why,'tester');
});
test('a made-up purchase while Google can’t be asked: Pro, but each phone keeps to its own allowance, under the ceiling for everyone',async()=>{
  const db={collection:()=>({doc:()=>({get:async()=>({exists:false}),set:async()=>{throw new Error('an answer Google didn’t give must not be kept');}})}),runTransaction:async()=>false};
  const real=firestoreStore(db,{playApi:async()=>{throw new Error('Google Play answered 401');}});
  const {handler,store}=setup({freeForAll:false,perMinute:99,perDay:4,globalPerDay:6});store.isPro=(t,now)=>real.isPro(t,now);
  let n=0;const go=id=>call(handler,{headers:{...H,'x-install-id':id,'x-pro-token':'made-up-'+(n++)},body:use('fast','meal')});   // a new one each time
  for(let i=0;i<4;i++){const r=await go('phone-1111');assert.equal(r.statusCode,200);assert.equal(r.body.allowance.plan,'pro');}
  assert.equal((await go('phone-1111')).body.error.type,'daily_limit');
  for(let i=0;i<2;i++)assert.equal((await go('phone-2222')).statusCode,200);
  assert.equal((await go('phone-3333')).body.error.type,'busy_today');
});
