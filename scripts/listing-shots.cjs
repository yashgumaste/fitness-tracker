// The pictures in the README (docs/screenshots/) and in the Google Play listing (docs/play/screenshot-N.png), taken
// from a built www/ with sample data and a stand-in AI. Play's are drawn around the app's screens by listing-art.cjs, and
// all 8 side by side are the banner at the top of the README (docs/screenshots/day.png). The nightly build retakes them after each release; a picture
// is replaced only when the app really looks different (waves that moved a little don't count).
//   node scripts/build-web.cjs            && node scripts/listing-shots.cjs github
//   STORE=play node scripts/build-web.cjs && node scripts/listing-shots.cjs play
// Optional: a folder to write to instead (every picture is written there). PW_PATH / CHROME as in tests/smoke.cjs.
// The widget pictures (dashboard_widget, tummy_widget) are drawn by Android, not by the app's page: made by hand.
const path=require('path'),fs=require('fs');
const {chromium}=require(process.env.PW_PATH||'playwright');
const {listingArt}=require('./listing-art.cjs');
const root=path.join(__dirname,'..'),kind=process.argv[2],outArg=process.argv[3];
if(!['github','play'].includes(kind))throw new Error('usage: listing-shots.cjs github|play [folder]');
const PLAY=kind==='play';
// the built version, marked as seen already: What's new opens by itself after an update, over the screens
const VERSION=(fs.readFileSync(path.join(root,'www','native.js'),'utf8').match(/ver:'([^']+)'/)||[])[1];
if(!VERSION)throw new Error('no version in www/native.js: build www/ first');
const out=outArg?path.resolve(outArg):path.join(root,'docs',PLAY?'play':'screenshots');fs.mkdirSync(out,{recursive:true});
// Play's cards are enlarged up to 3 times; the README shows 540×1170
const SIZE={viewport:{width:360,height:780},deviceScaleFactor:PLAY?3:1.5};
const EVENING='2026-11-09T20:30:00+05:30',LUNCH='2026-11-09T14:15:00+05:30',WALK='2026-11-09T06:49:00+05:30';

// the sample week and the stand-in AI come from the smoke test: the ()=>{…} of its first addInitScript
const smoke=fs.readFileSync(path.join(root,'tests','smoke.cjs'),'utf8');
const a=smoke.indexOf('await p.addInitScript(()=>{')+'await p.addInitScript('.length,z=smoke.indexOf('\n  await p.goto(');
const sample=eval(smoke.slice(a,z).replace(/\);\s*$/,''));

