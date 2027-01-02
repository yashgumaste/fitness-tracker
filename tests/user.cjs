// Uses the built app (www/) the way a person does, before it goes out: real taps with a finger on a phone-sized screen
// (a button that is hidden, covered or off the screen fails, unlike in smoke.cjs, which presses it from the code), one day
// in one go, each thing checked where the person would look for it, and all of it again after closing and opening the app.
// The phone around the app (storage, notifications, the walk recorder, speech) is a pretend one, and the AI is faked.
//   node tests/user.cjs          the main things: every night, in the build, after smoke.cjs (about 2 minutes)
//   node tests/user.cjs --full   every Friday: also every screen, panel and setting, in the dark, light and on a small
//                                phone, for a new person and one with entries, with no internet and with permissions denied.
//                                Look through the pictures too: a check can't tell that something looks wrong
//   PW_PATH=/path/to/playwright CHROME=/path/to/chrome   for a local Playwright; ONLY=text: just the parts with that name
// Pictures: test-results/user/ (FAILED-….png for what broke). It can't prove what needs a real phone: widgets, real
// notifications, GPS outdoors, the real microphone.
const path=require('path'),fs=require('fs');
const {chromium}=require(process.env.PW_PATH||'playwright');
const FULL=process.argv.includes('--full'),ONLY=(process.env.ONLY||'').toLowerCase();
const www=path.join(__dirname,'..','www'),out=path.join(__dirname,'..','test-results','user');
fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});
const START=new Date('2026-11-09T20:30:00+05:30').getTime(),SHIFT=START-Date.now();   // always a Monday evening, and the clock runs
const results=[];
const slug=s=>s.replace(/[^\w]+/g,'-').replace(/^-|-$/g,'').slice(0,70);

