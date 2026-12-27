// The pictures in the README (docs/screenshots/) and in the Google Play listing (docs/play/screenshot-N.png), taken
// from a built www/ with sample data and a stand-in AI. The nightly build retakes them after each release; a picture
// is replaced only when the app really looks different (waves that moved a little don't count).
//   node scripts/build-web.cjs            && node scripts/listing-shots.cjs github
//   STORE=play node scripts/build-web.cjs && node scripts/listing-shots.cjs play
// Optional: a folder to write to instead (every picture is written there). PW_PATH / CHROME as in tests/smoke.cjs.
// The widget pictures (dashboard_widget, tummy_widget) are drawn by Android, not by the app's page: made by hand.
const path=require('path'),fs=require('fs');
const {chromium}=require(process.env.PW_PATH||'playwright');
const root=path.join(__dirname,'..'),kind=process.argv[2],outArg=process.argv[3];
if(!['github','play'].includes(kind))throw new Error('usage: listing-shots.cjs github|play [folder]');
const PLAY=kind==='play';
const out=outArg?path.resolve(outArg):path.join(root,'docs',PLAY?'play':'screenshots');fs.mkdirSync(out,{recursive:true});
// Play asks for 9:16 (1080×1920): pages are taken on a taller phone and cut above the island, sheets sit at the
// bottom so they get a 9:16 phone. The README shows 540×1170
const SIZE=PLAY?{viewport:{width:360,height:720},deviceScaleFactor:3}:{viewport:{width:360,height:780},deviceScaleFactor:1.5};
const EVENING='2026-11-09T20:30:00+05:30',LUNCH='2026-11-09T14:15:00+05:30';

// the sample week and the stand-in AI come from the smoke test: the ()=>{…} of its first addInitScript
const smoke=fs.readFileSync(path.join(root,'tests','smoke.cjs'),'utf8');
const a=smoke.indexOf('await p.addInitScript(()=>{')+'await p.addInitScript('.length,z=smoke.indexOf('\n  await p.goto(');
const sample=eval(smoke.slice(a,z).replace(/\);\s*$/,''));

// on top of it: set up already, more of a normal life, and fuller answers from the coach (a function run in the page)
function more({theme,play,fresh}){
  localStorage.setItem('lm-seen-version','1.99');window.__lmNoCheer=true;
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
// a phone with Health Connect connected (only for its settings page; elsewhere the page runs as in a browser)
function phoneWithHealth(){
  const own={HealthConnect:{available:async()=>({available:true}),granted:async()=>({read:['Steps','FloorsClimbed'],write:['Nutrition','Hydration','ExerciseSession','Weight','SleepSession','Steps','Distance']})},
    Preferences:{get:async({key})=>({value:localStorage.getItem('kv:'+key)}),set:async({key,value})=>localStorage.setItem('kv:'+key,value)},
    Filesystem:{readFile:async()=>{throw new Error('File does not exist');}},
    WalkTracker:{status:async()=>({state:'idle'})},
    LocalNotifications:{checkPermissions:async()=>({display:'granted'}),getPending:async()=>({notifications:[]})}};
  const plugin=n=>new Proxy({},{get:(_,m)=>m==='then'?undefined:m==='addListener'?async()=>({remove(){}}):(own[n]||{})[m]||(async()=>({}))});
  window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{},registerPlugin:plugin};
}