// on top of it: set up already, more of a normal life, and fuller answers from the coach (a function run in the page)
function more({theme,play,fresh,version}){
  localStorage.setItem('lm-seen-version',version);window.__lmNoCheer=true;
  if(fresh){for(const k of ['lm-diet-v1','lm-walk-v1','lm-steps-v1','lm-weight-v1'])localStorage.removeItem(k);return;}
  localStorage.removeItem('kv:anthropic_key');
  const day=i=>{const d=new Date('2026-11-09T12:00:00+05:30');d.setDate(d.getDate()-i);return d.toLocaleDateString('en-CA');};
  const put=(k,v)=>localStorage.setItem(k,JSON.stringify(v)),ts=(d,h)=>new Date(`${d}T${h}:00+05:30`).getTime();
  put('lm-prefs-v1',{theme,proIntro:1,setupDone:true,dayStart:'07:00',aiShare:true,aiShareAt:Date.now(),
    profile:{name:'Aditi',gender:'female',age:31,goal:'lose',activity:'light'},goalsSet:true,
    goals:{calMin:1500,calMax:1700,protein:100,steps:10000,floors:10,walkSteps:3400,walkKm:2,walkMin:30,water:2500}});
  put('lm-body-v1',{age:31,weightKg:64.2,heightCm:163,neckCm:32,waistCm:76,hipCm:98});
  const sleep={},water={},weight={};
  for(let i=0;i<14;i++){const d=day(i);
    sleep[d]={bed:['23:00','22:45','23:20','23:10','22:50','23:30','23:05'][i%7],wake:['06:10','06:20','06:15','06:30','06:05','06:40','06:10'][i%7],q:4,wakes:i%3?0:1};
    water[d]=[['07:10',250],['10:15',500],['13:20',500],['16:40',500],...(i%3?[['19:30',250]]:[])].map(([h,ml])=>({ts:ts(d,h),ml}));
    if(i%3===0)weight[d]=+(64.2+i*0.09).toFixed(1);}
  const walks=JSON.parse(localStorage.getItem('lm-walk-v1')||'{}');Object.keys(walks).sort().forEach((d,i)=>{walks[d].dayTotal=String([8420,10350,9120,11240,7680,10900,9000][i%7]);});put('lm-walk-v1',walks);
  put('lm-sleep-v1',sleep);put('lm-water-v1',water);put('lm-weight-v1',weight);
  const plain=window.fetch;
  window.fetch=async(u,o)=>{
    const body=String(o&&o.body||'');let r=null;
    if(/reviewing one whole day/.test(body))r={rating:'✅ Solid day',
      summary:'10,120 steps with a brisk morning walk, and under your calories. Protein was the one gap: 34 g of 100.',
      food_insight:'Poha and the dal-chapati lunch were light and balanced, but protein stayed low all day. Make dinner protein-first: paneer bhurji or 2 eggs with dal, and keep rice to half a katori.',
      walk_insight:'Morning walk: 2.9 km in 39 min (13:27 min/km, 4.5 km/h) at 112 steps a minute, a steady brisk pace. The evening stroll added 1.2 km. Both are above your 7-day average.',
      workout_insight:null,body_insight:'7 h 10 min of sleep. Water came late: most of it after 4 PM.',
      top_win:'Two walks and your step goal done before 7 PM.',focus_next:'Protein at every meal: aim for 20 g at breakfast.',recovery_tip:'Stretch your calves for 5 minutes before bed.',
      tomorrow:{Breakfast:'Besan chilla with a katori of curd: about 20 g protein.',Lunch:'2 chapati, dal, sabji and a bowl of sprouts.',Snack:'Roasted chana or buttermilk at 5 PM.',
        Dinner:'Paneer bhurji, 1 chapati and salad, done by 8:30 PM.',walk_morning:'Same route; try 12:45 min/km.',walk_second:'15 minutes after dinner.',keep:[],
        water:'500 ml before 10 AM.',move:'Stand up for a few minutes every hour after lunch.'}};
    if(/Rest of today plan/.test(body))r=new Date().getHours()<17?{headline:'A protein snack before you get hungry, then a light dinner',
      meals:[{meal:'Snack',by:'5:00 PM',eat:'1 bowl sprouts chaat, 1 glass buttermilk',kcal:270,protein:16},{meal:'Dinner',by:'8:30 PM',eat:'1 chapati, 1 katori dal, small katori paneer bhurji, salad',kcal:330,protein:24}],tip:'Water through the afternoon keeps hunger honest'}
      :{headline:'Protein-first dinner, light and early',meals:[{meal:'Dinner',by:'8:45 PM',eat:'2 chapati, 1 katori dal, 1 katori paneer bhurji, salad',kcal:520,protein:34}],tip:'A glass of buttermilk if you’re hungry later'};
    if(!r)return plain(u,o);
    const t=JSON.stringify(r),gem=/generativelanguage/.test(String(u));
    return{ok:true,status:200,clone(){return this;},text:async()=>t,json:async()=>gem?{candidates:[{content:{parts:[{text:t}]}}],usageMetadata:{promptTokenCount:1,candidatesTokenCount:1}}
      :{content:[{type:'text',text:t}],usage:{input_tokens:1,output_tokens:1},...(play?{allowance:{plan:'early',used:1,limit:40,resetsAt:Date.now()+3*3600e3}}:{})}};};
}
// a phone with Health Connect connected (only for its settings page, and for a walk being recorded; elsewhere the page
// runs as in a browser)
function phoneWithHealth(walking){
  const own={HealthConnect:{available:async()=>({available:true}),granted:async()=>({read:['Steps','FloorsClimbed'],write:['Nutrition','Hydration','ExerciseSession','Weight','SleepSession','Steps','Distance']})},
    Preferences:{get:async({key})=>({value:localStorage.getItem('kv:'+key)}),set:async({key,value})=>localStorage.setItem('kv:'+key,value)},
    Filesystem:{readFile:async()=>{throw new Error('File does not exist');}},
    WalkTracker:{status:async o=>{if(!walking)return{state:'idle'};
      const start=Date.now()-34*60000,n=170,points=Array.from({length:n},(_,i)=>{const a=i/200*2*Math.PI+.6,r=1+.22*Math.sin(3*a)+.1*Math.cos(5*a);
        return[start+i*12000,18.5204+.0034*r*Math.sin(a),73.8567+.0042*r*Math.cos(a),560+6*Math.sin(a),5,null,i*22];}),from=(o&&o.from)||0;
      return{state:'recording',kind:'walk',start,end:Date.now(),movingMs:33.5*60000,distanceM:2740,steps:3740,spm:114,stepSrc:'counter',gps:'ok',accuracy:4,count:n,from,points:points.slice(from)};}},
    LocalNotifications:{checkPermissions:async()=>({display:'granted'}),getPending:async()=>({notifications:[]})}};
  const plugin=n=>new Proxy({},{get:(_,m)=>m==='then'?undefined:m==='addListener'?async()=>({remove(){}}):(own[n]||{})[m]||(async()=>({}))});
  window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{},registerPlugin:plugin};
}