// ── the pretend phone ──
function phone({shift,perm,seed}){
  const RD=Date;window.Date=class extends RD{constructor(...a){if(a.length)super(...a);else super(RD.now()+shift);}static now(){return RD.now()+shift;}};
  window.__lmNoCheer=true;   // the step-goal trophy covers the page
  if(localStorage.getItem('t:offline')==='true')window.__lmNetStub=false;else window.__lmNetStub=true;
  const J=(k,d)=>JSON.parse(localStorage.getItem('t:'+k)||d),put=(k,v)=>localStorage.setItem('t:'+k,JSON.stringify(v));
  if(seed&&!localStorage.getItem('t:seeded')){for(const [k,v] of Object.entries(seed))localStorage.setItem(k,v);put('seeded',true);}
  const on={},P=window.__phone={perm,plans:{},ai:0,fire:(n,e)=>(on[n]||[]).forEach(f=>f(e||{}))};
  const denied=m=>{throw Object.assign(new Error(m),{code:'denied'});};
  // the walk recorder: a loop around a park, 20 minutes in as soon as it starts; it goes on while the app is closed
  const rec=()=>J('rec','null'),walkSt=from=>{const r=rec();if(!r)return{state:'idle'};
    const pts=Array.from({length:120},(_,i)=>{const a=i/120*2*Math.PI;return[r.start+i*10000,18.5204+0.003*Math.sin(a),73.8567+0.004*Math.cos(a),560,5,null,i*20];});
    return{state:r.state,kind:r.kind,start:r.start,end:Date.now(),movingMs:20*60000,distanceM:2100,steps:2400,spm:112,stepSrc:'counter',gps:'ok',accuracy:5,count:pts.length,from:from||0,points:pts.slice(from||0)};};
  const own={
    Filesystem:{readFile:async({path})=>{const v=J('file:'+path,'null');if(v==null)throw new Error('File does not exist');return{data:v};},writeFile:async({path,data})=>{put('file:'+path,data);return{uri:path};}},
    Preferences:{get:async({key})=>({value:J('kv:'+key,'null')}),set:async({key,value})=>put('kv:'+key,value),remove:async({key})=>localStorage.removeItem('t:kv:'+key)},
    LocalNotifications:{checkPermissions:async()=>({display:P.perm}),requestPermissions:async()=>({display:P.perm}),getPending:async()=>({notifications:[]})},
    WaterReminder:{takeLogged:async()=>({drinks:[]}),schedule:async o=>{P.plans.water=o;return{count:4};},takePick:async()=>({pick:false})},
    LogReminder:{schedule:async o=>{P.plans.log=o;return{count:1};},takeOpen:async()=>({})},
    MoveReminder:{checkPermissions:async()=>({activity:P.perm}),configure:async o=>P.perm==='granted'?{on:o.on}:{on:false,reason:'denied'}},
    HealthConnect:{available:async()=>({available:true}),granted:async()=>({read:[],write:[]})},
    PhoneSteps:{checkPermissions:async()=>({activity:P.perm}),requestPermissions:async()=>({activity:P.perm}),status:async()=>({available:true,permission:P.perm==='granted',active:false})},
    Speech:{available:async()=>({ok:true}),listen:async()=>({text:''}),stop:async()=>P.fire('Speech.end',{text:J('say','""')}),
      start:async()=>{if(P.perm!=='granted')denied('Microphone not allowed');setTimeout(()=>P.fire('Speech.partial',{text:J('say','""')}),200);return{};}},
    // Scan a packet: Google's scanner and Open Food Facts
    Scan:{start:async()=>({code:'8901234567890'}),lookup:async()=>{if(localStorage.getItem('t:offline')==='true')throw Object.assign(new Error('offline'),{code:'offline'});
      return{status:200,body:JSON.stringify({status:1,product:{product_name:'Butter biscuits',brands:'Sample Foods',quantity:'120 g',product_quantity:'120',product_quantity_unit:'g',serving_size:'4 biscuits (40 g)',serving_quantity:'40',nutriments:{'energy-kcal_100g':480,proteins_100g:7,carbohydrates_100g:68,fat_100g:20,sugars_100g:24,'saturated-fat_100g':9.5,sodium_100g:.36},ingredients_text_en:'Refined Wheat Flour (Maida), Sugar, Palm Oil, Invert Syrup, Milk Solids, Raising Agents (INS 503, INS 500), Emulsifier (INS 322)',allergens_tags:['en:gluten','en:milk'],nova_group:4}})};}},
    WalkTracker:{checkPermissions:async()=>({location:P.perm,activity:P.perm}),requestPermissions:async()=>({location:P.perm,activity:P.perm}),
      start:async({kind})=>{if(P.perm!=='granted')denied('Location permission denied');put('rec',{state:'recording',kind,start:Date.now()-20*60000});return walkSt(0);},
      pause:async()=>{put('rec',{...rec(),state:'paused'});return walkSt(1e9);},resume:async()=>{put('rec',{...rec(),state:'recording'});return walkSt(1e9);},
      stop:async()=>{const s=walkSt(0);put('rec',null);return s;},discard:async()=>put('rec',null),status:async o=>walkSt(o&&o.from)}};
  const plugin=n=>new Proxy({},{get:(_,m)=>m==='then'?undefined:m==='addListener'?async(ev,f)=>{const L=on[n+'.'+ev]=on[n+'.'+ev]||[];L.push(f);return{remove(){const i=L.indexOf(f);if(i>=0)L.splice(i,1);}};}:(own[n]||{})[m]||(async()=>({}))});
  window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{},registerPlugin:plugin};
  // the AI, in the answer format of whichever one the app asks
  window.__lmAiServerStub={url:'https://ai.test/ai',token:async()=>'test-app-check-token'};
  window.fetch=async(u,o)=>{
    u=String(u);if(localStorage.getItem('t:offline')==='true')throw new TypeError('Failed to fetch');
    const body=String(o&&o.body||''),gem=/generativelanguage/.test(u);
    if(!gem&&!/ai\.test|anthropic/.test(u))return{ok:false,status:404,text:async()=>'',json:async()=>({}),clone(){return this;}};
    P.ai++;await new Promise(r=>setTimeout(r,400));
    const t=/You log how a person feels/.test(body)?'{"feelings":[]}'
      :/Split each meal/.test(body)?'[]'
      :/Rest of today plan/.test(body)?JSON.stringify({headline:'Light dinner',meals:[{meal:'Dinner',by:'9:00 PM',eat:'2 chapati, 1 katori dal',kcal:420,protein:16}],tip:'Drink some water'})
      :/reviewing one whole day/.test(body)?JSON.stringify({rating:'✅ Solid',summary:'A steady day.',food_insight:'Good protein at dinner.',top_win:'You walked.',focus_next:'More water.',recovery_tip:'Sleep early.',tomorrow:{}})
      :/JSON/.test(body)?JSON.stringify({emoji:'🥚',items:[{name:'boiled egg',calories:140,protein:12,carbs:1,fat:10}]}):'A steady week.';
    const a={plan:'early',used:P.ai,limit:40,resetsAt:Date.now()+3*3600e3};
    return{ok:true,status:200,clone(){return this;},text:async()=>'',json:async()=>/"op":"status"/.test(body)?{enabled:true,allowance:a}
      :gem?{candidates:[{content:{parts:[{text:t}]}}],usageMetadata:{promptTokenCount:100,candidatesTokenCount:50}}
      :{content:[{type:'text',text:t}],usage:{input_tokens:100,output_tokens:50},allowance:a}};};
}