(async()=>{
  const br=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
  const taken={},failed=[];
  // one phone: opens the app at a time of day, then runs its shots one after the other
  const phone=async({theme='dark',at=EVENING,fresh=false,health=false,sheets=false},shots)=>{
    const ctx=await br.newContext({...SIZE,...(PLAY&&sheets?{viewport:{width:360,height:640}}:{}),timezoneId:'Asia/Kolkata',locale:'en-IN',isMobile:true,hasTouch:true,colorScheme:theme});
    const p=await ctx.newPage();p.setDefaultTimeout(8000);
    p.on('pageerror',e=>console.log('page error',e.message));
    const blank=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64');
    await p.route(/^https?:/,r=>r.fulfill({status:200,contentType:'image/png',body:blank}));
    await p.clock.setFixedTime(new Date(at));
    await p.addInitScript(sample);await p.addInitScript(more,{theme,play:PLAY,fresh});if(health)await p.addInitScript(phoneWithHealth);
    await p.goto('file://'+path.join(root,'www','index.html'));await p.waitForTimeout(2500);
    // passing prompts (the floating pills, island tips, toasts) aren't part of the screens
    await p.addStyleTag({content:'.top-pill,.fab-tip,.x-snack{display:none!important}'});
    const W=ms=>p.waitForTimeout(ms||400);
    const u={p,W,
      tab:async i=>{await p.evaluate(()=>{document.querySelector('.x-sheet [aria-label=Close]')?.click();});await W();
        await p.evaluate(i=>document.querySelectorAll('.dock-tab')[i].click(),i);await W(700);await p.evaluate(()=>window.scrollTo(0,0));},
      click:async(sel,txt)=>{const ok=await p.evaluate(([s,t])=>{const e=[...document.querySelectorAll(s)].find(e=>e.textContent.includes(t));if(e)e.click();return!!e;},[sel,txt]);
        if(!ok)throw new Error(`no "${txt}" (${sel})`);await W(600);},
      top:async(sel,gap=80)=>{const ok=await p.evaluate(([s,g])=>{const e=document.querySelector(s);if(e)window.scrollTo(0,e.getBoundingClientRect().top+window.scrollY-g);return!!e;},[sel,gap]);if(!ok)throw new Error('no '+sel);},
      open:async k=>{await p.evaluate(k=>window.__lmLogOpen(k),k);await W(900);}};
    for(const [name,go] of shots){
      try{await go(u);await W(2600);taken[name]=await p.screenshot(PLAY?{clip:{x:0,y:0,width:360,height:640}}:{});}
      catch(e){failed.push(name);console.log(`::warning::${name}: ${e.message.split('\n')[0]} (its old picture stays)`);}}
    await ctx.close();
  };
  // the app hears a sentence: a stand-in for the phone's speech recognizer, with a waveform
  const listening=async u=>{await u.tab(1);
    await u.p.evaluate(()=>{window.LMNative.speech={available:async()=>true,listen:async()=>'',live:async on=>{window.__vo=on;return{stop(){},cancel(){on.end({text:'',cancelled:true});}};}};window.__lmSpeechOn(true);});await u.W();
    await u.p.evaluate(()=>window.__lmLogOpen('Dinner'));await u.W(700);
    await u.p.evaluate(()=>document.querySelector('.x-sheet [data-speak=sheet]').click());await u.W();
    await u.p.evaluate(()=>{window.__vo.ready();window.__vo.partial('2 chapati, dal, paneer bhurji and a bowl of curd');
      for(let i=0;i<60;i++)window.__lmVoiceLevel(.25+.6*Math.abs(Math.sin(i*1.7)*Math.cos(i*.45)));});};
  const caffeine=async u=>{await u.tab(0);
    for(const [at,size] of [['08:10','r'],['11:20','s']]){await u.p.clock.setFixedTime(new Date(`2026-11-09T${at}:00+05:30`));await u.p.click(`[data-caf-add="${size}"]`);await u.W(1200);}
    await u.p.clock.setFixedTime(new Date(LUNCH));await u.W(300);
    await u.p.click('[data-caf-card]>button');await u.W(700);};
  const tummy=async u=>{await u.tab(1);await u.W(900);await u.top('[data-rod]',PLAY?70:90);};
  const sheet=async u=>{await tummy(u);await u.p.click('[data-tummy-gauge]');await u.W(700);};
  const steps=async u=>{await u.tab(0);await u.p.click('[aria-label="Steps and walks"]');await u.W(700);};
  const page=(t,then)=>async u=>{await u.tab(4);await u.p.evaluate(()=>document.querySelector('[aria-label="Back to settings"]')?.click());await u.W();
    if(t)await u.click('.x-item',t);if(then)await then(u);};
  const history=i=>async u=>{await u.tab(i);await u.click('.x-seg button','History');};

  const jobs=PLAY?[
    phone({},[['screenshot-1',u=>u.tab(0)],['screenshot-6',u=>u.open('coach')]]),
    phone({at:LUNCH},[['screenshot-2',tummy]]),
    phone({at:LUNCH,sheets:true},[['screenshot-3',sheet],['screenshot-5',caffeine]]),
    phone({},[['screenshot-7',steps]]),
    phone({sheets:true},[['screenshot-4',listening]]),
    phone({},[['screenshot-8',async u=>{await u.tab(4);await u.p.click('[data-pro-banner]');}]]),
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
    phone({},[['voice',listening]]),
    phone({},[['log_food',async u=>{await u.tab(0);await u.open('Dinner');await u.p.fill('.x-sheet textarea','2 chapati, dal, kobi sabji');}]]),
    phone({theme:'light'},[['home_light',u=>u.tab(0)]]),
    phone({fresh:true},[['setup',async()=>{}]]),
    phone({health:true},[['health',page('Health Connect')]]),
  ];
  await Promise.all(jobs);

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
    const f=path.join(out,n+'.png'),d=fs.existsSync(f)?await differs(fs.readFileSync(f),img):100;
    if(outArg||d>0.1){fs.writeFileSync(f,img);changed++;}
    console.log(`${d>0.1?'new ':'same'} ${n} (${d.toFixed(2)}% different)`);}
  await br.close();
  console.log(`${Object.keys(taken).length} pictures taken, ${changed} replaced${failed.length?`, ${failed.length} failed: ${failed.join(', ')}`:''}`);
  if(!Object.keys(taken).length)process.exit(1);
})().catch(e=>{console.error(e);process.exit(1);});