(async()=>{
  const br=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
  const taken={},failed=[];
  // one phone: opens the app at a time of day, then runs its shots one after the other
  const phone=async({theme='dark',at=EVENING,fresh=false,health=false,walking=false},shots)=>{
    const ctx=await br.newContext({...SIZE,timezoneId:'Asia/Kolkata',locale:'en-IN',isMobile:true,hasTouch:true,colorScheme:theme});
    const p=await ctx.newPage();p.setDefaultTimeout(8000);
    p.on('pageerror',e=>console.log('page error',e.message));
    const blank=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64');
    await p.route(/^https?:/,r=>r.fulfill({status:200,contentType:'image/png',body:blank}));
    await p.clock.setFixedTime(new Date(at));
    await p.addInitScript(sample);await p.addInitScript(more,{theme,play:PLAY,fresh,version:VERSION});if(health||walking)await p.addInitScript(phoneWithHealth,walking);
    await p.goto('file://'+path.join(root,'www','index.html'));await p.waitForTimeout(2500);
    // passing prompts (the floating pills, island tips, toasts) aren't part of the screens
    await p.addStyleTag({content:'.top-pill,.fab-tip,.x-snack'+(PLAY?',.dock,.lm-ping':'')+'{display:none!important}'});
    const W=ms=>p.waitForTimeout(ms||400);
    const u={p,W,
      tab:async i=>{await p.evaluate(()=>{document.querySelector('.x-sheet [aria-label=Close]')?.click();});await W();
        await p.evaluate(i=>document.querySelectorAll('.dock-tab')[i].click(),i);await W(700);await p.evaluate(()=>window.scrollTo(0,0));},
      click:async(sel,txt)=>{const ok=await p.evaluate(([s,t])=>{const e=[...document.querySelectorAll(s)].find(e=>e.textContent.includes(t));if(e)e.click();return!!e;},[sel,txt]);
        if(!ok)throw new Error(`no "${txt}" (${sel})`);await W(600);},
      top:async(sel,gap=80)=>{const ok=await p.evaluate(([s,g])=>{const e=document.querySelector(s);if(e)window.scrollTo(0,e.getBoundingClientRect().top+window.scrollY-g);return!!e;},[sel,gap]);if(!ok)throw new Error('no '+sel);},
      open:async k=>{await p.evaluate(k=>window.__lmLogOpen(k),k);await W(900);}};
    for(const [name,go] of shots){
      try{const after=await go(u);await W(2600);if(after)await after();else taken[name]=await p.screenshot();}
      catch(e){failed.push(name);console.log(`::warning::${name}: ${e.message.split('\n')[0]} (its old picture stays)`);}}
    await ctx.close();
  };
  // the app hears a sentence: a stand-in for the phone's speech recognizer, with a waveform
  const hears=async u=>{await u.p.evaluate(()=>{window.LMNative.speech={available:async()=>true,listen:async()=>'',live:async on=>{window.__vo=on;return{stop(){},cancel(){on.end({text:'',cancelled:true});}};}};window.__lmSpeechOn(true);});await u.W();};
  const says=u=>u.p.evaluate(()=>{window.__vo.ready();window.__vo.partial('2 chapati, dal, paneer bhurji and a bowl of curd');
      for(let i=0;i<60;i++)window.__lmVoiceLevel(.25+.6*Math.abs(Math.sin(i*1.7)*Math.cos(i*.45)));});
  const listening=async u=>{await u.tab(1);await hears(u);
    await u.p.evaluate(()=>window.__lmLogOpen('Dinner'));await u.W(700);
    await u.p.evaluate(()=>document.querySelector('.x-sheet [data-speak=sheet]').click());await u.W();
    await says(u);};
  // a scanned packet (a made-up product): the scanner and Open Food Facts are stand-ins
  const packet=async u=>{await u.tab(1);
    await u.p.evaluate(()=>{window.LMNative.scan={start:async()=>'8901234567890',lookup:async()=>({product_name:'Butter biscuits',brands:'Sample Foods',quantity:'120 g',product_quantity:'120',product_quantity_unit:'g',serving_size:'4 biscuits (40 g)',serving_quantity:'40',nutriments:{'energy-kcal_100g':480,proteins_100g:7,carbohydrates_100g:68,fat_100g:20,sugars_100g:24,'saturated-fat_100g':9.5,sodium_100g:.36},ingredients_text_en:'Refined Wheat Flour (Maida), Sugar, Palm Oil, Invert Syrup, Milk Solids, Raising Agents (INS 503, INS 500), Emulsifier (INS 322)',allergens_tags:['en:gluten','en:milk'],nova_group:4})};document.querySelector('[data-scan-btn]').click();});await u.W(900);};
  const caffeine=async u=>{await u.tab(0);
    for(const [at,size] of [['08:10','r'],['11:20','s']]){await u.p.clock.setFixedTime(new Date(`2026-11-09T${at}:00+05:30`));await u.p.click(`[data-caf-add="${size}"]`);await u.W(1200);}
    await u.p.clock.setFixedTime(new Date(LUNCH));await u.W(300);
    await u.p.click('[data-caf-card]>button');await u.W(700);};
  const tummy=async u=>{await u.tab(1);await u.W(900);await u.top('[data-rod]',90);};
  const sheet=async u=>{await tummy(u);await u.p.click('[data-tummy-gauge]');await u.W(700);};
  const steps=async u=>{await u.tab(0);await u.p.click('[aria-label="Steps and walks"]');await u.W(700);};
  const page=(t,then)=>async u=>{await u.tab(4);await u.p.evaluate(()=>document.querySelector('[aria-label="Back to settings"]')?.click());await u.W();
    if(t)await u.click('.x-item',t);if(then)await then(u);};
  const history=i=>async u=>{await u.tab(i);await u.click('.x-seg button','History');};

  // for Play: a screen, with the places of its cards. Each entry of `cards` is a card or the first and last of a few that
  // belong together: [selector, text it has]. `room` puts plain content on a card of its own: some space, a colour, corners
  const screens={};let day=null;
  const screen=(name,cards,{top=0,room={}}={})=>u=>async()=>{
    const found=await u.p.evaluate(([cards,room])=>{
      const find=([sel,has])=>{const e=[...document.querySelectorAll(sel)].find(e=>!has||e.innerText.replace(/^[^\p{L}\d]+/u,'').toLowerCase().startsWith(has.toLowerCase()));if(!e)throw new Error(`no ${sel} ${has||''}`);return e;};
      const page=document.body.innerText;
      return{page,cards:cards.map((c,i)=>{const [a,b]=Array.isArray(c[0])?c.map(find):[find(c),find(c)],A=a.getBoundingClientRect(),B=b.getBoundingClientRect(),q=room[i]||{},m=q.by||0;
        const x=Math.min(A.left,B.left)-m,y=A.top-m,w=Math.max(A.right,B.right)+m-x,h=B.bottom+m-y;if(y<0||y+h>innerHeight+1)throw new Error(`${c} isn't all on the screen`);
        const ca=getComputedStyle(a),cb=getComputedStyle(b),px=v=>parseFloat(v)||0;
        return{x,y,w,h,bg:q.bg||'transparent',r:q.r?[q.r,q.r,q.r,q.r]:[ca.borderTopLeftRadius,ca.borderTopRightRadius,cb.borderBottomRightRadius,cb.borderBottomLeftRadius].map(px),
          text:a===b?a.innerText:a.innerText+'\n'+b.innerText};})};},[cards,room]);
    screens[name]={png:await u.p.screenshot(),w:360,top,boxes:found.cards,text:Object.assign(found.cards.map(c=>c.text),{page:found.page})};};
  const shot=(go,take)=>async u=>{await go(u);return take(u);};
  // the numbers for the widgets: what the app sends them, and what the Tummy sheet and Home's Burned card say
  const numbers=async u=>{const s=await u.p.evaluate(()=>window.__lmWidgetSnap()),t=s.today,next=t.rod.meals[0],full=await u.p.evaluate(()=>document.querySelector('[data-tummy-sheet]').innerText.match(/(\d+)%/)[1]);
    if(!next)throw new Error('the plan for the rest of today is missing');
    day={...day,steps:t.steps,stepGoal:s.stepGoal,lo:s.lo,hi:s.hi,eat:t.eat,pro:t.pro,carbs:t.carbs,fat:t.fat,tPro:s.tPro,tCarbs:s.tCarbs,tFat:s.tFat,tummy:+full,hungry:t.tummy.hungry,
      km:t.walks.reduce((a,w)=>a+w[1],0)+Math.max(0,t.steps-t.walkSteps)*s.kmStep,walks:t.walks.length,next:{meal:next[0],by:next[1],eat:next[2],kcal:next[3],pro:next[4]}};};
  const burned=async u=>{const t=await u.p.evaluate(()=>[...document.querySelectorAll('.x-card')].find(e=>/^\W*burned/i.test(e.innerText)).innerText.replace(/,/g,''));
    day={...day,out:+t.match(/(\d+)\s*kcal so far/)[1],rest:+t.match(/Resting\s+\D*(\d+)/)[1]};};
  // speaking into the box on the Food page
  const speaking=async u=>{await u.tab(1);await hears(u);await u.p.evaluate(()=>document.querySelector('[data-speak=box]').click());await u.W();await says(u);
    await u.p.evaluate(()=>{let e=document.querySelector('textarea');while(e&&!(parseFloat(getComputedStyle(e).borderTopWidth)>0&&parseFloat(getComputedStyle(e).borderTopLeftRadius)>8))e=e.parentElement;if(!e)throw new Error('no box around the words');e.dataset.shot='voice';});};

  const jobs=PLAY?[
    phone({theme:'light',at:LUNCH},[['home',shot(async u=>{await u.tab(0);},u=>async()=>{await burned(u);await screen('home',[['.x-card','Fuel'],['.x-card','Burned']],{top:30})(u)();})]]),
    phone({theme:'light',at:LUNCH},[['tummy',shot(sheet,u=>async()=>{await screen('tummy',[[['[data-tummy-sheet]>div:nth-child(1)'],['[data-tummy-sheet]>div:nth-child(2)']],[['[data-tummy-sheet]>div:nth-child(3)>div:nth-of-type(1)'],['[data-tummy-sheet]>div:nth-child(3)>div:last-child']]],
      {room:{0:{by:12,bg:'#fff',r:30}}})(u)();await numbers(u);})]]),
    phone({theme:'light',at:LUNCH},[['caffeine',shot(caffeine,screen('caffeine',[['.x-sheet .x-card'],['.x-sheet .x-card','Last coffee']]))]]),
    phone({theme:'light'},[['sleep',shot(async u=>{await u.tab(0);await u.open('sleep');},screen('sleep',[['.x-sheet .x-card'],[['.x-sheet .x-item','Went to bed'],['.x-sheet .x-item','Woke up']]]))]]),
    phone({theme:'light',at:WALK,walking:true},[['walk',shot(async u=>{await u.W(1500);},screen('walk',[['div:has(>[aria-label="Route map"])'],[['.x-card','Distance'],['.x-card','Steps a minute']]],{top:30}))]]),
    phone({},[['voice',shot(speaking,screen('voice',[['[data-shot=voice]']]))]]),
    phone({},[['coach',shot(u=>u.open('coach'),screen('coach',[['.x-card','Food'],['.x-card','Walks']]))]]),
  ]:[
    phone({},[['home',u=>u.tab(0)],['food',async u=>{await u.tab(1);}],['food_history',async u=>{await history(1)(u);await u.click('.x-seg button','Every day');}],['fitness',u=>u.tab(2)],
      ['fitness_week',async u=>{await history(2)(u);await u.click('.x-seg button','Week');await u.p.click('.x-ibtn[aria-label="Earlier"]');}],['progress',u=>u.tab(3)],
      ['progress_trends',async u=>{await u.tab(3);await u.p.evaluate(()=>{const e=[...document.querySelectorAll('.x-card')].filter(e=>/^(Steps|Sleep)/.test(e.innerText.trim())).pop();window.scrollTo(0,e.getBoundingClientRect().top+window.scrollY-320);});}]]),
    phone({},[['log_menu',async u=>{await u.tab(0);await u.p.evaluate(()=>document.querySelector('.dock-add').click());}],
      ['water',async u=>{await u.tab(0);await u.p.click('[aria-label="Open water log"]');}],['sleep',async u=>{await u.tab(0);await u.open('sleep');}],
      ['walk',async u=>{await u.tab(0);await u.p.evaluate(()=>document.querySelector('.dock-add').click());await u.W(600);await u.click('.x-sheet .x-card','Add a walk');}],
      ['steps',steps]]),
    phone({},[['settings',page()],['ai',page('Free (Gemini)')],['theme',page('Look & feel')],['colour_picker',page('Look & feel',u=>u.click('.x-btn','Make your own colour'))]]),
    phone({},[['coach_style',page('Coach style')],['coach',u=>u.open('coach')]]),
    phone({at:LUNCH},[['tummy',tummy],['tummy_sheet',sheet],['caffeine',caffeine]]),
    phone({at:LUNCH},[['packet',packet]]),
    phone({},[['voice',listening]]),
    phone({},[['log_food',async u=>{await u.tab(0);await u.open('Dinner');await u.p.fill('.x-sheet textarea','2 chapati, dal, kobi sabji');}]]),
    phone({theme:'light'},[['home_light',u=>u.tab(0)]]),
    phone({fresh:true},[['setup',async()=>{}]]),
    phone({health:true},[['health',page('Health Connect')]]),
  ];
  await Promise.all(jobs);
  if(PLAY){const art=await listingArt(br,screens,day&&day.next&&day.out?day:null);Object.assign(taken,art.pictures);failed.push(...art.failed);
    if(art.banner)taken.day=art.banner;}

  // how much of the picture differs, in percent: each 8×8 block's average colour, so moved waves and font edges don't count
  const cmp=await(await br.newContext()).newPage();
  const differs=(x,y)=>cmp.evaluate(async([x,y])=>{
    const read=async s=>{const i=new Image();i.src='data:image/png;base64,'+s;await i.decode();const c=document.createElement('canvas');c.width=Math.round(i.width/8);c.height=Math.round(i.height/8);
      const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(i,0,0,c.width,c.height);return{w:i.width,h:i.height,d:g.getImageData(0,0,c.width,c.height).data};};
    const A=await read(x),B=await read(y);if(A.w!==B.w||A.h!==B.h)return 100;
    let n=0;for(let i=0;i<A.d.length;i+=4)if(Math.max(Math.abs(A.d[i]-B.d[i]),Math.abs(A.d[i+1]-B.d[i+1]),Math.abs(A.d[i+2]-B.d[i+2]))>40)n++;
    return n/(A.d.length/4)*100;},[x.toString('base64'),y.toString('base64')]);
  let changed=0;
  for(const [n,img] of Object.entries(taken).sort()){
    const f=path.join(PLAY&&n==='day'&&!outArg?path.join(root,'docs','screenshots'):out,n+'.png'),d=fs.existsSync(f)?await differs(fs.readFileSync(f),img):100;
    if(outArg||d>0.1){fs.writeFileSync(f,img);changed++;}
    console.log(`${d>0.1?'new ':'same'} ${n} (${d.toFixed(2)}% different)`);}
  await br.close();
  console.log(`${Object.keys(taken).length} pictures taken, ${changed} replaced${failed.length?`, ${failed.length} failed: ${failed.join(', ')}`:''}`);
  if(!Object.keys(taken).length)process.exit(1);
})().catch(e=>{console.error(e);process.exit(1);});