// ── a person with a phone in the hand ──
async function pickUp(b,o={}){
  const c=await b.newContext({viewport:o.size||{width:393,height:860},deviceScaleFactor:FULL?1:2,colorScheme:o.scheme||'dark',timezoneId:'Asia/Kolkata',locale:'en-IN',isMobile:true,hasTouch:true});
  const p=await c.newPage(),errors=[];p.setDefaultTimeout(6000);
  p.on('pageerror',e=>errors.push('error in the app: '+e.message));
  p.on('console',m=>{if(m.type()==='error'&&!/favicon|Failed to load resource/.test(m.text()))errors.push('error in the app: '+m.text().slice(0,300));});
  await p.route(/^https?:/,r=>{const u=new URL(r.request().url());if(u.origin!=='https://localhost')return r.abort();
    const f=path.join(www,decodeURIComponent(u.pathname));return f.startsWith(www+path.sep)&&fs.existsSync(f)?r.fulfill({path:f}):r.fulfill({status:404,body:''});});
  await p.addInitScript(phone,{shift:SHIFT,perm:o.perm||'granted',seed:o.seed||null});
  const me={p,c,errors,name:o.name||'main',
    W:ms=>p.waitForTimeout(ms||550),
    // a real tap: Playwright scrolls there, waits until it holds still, and fails if anything else is on top
    tap:async(what,w)=>{const l=(typeof what==='string'?p.locator(what):what).first();await l.tap();await me.W(w);},
    // a finger held down for ms
    hold:async(l,ms)=>{const r=await l.first().boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2,cdp=await c.newCDPSession(p),t=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
      await t('touchStart',[{x,y}]);await me.W(ms);await t('touchEnd',[]);await cdp.detach();await me.W(900);},
    btn:(name,scope)=>(scope?p.locator(scope):p).getByRole('button',{name}),
    see:async t=>{await p.waitForFunction(([s,f])=>{const x=document.body.innerText.replace(/\s+/g,' ');return f==null?x.toLowerCase().includes(s.toLowerCase()):new RegExp(s,f).test(x);},
      t instanceof RegExp?[t.source,t.flags]:[t,null],{timeout:6000}).catch(()=>{throw new Error(`${t} is not on the screen`);});},
    open:async()=>{await p.goto('https://localhost/index.html');await p.locator('.dock-tab, .x-btn').first().waitFor({timeout:20000});await me.W(1200);},
    tab:async n=>{await me.tap(p.locator('.dock-tab').nth(['Home','Food','Fitness','Progress','Settings'].indexOf(n)),700);
      if(!(await p.locator('.dock-tab').nth(['Home','Food','Fitness','Progress','Settings'].indexOf(n)).evaluate(e=>e.classList.contains('on'))))throw new Error(`the ${n} tab did not open`);},
    add:async name=>{await me.tab('Home');await me.tap('.dock-add',600);await me.tap(me.btn(name,'.x-sheet'),600);},
    gone:async()=>{await p.locator('.x-sheet').waitFor({state:'detached',timeout:6000}).catch(()=>{throw new Error('the panel is still open after saving');});await me.W();},
    pic:n=>p.screenshot({path:path.join(out,slug(me.name+' '+n)+'.png')}),
    // anything wrong that shows on any screen
    look:async()=>{const bad=await p.evaluate(()=>{const r=[],t=document.body.innerText;
        const m=t.match(/.{0,30}(\bNaN\b|\bundefined\b|\[object Object\]|\bInfinity\b|Invalid Date).{0,30}/);if(m)r.push('broken text: "'+m[0].trim()+'"');
        if(t.trim().length<20)r.push('the screen is blank');
        const d=document.scrollingElement;if(d.scrollWidth>innerWidth+1)r.push(`wider than the phone (${d.scrollWidth} of ${innerWidth})`);
        const h=[...document.querySelectorAll('.x-head h1')].find(e=>e.offsetHeight),pill=document.querySelector('.top-pill');
        if(h&&pill&&d.scrollTop<1&&pill.getBoundingClientRect().bottom>h.getBoundingClientRect().top+1)r.push('a reminder at the top covers the title '+h.innerText);
        const s=document.querySelector('.x-sheet');if(s&&s.scrollWidth>s.clientWidth+1)r.push('the panel is wider than the phone');return r;});
      bad.push(...errors.splice(0));if(bad.length)throw new Error(bad.join('; '));}};
  return me;
}
// one part: what broke is noted with a picture, then the app is opened again so that the rest still gets its turn
async function part(me,name,fn){
  if(process.env.DEBUG)console.error(new Date().toISOString().slice(11,19),me.name,name);
  if(ONLY&&!me.must&&!name.toLowerCase().includes(ONLY))return;
  try{await fn();await me.look();results.push({ok:true,name});}
  catch(e){const f='FAILED-'+slug(me.name+' '+name)+'.png';await me.p.screenshot({path:path.join(out,f)}).catch(()=>{});
    results.push({ok:false,name:me.name+': '+name,why:String(e.message).split('\n').slice(0,FULL||process.env.DEBUG?12:4).join(' ').slice(0,900),f});me.errors.length=0;
    await me.open().catch(()=>{});}
}
async function setup(me){
  await me.open();await me.tap(me.btn('Let’s go'));
  await me.p.getByLabel('Your name').fill('Asha');await me.tap(me.btn('A woman'));await me.p.getByLabel('Your age in years').fill('34');await me.tap(me.btn(/^Next/));
  await me.p.getByLabel('Height in cm').fill('165');await me.p.getByLabel('Weight in kg').fill('62');await me.tap(me.btn(/^Next/));
  await me.tap(me.btn('Lose fat'));await me.tap(me.btn(/^Next/));await me.see('When does your day start?');await me.tap(me.btn(/^Next/));
  for(let i=0;i<3&&!(await me.p.getByText('all set, Asha').count());i++)await me.tap(me.btn(/^Next/));   // health conditions, the phone
  await me.see('all set, Asha');await me.tap(me.btn('Show me around'),700);
  for(let i=0;i<10&&await me.p.locator('.tour').count();i++)await me.tap(me.p.locator('.tour .x-btn').last(),450);
  if(await me.p.locator('.tour').count())throw new Error('the tour does not end');
  await me.see('Nothing logged yet');
}
const fuel=me=>me.p.getByRole('button',{name:/^FUEL/i}).first();

// ── every night: a day with the app ──
async function day(b){
  const me=await pickUp(b,{name:'day'}),{p}=me;
  me.must=true;await part(me,'First time: setup and the tour',()=>setup(me));me.must=false;
  if(results.some(r=>!r.ok)){await me.c.close();return null;}   // nothing else can be tried
  await part(me,'Log a meal from +: on Food, and in Fuel on Home',async()=>{
    await me.add(/Food/);await p.locator('.x-sheet textarea').fill('2 boiled eggs');await me.tap(me.btn('Save','.x-sheet-head'));await me.gone();
    await me.tab('Food');await me.see('2 boiled eggs');await me.see('140 kcal');await me.pic('meal');
    await me.tab('Home');await fuel(me).filter({hasText:'140'}).waitFor().catch(()=>{throw new Error('Fuel on Home does not show the 140 kcal');});});
  await part(me,'Log a meal by voice in the box on Food',async()=>{
    await me.tab('Food');const box=p.locator('textarea[data-voice-ta]').first();await p.evaluate(()=>localStorage.setItem('t:say',JSON.stringify('one bowl poha')));
    await me.tap(p.getByRole('button',{name:/speak|say|voice|mic/i}),900);await box.filter({hasText:'one bowl poha'}).waitFor();
    await me.tap('[data-voice-stop]',700);await me.tap(p.getByRole('button',{name:'Save',exact:true}),900);
    await me.see('one bowl poha');await me.see('280');});
  await part(me,'Scan a packet: only looking, then added',async()=>{
    await me.tab('Food');await me.tap(me.btn(/^\W*Scan a packet/),900);await me.see('Once in a while');await me.see('Just looking');await me.pic('packet');
    await me.tap(p.locator('.x-sheet').getByLabel('Close'));await me.gone();if(await p.getByText(/Butter biscuits/).count())throw new Error('only looking logged the packet');
    await me.tap(me.btn(/^\W*Scan a packet/),900);await me.tap(me.btn('Add to my food'),700);await me.tap(p.getByLabel('Less'));await me.tap('[data-sheet-save]',900);await me.gone();
    await me.see('Butter biscuits, 3 biscuits, 30 g');await me.see('144 kcal');});
  await part(me,'Floors from Home: each tap adds',async()=>{await me.tab('Home');await me.tap(me.btn('Add 1 floor'));await me.tap(me.btn('Add 3 floors'));await me.see(/\b4\s*of \d+[\s\S]*Logged by you/);});
  await part(me,'Water from Home',async()=>{await me.tab('Home');await me.tap(me.btn('Add 250 ml'));await me.tap(me.btn('Add 500 ml'));await me.see(/\b0?\.?75 ?L|750/i);});
  await part(me,'A coffee',async()=>{await me.tab('Home');await me.tap(me.btn('Add 1 cup of coffee'),700);await me.tap(me.btn('Caffeine: the day'),700);await me.see(/\d+ ?mg/);await me.pic('coffee');
    await me.open();});
  await part(me,'A chai typed in a meal: under Coffee & tea too',async()=>{
    await me.add(/Food/);await p.locator('.x-sheet textarea').fill('2 idli and 1 masala chai');await me.tap(me.btn('Save','.x-sheet-head'));await me.gone();
    await me.tab('Food');const row=p.locator('[data-coffee-food] .x-entry').filter({hasText:'Masala chai'});await row.filter({hasText:/In your/}).waitFor();
    await me.see(/2 cups · ≈105 mg caffeine/);await me.pic('meal-chai');await me.tap(row,700);await me.see('2 idli and 1 masala chai');await me.open();});
  // before the walk: a walk ticks off the day's cardio by itself
  await part(me,'Workout: an exercise done',async()=>{await me.tab('Fitness');const n=await me.btn('Mark done').count();await me.tap(me.btn('Mark done'),700);
    if(await me.btn('Mark done').count()!==n-1)throw new Error('the exercise is not marked done');await me.pic('workout');});
  await part(me,'Record a walk: start, pause, leave the app and come back, finish',async()=>{
    await me.add(/Start a walk/);await me.see('Walk starts in');await p.getByText('Pause').first().waitFor({timeout:9000});await me.see(/2\.1/);await me.pic('walk');
    await me.tap(me.btn(/Pause/));await me.see('Resume');await me.tap(me.btn(/Resume/));await me.see('Pause');
    await me.open();if(!(await p.getByText('Pause').count()))await me.tap(p.getByLabel('Open the recording'),700);
    await me.tap(me.btn(/Finish/),600);await me.tap(me.btn('Save walk'),1000);await me.see('Walk saved');await me.pic('walk-saved');await me.tap(me.btn('See route'),900);await me.see('Moving time');await me.pic('walk-page');await me.tap(p.getByLabel('Back',{exact:true}),700);
    await me.tab('Fitness');await me.see(/2\.1\d? ?km/);});
  await part(me,'Sleep',async()=>{await me.add(/Sleep/);await me.tap(me.btn('Good','.x-sheet'));await me.tap(me.btn(/Save sleep/));await me.gone();
    await me.tab('Home');if(await p.getByText('tap to log').count()&&await p.getByRole('button',{name:'Sleep — tap to log'}).count())throw new Error('Home still asks for the sleep');});
  await part(me,'Weight: on Home and Progress',async()=>{await me.add(/Weight/);await p.locator('.x-sheet input').first().fill('61.4');if(await p.locator('[data-weight-ruler]').count())await me.look();await me.tap('[data-sheet-save]');await me.gone();
    await me.tab('Home');await me.see('61.4');await me.tab('Progress');await me.see('61.4');});
  await part(me,'A feeling',async()=>{await me.add(/Feeling/);await me.tap(p.locator('.x-sheet .x-chip').filter({hasText:'Gas'}));await me.pic('feeling');
    await me.tap(p.locator('.x-sheet').getByLabel('Close'));await me.gone();await me.see('Gas');});
  await part(me,'Change a meal, then delete one',async()=>{
    await me.tab('Food');await me.tap(p.getByText('2 boiled eggs').first(),700);await me.tap(me.btn('Edit','.x-sheet'),600);await p.locator('.x-sheet textarea').first().fill('3 boiled eggs');await me.tap(me.btn(/^Save/,'.x-sheet'),1500);
    await me.see('3 boiled eggs');if(await p.locator('.x-sheet').count()){await me.tap(p.locator('.x-sheet').getByLabel('Close'));await me.gone();}
    await p.getByText('one bowl poha').first().scrollIntoViewIfNeeded();await me.tap(p.getByText('one bowl poha').first(),700);await me.pic('edit');
    // a tap alone keeps the meal; pressing and holding deletes it
    const del=me.btn(/Hold to delete/,'.x-sheet');await me.tap(del,900);if(!(await p.locator('.x-sheet').count()))throw new Error('one tap should not delete');await me.hold(del,1100);
    await p.getByText('one bowl poha').first().waitFor({state:'detached',timeout:4000}).catch(()=>{throw new Error('the deleted meal is still there');});   /* its copy turns to dust first */});
  await part(me,'Turn on water reminders: the phone gets them',async()=>{
    await me.tab('Settings');await me.tap(p.getByRole('button',{name:/Reminders/}),700);
    await me.tap("//*[normalize-space(text())='Sips through the day']/following::button[normalize-space()='On'][1]",900);await me.pic('reminders');
    if(!(await p.evaluate(()=>window.__phone.plans.water&&window.__phone.plans.water.on!==false)))throw new Error('no water reminders reached the phone');});
  await part(me,'Ask the coach about the day',async()=>{await me.tab('Home');await me.tap(me.btn(/Ask the coach|coach’s review/),900);
    for(let i=0;i<2;i++){const c=p.locator('[data-ai-consent]');if(await c.count())await me.tap(me.btn('Allow','.x-sheet'),900);
      else if(!(await p.getByText('A steady day').count())&&await me.btn(/Ask the coach|review/i).count()&&!i)await me.tap(me.btn(/Ask the coach|Review|Get/i),900);}
    await me.see('A steady day');await me.pic('coach');});
  await part(me,'Close the app and open it: everything is still there',async()=>{
    await me.W(1500);await me.open();if(await me.btn('Let’s go').count())throw new Error('the app starts from the setup again');
    await me.see('61.4');await me.tab('Food');await me.see('3 boiled eggs');await me.tab('Fitness');await me.see(/2\.1\d? ?km/);
    for(const t of ['Progress','Settings','Home']){await me.tab(t);await me.look();}await me.pic('end');});
  const kept=await p.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k!=='t:seeded')));
  await me.c.close();return kept;
}

// ── every Friday: every screen ──
// every button on what's open can really be tapped (tried, not pressed), and nothing on it is broken
async function check(me,n){
  await me.W(500);await me.pic(n);await me.look();
  const covered=[],L=me.p.locator(await me.p.locator('.x-sheet').count()?'.x-sheet button:visible:enabled':'button:visible:enabled'),c=Math.min(await L.count(),90);
  for(let i=0;i<c;i++){try{await L.nth(i).tap({trial:true,timeout:900});}
    catch(e){const why=/intercepts pointer events/.test(e.message)?'covered':/outside of the viewport/.test(e.message)?'off the screen':null;
      if(why){const t=await L.nth(i).evaluate(x=>(x.getAttribute('aria-label')||x.innerText||x.className).replace(/\s+/g,' ').slice(0,40)).catch(()=>null);if(t)covered.push(`"${t}" is ${why}`);}}}
  if(covered.length)throw new Error("can't be tapped: "+covered.slice(0,6).join(', '));
  // laid out badly: a title broken inside a word, a button cut off at the side, a card with no margin
  const bad=await me.p.evaluate(()=>{const r=[],sheet=document.querySelector('.x-sheet'),top=sheet||document.body,seen=e=>e.offsetHeight>0&&getComputedStyle(e).visibility!=='hidden';
    const slides=e=>{for(let x=e.parentElement;x&&x!==document.body;x=x.parentElement)if(x.scrollWidth>x.clientWidth+1&&/auto|scroll/.test(getComputedStyle(x).overflowX))return true;return false;};
    for(const h of top.querySelectorAll(sheet?'.x-sheet-head h2':'.x-head h1')){if(!seen(h))continue;const w=document.createTreeWalker(h,NodeFilter.SHOW_TEXT);
      for(let n;n=w.nextNode();)for(const m of n.data.matchAll(/[^\s\u2010-\u2014-]+/g)){const g=document.createRange();g.setStart(n,m.index);g.setEnd(n,m.index+m[0].length);
        if(new Set([...g.getClientRects()].map(c=>Math.round(c.top))).size>1)r.push(`the title breaks inside "${m[0]}"`);}}
    for(const e of top.querySelectorAll('button,.x-card')){if(!seen(e)||slides(e))continue;const c=e.getBoundingClientRect(),t=(e.innerText||'').replace(/\s+/g,' ').slice(0,40);
      if(c.right>innerWidth+1)r.push(`"${t}" runs off the side`);else if(!sheet&&e.matches('.x-card')&&c.width>innerWidth-8)r.push(`the card "${t}" has no margin`);}
    return r;});
  if(bad.length)throw new Error(bad.slice(0,4).join('; '));
}
async function everywhere(b,o){
  const me=await pickUp(b,o),{p}=me;await me.open();
  for(const t of ['Home','Food','Fitness','Progress','Settings'])await part(me,t,async()=>{await me.tab(t);await check(me,t);});
  for(const t of ['Food','Fitness'])await part(me,t+' history',async()=>{await me.tab(t);await me.tap(p.getByRole('button',{name:'History',exact:true}).or(p.getByRole('tab',{name:'History',exact:true})),600);await check(me,t+' history');});
  await part(me,'Steps',async()=>{await me.tab('Home');await me.tap(p.getByLabel('Steps and walks'),700);await check(me,'steps');});
  await me.open();await part(me,'In and out',async()=>{await me.tab('Home');await me.tap(p.getByLabel(/^Calories burned/),700);await check(me,'in-and-out');});
  await me.open();await me.tap('.dock-add',600);
  const panels=(await p.locator('.x-sheet button').evaluateAll(a=>a.map(e=>e.innerText.trim().split('\n').map(s=>s.trim()).filter(s=>/[a-z]/i.test(s))[0]))).filter(t=>t&&!/^Start a/.test(t));
  if(panels.length<8)results.push({ok:false,name:me.name+': the + panel',why:'only shows '+panels.join(', '),f:''});
  await me.open();
  for(const t of panels)await part(me,'+ '+t,async()=>{await me.tab('Home');await me.tap('.dock-add',600);await me.tap(p.locator('.x-sheet button').filter({hasText:t}),700);await check(me,'add '+t);
    await me.open();});
  await me.tab('Settings');const pages=(await p.locator('.x-wrap .x-list button.x-item .t').allInnerTexts()).map(t=>t.trim());
  if(pages.length<10)results.push({ok:false,name:me.name+': Settings',why:'only shows '+pages.join(', '),f:''});
  for(const t of pages)await part(me,'Settings: '+t,async()=>{
    const go=async()=>{await me.open();await me.tab('Settings');await me.tap(p.locator('.x-list button.x-item').filter({has:p.getByText(t,{exact:true})}),700);};
    await go();await check(me,'settings '+t);
    if(!o.switches)return;
    // every switch goes on and off again
    const S=p.locator('[role=switch]:visible'),n=await S.count();
    for(let i=0;i<n;i++){if(i>=await S.count())break;const s=S.nth(i),st=()=>s.getAttribute('aria-checked'),label=await s.evaluate(e=>(e.closest('button')||e).innerText.replace(/\s+/g,' ').slice(0,50));
      const was=await st();await s.tap();await me.W(700);await me.look();
      if(await p.locator('.x-sheet').count()){await go();continue;}   // asks something first
      if(i>=await S.count()||await st()===was)throw new Error(`the switch "${label}" does not change`);
      await s.tap();await me.W(600);if(await p.locator('.x-sheet').count()){await go();continue;}
      if(await st()!==was)throw new Error(`the switch "${label}" does not go back`);}});
  await me.c.close();
}
async function oddCases(b,seed){
  let me=await pickUp(b,{name:'no internet',seed:{...seed,'t:offline':'true'}});await me.open();
  await part(me,'No internet: a meal is kept, and the app says why there are no calories',async()=>{
    await me.add(/Food/);await me.p.locator('.x-sheet textarea').fill('1 dosa');await me.tap(me.btn('Save','.x-sheet-head'),1500);await me.pic('meal');
    await me.see(/no (internet )?connection/i);if(await me.p.locator('.x-sheet').count()){if(await me.p.locator('.x-sheet textarea').inputValue()!=='1 dosa')throw new Error('the typed meal is lost');}
    else{await me.tab('Food');await me.see('1 dosa');await me.open();await me.tab('Food');await me.see('1 dosa');}});
  await part(me,'No internet: a meal changed to other food does not keep the old calories',async()=>{const p=me.p;
    await me.open();await me.tab('Food');const card=t=>p.locator('.x-entry').filter({hasText:t}).first();
    if(!/140\s*kcal/.test(await card('3 boiled eggs').innerText()))throw new Error('the eggs have no calories to begin with');
    await me.tap(p.getByText('3 boiled eggs').first(),700);await me.tap(me.btn('Edit','.x-sheet'),600);await p.locator('.x-sheet textarea').first().fill('1 plate biryani');await me.tap(me.btn(/^Save/,'.x-sheet'),1500);
    if(await p.locator('.x-sheet').count()){await me.tap(p.locator('.x-sheet').getByLabel('Close'));await me.gone();}
    await me.see('1 plate biryani');await me.pic('edited meal');if(/140\s*kcal/.test(await card('1 plate biryani').innerText()))throw new Error('the biryani shows the calories of the eggs');});
  await part(me,'No internet: water, weight and every tab still work',async()=>{await me.open();await me.tab('Home');await me.tap(me.btn('Add 250 ml'));await me.see(/1 ?L|1,?000/);
    for(const t of ['Food','Fitness','Progress','Settings','Home']){await me.tab(t);await me.look();}});
  await me.c.close();
  me=await pickUp(b,{name:'body',seed});await me.open();
  await part(me,'Body: no waist, neck or body fat until they are measured, then body fat shows',async()=>{const p=me.p,body=async()=>{await me.tab('Settings');await me.tap(p.locator('.x-item').filter({hasText:'Body'}).first(),900);};
    await body();await me.see(/Waist —/);await me.see(/Neck —/);await me.see(/Body fat —/);await me.pic('not measured');
    await me.tap(me.btn('Edit measurements'),900);const F=l=>p.locator('.x-sheet label').filter({hasText:l}).locator('input').first();
    for(const [l,v] of [['Neck','32'],['Waist','76'],['Hips','97']])await F(l).fill(v);
    await me.pic('measuring');await me.tap('[data-sheet-save]');await me.gone();await me.see(/Body fat \d\d(\.\d)?%/);await me.see(/Waist 76\.0 cm/);await me.pic('measured');});
  await me.c.close();
  me=await pickUp(b,{name:'permissions denied',perm:'denied',seed});await me.open();
  await part(me,'Location denied: a walk says what to allow',async()=>{await me.add(/Start a walk/);await me.W(4500);await me.pic('walk');await me.see(/allow.*location|location.*allow/i);await me.look();await me.tab('Fitness');});
  await part(me,'Microphone denied: food can still be typed',async()=>{await me.open();await me.tab('Food');await me.tap(me.p.getByRole('button',{name:/speak|say|voice|mic/i}),1200);await me.pic('mic');await me.look();
    await me.open();await me.add(/Food/);await me.p.locator('.x-sheet textarea').fill('1 idli');await me.tap(me.btn('Save','.x-sheet-head'));await me.gone();await me.tab('Food');await me.see('1 idli');});
  await part(me,'Notifications denied: Reminders says so',async()=>{await me.open();await me.tab('Settings');await me.tap(me.p.getByRole('button',{name:/Reminders/}),900);await me.pic('reminders');await me.see(/notifications.{0,60}(off|allow|block|denied)|(allow|turn on).{0,40}notifications/i);});
  await me.c.close();
}

(async()=>{
  const t0=Date.now(),b=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
  const seed=await day(b);
  if(FULL&&seed){
    const fresh=await (async()=>{const m=await pickUp(b,{name:'new'});await setup(m);await m.W(1500);const s=await m.p.evaluate(()=>({...localStorage}));await m.c.close();return s;})();
    delete fresh['t:seeded'];
    await everywhere(b,{name:'dark',seed,switches:true});
    await everywhere(b,{name:'light',seed,scheme:'light'});
    await everywhere(b,{name:'small phone',seed,size:{width:320,height:600}});
    await everywhere(b,{name:'new person',seed:fresh});
    await oddCases(b,seed);
  }
  await b.close();
  const bad=results.filter(r=>!r.ok);
  console.log(results.map(r=>r.ok?'✓ '+r.name:`✗ ${r.name} — ${r.why}${r.f?`\n    picture: test-results/user/${r.f}`:''}`).join('\n'));
  console.log(`\n${results.length-bad.length} of ${results.length} worked (${Math.round((Date.now()-t0)/1000)} s)`+(bad.length?' — this build should not go out':''));
  process.exit(bad.length?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
