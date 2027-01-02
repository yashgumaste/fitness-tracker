// Nightly smoke test: opens the built app (www/) in a phone-sized headless Chrome with sample data,
// goes through every page and every "log" panel, and fails if anything throws or goes missing.
// The AI is faked, so no API key or credits are used.
//   node tests/smoke.cjs            (CI)
//   PW_PATH=/path/to/playwright CHROME=/path/to/chrome node tests/smoke.cjs   (local)
const path=require('path'),fs=require('fs');
const {chromium}=require(process.env.PW_PATH||'playwright');
const shots=path.join(__dirname,'..','test-results');fs.mkdirSync(shots,{recursive:true});

(async()=>{
  const b=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
  const ctx=await b.newContext({viewport:{width:393,height:860},deviceScaleFactor:1,timezoneId:'Asia/Kolkata',isMobile:true,hasTouch:true});
  const p=await ctx.newPage();
  const errors=[],steps=[];
  p.on('pageerror',e=>errors.push('page error: '+e.message));
  p.on('console',m=>{if(m.type()==='error'&&!/favicon|ERR_FILE_NOT_FOUND/.test(m.text()))errors.push('console: '+m.text());});
  // What's new pictures come from GitHub; serve a blank image so the test never depends on the network
  const blank=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64');
  await p.route(/tile\.openstreetmap\.org/,r=>r.fulfill({status:200,contentType:'image/png',body:blank}));
  await p.route(/raw\.githubusercontent\.com/,r=>r.fulfill({status:200,contentType:'image/png',body:blank}));
  await p.clock.setFixedTime(new Date('2026-11-09T20:30:00+05:30'));
  await p.addInitScript(()=>{
    const at=(d,h)=>new Date(`${d}T${h}:00+05:30`).toISOString();
    const it=(n,c,pr,cb,f)=>[{name:n,calories:c,protein:pr,carbs:cb,fat:f}];
    const diet=[];let id=1;
    for(let i=6;i>=0;i--){const d=new Date('2026-11-09T12:00:00+05:30');d.setDate(d.getDate()-i);const k=d.toLocaleDateString('en-CA');
      diet.push({id:id++,food:'Poha with peanuts',mealType:'Breakfast',timestamp:at(k,'09:10'),emoji:'🍲',items:it('poha',380,8,60,12)});
      diet.push({id:id++,food:'2 chapati, dal, matki usal',mealType:'Lunch',timestamp:at(k,'13:40'),emoji:'🍛',items:it('lunch',620,26,80,18)});}
    localStorage.setItem('lm-diet-v1',JSON.stringify(diet));
    const walks={};for(let i=0;i<7;i++){const d=new Date('2026-11-09T12:00:00+05:30');d.setDate(d.getDate()-i);const k=d.toLocaleDateString('en-CA');
      walks[k]={morning:{from:'06:15',to:'06:45',steps:'3400',km:'2.1'},dayTotal:'9000'};}
    localStorage.setItem('lm-walk-v1',JSON.stringify(walks));
    // phone steps in 10-minute slices for "today": a brisk morning walk, everyday steps, an evening stroll
    const b=Array(144).fill(0);for(let i=48;i<126;i++)b[i]=(i*37)%9===0?160:40;
    [[37,700],[38,1120],[39,1100],[40,980],[41,500]].forEach(([i,v])=>b[i]=v);
    [[110,520],[111,640],[112,600]].forEach(([i,v])=>b[i]=v);
    localStorage.setItem('lm-steps-v1',JSON.stringify({'2026-11-09':{b,at:Date.now()}}));
    localStorage.setItem('lm-weight-v1',JSON.stringify({'2026-11-06':79.1,'2026-11-09':78.8}));
    localStorage.setItem('kv:anthropic_key','sk-ant-test');
    window.__lmNoCheer=true;   // the step-goal trophy would cover the page; its own step turns it on
    window.__lmNetStub=true;   // online, without a real look at the internet (one step turns it off)
    // fake AI: answers in Claude's or Gemini's format depending on where the app sends it
    let gem=false,appA=null;
    const reply=t=>({ok:true,status:200,clone(){return this;},text:async()=>'',json:async()=>gem
      ?{candidates:[{content:{parts:[{text:t}]}}],usageMetadata:{promptTokenCount:100,candidatesTokenCount:50}}
      :{content:[{type:'text',text:t}],usage:{input_tokens:100,output_tokens:50},...(appA?{allowance:appA}:{})}});
    // the Google Play version's own AI: a stand-in for the AI server (App Check token and all)
    window.__lmAiServerStub={url:'https://ai.test/ai',token:async()=>'test-app-check-token'};
    const allow=n=>({plan:'early',used:n,limit:40,resetsAt:Date.now()+3*3600e3,...(window.__appPlan||{})});   // __appPlan: a Pro step's own plan
    window.__aiCalls=[];
    window.fetch=async(u,o)=>{
      while(window.__slowAI)await new Promise(r=>setTimeout(r,50));   // lets a test see the loading state
      if(/api\.github\.com/.test(String(u)))return{ok:true,status:200,json:async()=>({tag_name:'v99.1',html_url:'https://github.com/x/releases/v99.1',body:'**What\'s new**\n- Faster logging\n- Brighter charts',assets:[{name:'FitnessTracker-99.1.apk',browser_download_url:'https://github.com/x/FitnessTracker-99.1.apk'}]})};
      const body=o&&o.body?String(o.body):'';gem=/generativelanguage/.test(String(u));window.__aiCalls.push(String(u));(window.__aiBodies=window.__aiBodies||[]).push(body);
      appA=null;
      if(/ai\.test/.test(String(u))){(window.__appReqs=window.__appReqs||[]).push({h:o.headers,b:JSON.parse(body)});
        // codes and the free list (the Pro step): __appOp answers {status, body}
        if(/"op":"(claim|free)"/.test(body)){const a=window.__appOp(JSON.parse(body));return{ok:a.status===200,status:a.status,clone(){return this;},json:async()=>a.body,text:async()=>JSON.stringify(a.body)};}
        if(window.__appDown&&/"op":"status"/.test(body))throw new TypeError('Failed to fetch');
        if(/"op":"status"/.test(body))return{ok:true,status:200,clone(){return this;},text:async()=>'',json:async()=>({enabled:true,allowance:allow(window.__appUsed||0)})};
        if(window.__appLimit)return{ok:false,status:429,clone(){return this;},json:async()=>({}),
          text:async()=>JSON.stringify({type:'error',error:{type:'daily_limit',message:window.__appPlan?'Today’s 3 free meals are read.':'You’ve used today’s 40 AI requests. They come back at midnight.'},allowance:allow(window.__appPlan?3:40)})};
        window.__appUsed=(window.__appUsed||0)+1;appA=allow(window.__appUsed);}
      // Google's "high demand" answer, for one model
      // a model whose daily allowance is used up
      if(window.__usedUpModel&&String(u).includes('/models/'+window.__usedUpModel+':'))return{ok:false,status:429,
        text:async()=>JSON.stringify({error:{message:'You exceeded your current quota.'}}),json:async()=>({}),clone(){return this;}};
      if(window.__busyModel&&String(u).includes('/models/'+window.__busyModel+':'))return{ok:false,status:503,
        text:async()=>JSON.stringify({error:{message:'This model is currently experiencing high demand.'}}),json:async()=>({}),clone(){return this;}};
      if(/Check speech-to-text for a food diary/.test(body))return window.__fixDown?reply('not json'):reply(JSON.stringify({changes:/who's licence/.test(body.split('The phone wrote:')[1]||'')?[{heard:'who’s licence',meant:'2 slices'},{heard:'butter milk tea',meant:'x'}]:[]}));
      if(/Split each meal/.test(body))return reply('[]');
      if(/Which of these places in the app answer it/.test(body))return reply('{"ids":["backup"]}');
      if(/You log one coffee, tea/.test(body))return reply(JSON.stringify({drink:null,name:'Bulletproof coffee',icon:'☕',cups:1,size:'r',strength:'r',sweet:'none',tsp:null,ml:250,mg:95,kcal:230,protein:1,carbs:1,fat:25}));
      if(/You log exercise for a fitness app/.test(body))return reply(JSON.stringify({activities:[
        {name:'Yoga',emoji:'🧘',kind:'time',minutes:null,effort:null,met:{easy:2.5,moderate:3,hard:4},ask:[{field:'minutes',question:'How long?',options:['15 min','30 min','45 min','1 hr']}]},
        {name:'Suryanamaskar',emoji:'🌞',kind:'count',count:12,countUnit:'rounds',minPerUnit:1,met:{easy:3.5,moderate:4.5,hard:6},ask:[]}]}));
      if(/Read this medical document/.test(body))return reply(JSON.stringify({kind:'prescription',doctor:'Dr. A. Sharma',date:'2026-11-28',conditions:['Type 2 diabetes','Hypertension'],condition_ids:['diabetes','bp'],
        medicines:[{name:'Metformin',dose:'500 mg',when:'after breakfast and dinner'}],tests:[],advice:{diet:'No sugar, less salt',exercise:'Walk 30 min daily'},foods_more:['salad before meals'],foods_avoid:['sugar','sweets'],fluid_limit_ml:null,summary:'For diabetes and BP.',unclear:null}));
      if(/Rest of today plan/.test(body)){window.__rodCalls=(window.__rodCalls||0)+1;if(window.__rodDown)return reply('not json');return reply(JSON.stringify({headline:'Protein-first dinner, light and early',
        meals:[{meal:'Dinner',by:'8:30 PM',eat:'2 chapati, 1 katori dal, 1 katori paneer bhurji, salad',kcal:620,protein:34},{meal:'Snack',by:'6:00 PM',eat:'1 katori paneer bhurji with 1 chapati',kcal:250,protein:16}],tip:'Have a glass of buttermilk if hungry later'}));}
      if(/reviewing one whole day/.test(body))return reply(JSON.stringify({rating:'✅ Solid',summary:'A steady day.',food_insight:'Protein was low at lunch.',walk_insight:null,workout_insight:null,body_insight:'Slept well.',top_win:'Good sleep.',focus_next:'Add dal at dinner.',recovery_tip:'Drink water early.',tomorrow:{Breakfast:'Protein first: 2 boiled eggs with 1 chapati.',Lunch:window.__lunchTip||null,Snack:null,Dinner:'Dinner by 8 PM, half the rice.',walk_morning:'Aim for 11:30 min/km at 105 steps a minute.',walk_second:'A 20-minute brisk walk after tea.',keep:[{at:'Lunch',text:'Yesterday’s dal-and-sabji lunch was spot on. Same again?'}],water:'500 ml before 10 AM this time.',move:'Yesterday’s walk was great. Stand up and keep it rolling.'}}));
      // the free AI sometimes answers in words: first reply prose, the retry wraps JSON in a sentence
      if(/You log how a person feels/.test(body))return window.__feelDown?reply('not json'):reply(JSON.stringify({feelings:[
        {id:null,label:'Stiff shoulder',group:'body',icon:'🧍',level:null,since:'morning',note:null,words:'stiff shoulder since morning'},
        {id:'headache',level:'mild',since:null,words:'a mild headache'},
        {id:null,label:'Anxious',group:'mind',icon:'😕',level:'mild',since:null,note:'about work',words:'a bit anxious about work'}]}));
      if(/cabbage rice/.test(body)){window.__jsonMode=/responseMimeType|nutrition data API/.test(body);
        return reply(/not valid JSON/.test(body)?'Sure! {"emoji":"🍚","items":[{"name":"cabbage rice","calories":420,"protein":9,"carbs":70,"fat":11}]} Hope that helps.':'Cabbage is on the list, so the gas risk is high.');}
      if(/JSON/.test(body))return reply(JSON.stringify({emoji:'🥚',items:[{name:'boiled egg',calories:140,protein:12,carbs:1,fat:10}]}));
      return reply('**Coach** looks good.');};
  });
  await p.goto('file://'+path.join(__dirname,'..','www','index.html'));
  await p.waitForTimeout(1500);
  // the Google Play build (STORE=play): its own AI instead of Gemini, and Pro (free during early access)
  const PLAY=await p.evaluate(()=>window.LMNative.store==='play');

  const W=ms=>p.waitForTimeout(ms||300);
  // emoji show without their colour marker (U+FE0F) on screen, so compare without it
  const has=t=>p.evaluate(t=>document.body.innerText.toLowerCase().includes(t.replace(/\uFE0F/g,'').toLowerCase()),t);
  const click=async(sel,txt)=>{const ok=await p.evaluate(([s,t])=>{t=t.replace(/\uFE0F/g,'');const e=[...document.querySelectorAll(s)].find(e=>e.textContent.includes(t));if(e){e.click();return true;}return false;},[sel,txt]);
    if(!ok)throw new Error(`could not find "${txt}" (${sel})`);await W();};
  const tab=async i=>{await p.evaluate(i=>document.querySelectorAll('.dock-tab')[i].click(),i);await W(400);};
  const close=async()=>{await p.evaluate(()=>document.querySelector('.x-sheet [aria-label=Close]')?.click());await W();};
  const step=async(name,fn)=>{try{await close();await fn();steps.push('✓ '+name);}catch(e){steps.push('✗ '+name+' — '+e.message);await p.screenshot({path:path.join(shots,name.replace(/\W+/g,'_')+'.png')}).catch(()=>{});}};
  const expect=async t=>{if(!(await has(t)))throw new Error(`"${t}" not on screen`);};

  await step('First-time setup',async()=>{
    await expect('Hey there');await click('.x-btn','Let’s go');
    await p.fill('input[aria-label="Your name"]','Tester');await click('.x-card','A woman');
    // age is typed (no "—" with + starting at 30)
    await p.fill('input[aria-label="Your age in years"]','34');await click('.x-btn','Next');
    // feet and inches stay as typed (4 ft used to turn into 3 ft 11 in)
    await expect('Height and weight');await click('.x-seg button','ft');await p.fill('input[aria-label=Feet]','4');await p.fill('input[aria-label=Inches]','11');
    const fi=await p.evaluate(()=>[...document.querySelectorAll('[data-setup-ftin] input')].map(i=>i.value).join(' '));if(fi!=='4 11')throw new Error('feet and inches changed while typing: '+fi);
    await click('.x-seg button','cm');await p.fill('input[aria-label="Height in cm"]','165');await p.fill('input[aria-label="Weight in kg"]','62');await click('.x-btn','Next');
    await click('.x-card','Lose fat');await click('.x-btn','Next');
    // when the day starts: meals and reminders follow it
    // (6:30 picked, then 7 AM: the tests that follow are timed for a 7 AM day)
    await expect('When does your day start?');await click('[data-setup-day] .x-chip','6:30 AM');await W(200);
    if(!(await p.evaluate(()=>[...document.querySelectorAll('[data-setup-day] .x-chip.on')].map(e=>e.textContent).join()==='6:30 AM')))throw new Error('6:30 AM should be picked');
    await click('[data-setup-day] .x-chip','7 AM');await W(200);await click('.x-btn','Next');
    // health conditions: the GitHub version only (the Play version has no medical features)
    if(!(await p.evaluate(()=>window.LMNative.store==='play'))){await expect('Any health conditions?');await click('.x-btn','Next');}
    else if(await has('Any health conditions?'))throw new Error('the Play version should not ask about health conditions');
    if(await has('Hook up your phone'))await click('.x-btn','Next');
    // no AI key, body fat or targets pages in the setup any more
    for(const t of ['Pick your AI','Body fat (optional)','Your daily targets'])if(await has(t))throw new Error('setup still shows '+t);
    await expect('all set, Tester');await expect('kcal');
    await click('.x-btn','Show me around');await W(500);await expect('your day at a glance');
    for(let i=0;i<6;i++){await click('.tour .x-btn','Next');}
    await expect('make it yours');await click('.tour .x-btn','Let’s go');await W(500);
    if(await p.$('.tour'))throw new Error('the tour should close');
    await expect('Tester');await W(1200);
    const g=await p.evaluate(()=>JSON.parse(localStorage.getItem('lm-prefs-v1')||'{}').goals||{});if(!(g.calMin>0&&g.protein>0))throw new Error('targets were not worked out from the answers');
    const pr=await p.evaluate(()=>JSON.parse(localStorage.getItem('lm-prefs-v1')||'{}'));
    if(pr.dayStart!=='07:00')throw new Error('the day start from the setup was not saved: '+pr.dayStart);
    if(pr.cloth&&pr.cloth.on)throw new Error('the scrolling effect should be off');});
  await step('Day start: shows in Settings → Reminders; meals go by the clock, not by it',async()=>{
    // meals by the clock, whenever the day started: 10:00 and 10:45 breakfast, 1 AM a snack, 8 PM dinner
    const r=await p.evaluate(()=>[mealByClock(600),mealByClock(645),mealByClock(60),mealByClock(20*60)]);
    if(r.join()!=='Breakfast,Breakfast,Snack,Dinner')throw new Error('meals by the clock: '+r);
    // last week's wake-up counts only as a habit: a 4 AM race Sunday isn't every Sunday
    const hw=await p.evaluate(()=>{const L=(w,b='22:30')=>({bed:b,wake:w});const D='2026-12-13';
      return [habitWake(D,{'2026-12-06':L('04:00','21:00')},390),             // one-off, usual 6:30: no
              habitWake(D,{'2026-12-06':L('04:00','21:00'),'2026-11-29':L('04:20','21:00')},390),   // two Sundays: a habit
              habitWake(D,{'2026-12-06':L('07:00')},390),                    // near the usual: yes
              habitWake(D,{'2026-12-06':L('04:00','21:00')},null),           // no usual yet: yes
              habitWake(D,{},390)];});
    if(hw.join()!==',240,420,240,')throw new Error('wake habits: '+hw.join());
    await tab(4);await click('.x-item','Reminders');await W(400);await expect('Your day starts around');
    await p.click('[aria-label="Back to settings"]');await W(300);await tab(0);});
  await step('App size: Auto fits the phone, a picked size changes the page width, Auto again',async()=>{
    // Auto: a phone laid out ~505 wide (Display size: small) is shown as ~412 wide, a ~320 one as 360 (at least 85%); a normal one isn't changed; tablets aren't
    const r=await p.evaluate(()=>[__lmUi.scaleFor('auto',505).toFixed(2),__lmUi.scaleFor('auto',360),__lmUi.scaleFor('auto',300).toFixed(2),__lmUi.scaleFor('auto',320).toFixed(2),__lmUi.scaleFor('auto',800),__lmUi.scaleFor(1.2,360)]);
    if(r.join()!=='1.23,1,0.85,0.89,1,1.2')throw new Error('auto sizes: '+r);
    const vw=()=>p.evaluate(()=>document.documentElement.clientWidth);const w0=await vw();
    await tab(4);await click('.x-item','Look & feel');await W(400);await expect('App size');await expect('Auto: 100%');
    await click('[data-ui-size] .x-chip','120%');await W(600);
    if(Math.abs(await vw()-w0/1.2)>2)throw new Error('120% should lay the page out '+Math.round(w0/1.2)+' wide, not '+(await vw()));
    if(await p.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+1))throw new Error('the page spills sideways at 120%');
    await click('[data-ui-size] .x-chip','Auto');await W(600);
    if(await vw()!==w0)throw new Error('Auto should go back to the phone’s own width');
    await p.click('[aria-label="Back to settings"]');await W(300);await tab(0);});
  await step('Home loads',async()=>{await expect('Fuel');await expect('Timeline');});
  await step('Food today',async()=>{await tab(1);await expect('Breakfast');await expect('Water');});
  await step('Floors: tapped in, a ring on Home, in calories burned; the report for the doctor',async()=>{
    await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();
    await click('.x-sheet .x-card','Floors');await expect('A floor is one flight of stairs');
    for(let i=0;i<6;i++)await p.click('[data-floor-more]');await click('[data-sheet-save]','Save');await W(500);
    const t=await p.$eval('[data-floors-card]',e=>e.innerText);if(!/7\s*of 10/.test(t)||!/Logged by you/.test(t)||!/kcal/.test(t))throw new Error('floors card: '+t);
    // a tap on Home adds to it; taps within 5 minutes join into one entry
    await p.click('[data-floor-add="1"]');await W(300);await p.click('[data-floor-add="3"]');await W(300);
    const t1=await p.$eval('[data-floors-card]',e=>e.innerText);if(!/11\s*of 10/.test(t1)||!/Logged by you/.test(t1))throw new Error('+1 and +3 on top of 7 should be 11, in one entry: '+t1);
    await p.click('[data-floors-open]');await W(300);await p.click('[data-floor-row="0"]');await W(200);
    for(let i=0;i<4;i++)await p.click('[data-floor-less]');await click('[data-sheet-save]','Save');await W(400);
    // a second climb, at another time: its own entry, listed with the total, like naps
    await p.evaluate(()=>{window.__now0=Date.now;const n=Date.now.bind(Date);Date.now=()=>n()+10*60000;});
    await p.click('[data-floors-open]');await W(300);
    if(await p.$$eval('[data-floor-row]',r=>r.length)!==1)throw new Error('the first entry should be listed');
    for(let i=0;i<2;i++)await p.click('[data-floor-more]');await click('[data-sheet-save]','Save');await W(400);await p.evaluate(()=>{Date.now=window.__now0;});
    const t2=await p.$eval('[data-floors-card]',e=>e.innerText);if(!/10\s*of 10/.test(t2)||!/Logged 2 times/.test(t2))throw new Error('two entries should add up to 10: '+t2);
    await p.click('[data-floors-open]');await W(300);
    if(await p.$eval('[data-floor-total]',e=>e.textContent)!=='10')throw new Error('the sheet should show 10 floors logged');
    await p.click('[data-floor-row="1"]');await W(200);await click('.x-sheet-foot .x-btn','Hold to delete');await W(200);await click('.x-sheet-foot .x-btn','Confirm delete');await W(400);
    const bu=await p.evaluate(()=>[...document.querySelectorAll('button')].find(b=>/kcal so far today/.test(b.textContent))?.innerText||'');
    if(!/Floors/.test(bu))throw new Error('floors should count in calories burned: '+bu);
    // the report: every day's food, energy, steps and floors, sleep and feelings; printed (here: caught).
    // In Health & doctor on GitHub; in Data & backup on Google Play, which has no Health & doctor page
    {
    await tab(4);await click('.x-item',PLAY?'Data & backup':'Health & doctor');await click('[data-report-open]','Report for your doctor');await expect('Which days');
    await p.evaluate(()=>{window.__rep=null;window.LMNative.printer.print=async h=>{window.__rep=h;};});
    await click('.x-sheet .x-chip','Last 7 days');await click('[data-sheet-save]','Print / PDF');await W(300);
    const rep=await p.evaluate(()=>window.__rep||'');
    for(const x of ['Daily health log','Food and energy, each day','Activity, sleep and how they felt','<th>Floors</th>','Tester'])if(!rep.includes(x))throw new Error('report is missing '+x);
    if(!/<td>7<\/td>/.test(rep))throw new Error('the report should show the 7 floors');
    if(PLAY&&/Feverish|Cough|Sore throat|Vomiting|BP|[Ss]ugar|[Pp]rescription/.test(rep))throw new Error('the Play report should have nothing medical');
    await p.evaluate(()=>document.querySelector('.x-sheet [aria-label=Close]')?.click());await W(300);await p.click('[aria-label="Back to settings"]');await W(300);}
    // back to the counted floors
    await tab(0);await p.click('[data-floors-open]');await W(300);await p.click('[data-floor-row="0"]');await W(200);await click('.x-sheet-foot .x-btn','Hold to delete');await W(200);await click('.x-sheet-foot .x-btn','Confirm delete');await W(400);
    if(!/0\s*of 10/.test(await p.$eval('[data-floors-card]',e=>e.innerText)))throw new Error('floors should go back to the counted ones');
    await tab(1);await W(300);});
  await step('Food history',async()=>{await click('.x-seg button','History');
    // opens on the week (like Steps), with Month and the full list
    if(!(await p.$('[data-food-period=week]')))throw new Error('food history should open on the week');await expect('Calories a day');await expect('Protein a day');
    await click('.x-seg button','Month');if(!(await p.$('[data-food-period=month]')))throw new Error('Month view missing');await expect('November 2026');
    await click('.x-seg button','Every day');await expect('kcal');
    const meals=await p.evaluate(()=>[...document.querySelectorAll('section[aria-label]')].map(x=>x.getAttribute('aria-label')));
    if(!meals.some(m=>['Breakfast','Lunch','Snack','Dinner'].includes(m)))throw new Error('history days should be split by meal; got '+meals.join(', '));
    // log for a past day: the app's own date picker, not the browser's
    await click('.x-btn','Log food for a past day');await expect('8 Nov');
    if(await p.$('.x-sheet input[type=date]'))throw new Error('the browser date field is back');
    await click('.x-sheet button','Change');await expect('November 2026');
    await click('.x-sheet button','2 days ago');await expect('7 Nov');await close();
    await click('.x-seg button','Today');});
  await step('Fitness day',async()=>{await tab(2);await expect('Walks');await expect('Session notes');});
  for(const v of ['Day','Week','Month','Year'])
    await step('Fitness history '+v,async()=>{await click('.x-seg button','History');await click('.x-seg button',v);await expect('Workouts');});
  await step('Progress',async()=>{await tab(3);await expect('Trends');await expect('Body');});
  await step('Settings',async()=>{await tab(4);for(const t of ['Profile','Body','Goals','AI','Reminders','Health Connect','Look & feel','Data & backup','About & updates']){
      await click('.x-item',t);await W();if(!(await p.$('[aria-label="Back to settings"]')))throw new Error(t+' page did not open');
      await p.click('[aria-label="Back to settings"]');await W();}
    await click('.x-item','Goals');await expect('Daily goals');await expect('Goal weight');
    if(await p.$('#g-calMin'))throw new Error('Goals should show values, not fields, until Edit');
    await click('.x-btn','Edit goals');await expect('Editing goals');
    // each goal is a ruler: an arrow key is one step, a drag from the pill moves it, a tap beside it does nothing, and a tap on the pill (or the name) types it
    const at=k=>p.evaluate(k=>{const z=document.querySelector(`[data-goal="${k}"] .zs`);return z?+z.getAttribute('aria-valuenow'):null;},k);
    const w0=await at('water');await p.focus('[data-goal="water"] .zs');await p.keyboard.press('ArrowRight');await W(200);if(!(await at('water')>w0&&await at('water')<=w0+100))throw new Error('an arrow key should be one step: '+w0+' → '+await at('water'));
    await p.keyboard.press('ArrowLeft');await W(500);
    const zb=await (await p.$('[data-goal="water"] .zs')).boundingBox(),zx=zb.x+1+(await at('water')-1000)/4000*(zb.width-2),zy=zb.y+48;
    await p.mouse.move(zx,zy);await p.mouse.down();await p.mouse.move(zx+60,zy,{steps:6});await p.mouse.up();await W(500);const w1=await at('water');if(!(w1>w0+300))throw new Error('dragging the pill should change the goal: '+w0+' → '+w1);
    await p.mouse.click(zb.x+8,zy);await W(300);if(await at('water')!==w1)throw new Error('a tap beside the pill changed the goal');
    await p.mouse.click(zx+60,zy);await W(200);await p.fill('#g-water',String(w0));await p.press('#g-water','Enter');await W(200);if(await at('water')!==w0)throw new Error('a typed goal should show on its ruler');
    await p.click('[data-goal-type="calMin"]');await p.fill('#g-calMin','1234');await p.fill('#g-target','72');
    await click('.x-btn','Save');await W(400);await expect('1,234');if(await p.$('#g-calMin'))throw new Error('Still editing after Save');
    await p.click('[aria-label="Back to settings"]');});
  await step('Steps page',async()=>{await tab(0);await p.click('[aria-label="Steps and walks"]');await W(500);
    await expect('By the hour');await expect('Fast morning walk');await expect('Slow evening walk');await expect('Everyday movement');await expect('kcal burned by moving');
    for(const v of ['Week','Month','Year']){await click('.x-seg button',v);await expect('Average a day');}
    // every bar carries its count; tapping a month in Year opens that month, a day in Month opens that day
    await click('.x-seg button','Year');await W(400);const nums=await p.$$eval('[data-scrollbars] [data-k] span span',t=>t.map(x=>x.textContent).filter(x=>/^\d+(\.\d)?k?$/.test(x)).length);
    if(nums<1)throw new Error('no counts on the year bars');
    await p.click('[data-k="2026-11-01"]');await W(500);
    if(!(await has('November 2026')))throw new Error('tapping a month did not open it');
    await p.click('[data-k="2026-11-09"]');await W(500);
    await expect('By the hour');
    // slide the days: the title follows what's on screen
    await click('.x-seg button','Week');await W(500);const t0=await p.evaluate(()=>document.querySelector('.x-wrap').innerText);
    await p.evaluate(()=>{const e=document.querySelector('[data-scrollbars]');e.scrollLeft-=e.clientWidth/7*3;});await W(900);
    if(!(await has('6 Nov – 12 Nov')))throw new Error('sliding the week did not move it: '+t0.slice(0,80));
    // minute by minute: yesterday had a dash for the bus at 6:02 PM
    await p.evaluate(()=>window.__lmTest.minutes({date:'2026-11-08',m:[[1078,40],[1079,70],[1080,96],[1081,104],[1082,158],[1083,149],[1084,92],[1085,60],[1086,12],[1100,30]]}));await W(300);
    await click('.x-seg button','Day');await p.click('[aria-label="Earlier"]');await W();await expect('Back to today');
    await expect('Ran 2 min at 6:02 PM');
    await p.click('[data-k="2026-11-08|18"]');await W(600);
    if(await p.$eval('[data-window]',e=>e.innerText)!=='6:00 PM – 7:00 PM')throw new Error('tapping 6 PM did not open its minutes');
    await expect('Ran at 6:02 PM');await p.click('[data-k="1082"]');await W(300);await expect('6:02 PM – 6:03 PM · 158 steps');
    await p.evaluate(()=>{const e=document.querySelector('[data-scrollbars]');e.scrollLeft+=e.clientWidth/60*20;});await W(900);
    if(await p.$eval('[data-window]',e=>e.innerText)!=='6:20 PM – 7:20 PM')throw new Error('sliding the minutes did not move the hour: '+await p.$eval('[data-window]',e=>e.innerText));
    await click('.x-seg button','Day');await W(300);await click('.x-btn','Back to today');await W(300);
    await click('.x-seg button','Hour');await W(400);
    if(await p.$eval('[data-window]',e=>e.innerText)!=='8:00 PM – 9:00 PM')throw new Error('the Hour tab should open on this hour');
    await click('.x-seg button','Day');await p.click('[aria-label="Earlier"]');await W();await expect('Back to today');
    await p.click('[aria-label="Back"]');await W();await expect('Timeline');});
  await step('Walk found from steps opens its page',async()=>{await tab(0);await p.click('[aria-label="Steps and walks"]');await W(400);
    await click('.x-card','Fast morning walk');await W(400);await expect('estimated from your steps');await expect('Steps a minute');
    await p.click('[aria-label="Back"]');await W();await p.click('[aria-label="Back"]');await W();});
  await step('Record a walk (start, pause, finish)',async()=>{
    // a pretend GPS recorder: 25 minutes around a park
    await p.evaluate(()=>{window.LMNative.walk={available:()=>true,_st:'idle',_t0:0,_pts:[],
      async start(){this._st='recording';this._t0=Date.now()-25*60000;const c=[18.5204,73.8567];
        this._pts=Array.from({length:120},(_,i)=>{const a=i/120*2*Math.PI;return[this._t0+i*12500,c[0]+0.004*Math.sin(a),c[1]+0.006*Math.cos(a)+i*0.00003,560+10*Math.sin(a*2),5,null,i*27];});return this.status(0);},
      async status(from){if(this._noGps)return{state:this._st,start:this._t0,movingMs:5*60000,distanceM:0,steps:600,spm:120,gps:'searching',accuracy:0,count:0,sats:[3,11],from:from||0,points:[]};
        return{state:this._st,start:this._t0,movingMs:25*60000,distanceM:2600,steps:3300,spm:this._spm,stepSrc:this._src||'counter',stepIssue:this._issue||null,train:this._train||null,gps:'ok',accuracy:5,count:this._pts.length,from:from||0,points:this._pts.slice(from||0)};},
        allowSteps:async function(){this._issue=null;window.__allowSteps=true;return{granted:true};},
        train:async function(pl){this._train=pl;window.__trainPlan=pl;},buzz:async function(k){(window.__buzz=window.__buzz||[]).push(k);},
      async pause(){this._st='paused';return this.status(1e9);},async resume(){this._st='recording';return this.status(1e9);},
      async stop(){const s=await this.status(0);s.end=this._t0+26*60000;this._st='idle';return s;},async discard(){this._st='idle';}};});
    await tab(0);await p.click('[aria-label="Steps and walks"]');await W(400);
    // 3 · 2 · 1 · Go first, with Cancel for a mis-tap
    await click('.x-btn','Start a walk');await W(500);await expect('Walk starts in');await click('button','Cancel');await W(400);
    if(await has('Started'))throw new Error('Cancel should stop the recording from starting');await W(3500);if(await has('Started'))throw new Error('started after Cancel');
    await p.evaluate(()=>{window.LMNative.walk._noGps=true;});
    await click('.x-btn','Start a walk');await W(1200);if(await has('Started'))throw new Error('recording started before the countdown ended');await W(3800);
    await expect('Started');
    // no GPS yet (indoors): distance, speed, pace and stride from steps, marked ≈, and the satellites it can see
    await expect('3/11 satellites');await expect('from steps');
    if(!(await p.evaluate(()=>/≈\s*0\.\d\d/.test(document.body.innerText))))throw new Error('distance from steps should show as ≈0.xx km');
    await p.evaluate(()=>{window.LMNative.walk._noGps=false;});await W(2500);await expect('Now ');await expect('steps/min');
    if(await p.$('nav.dock-pill'))throw new Error('the floating island should be hidden while recording');
    await click('.x-btn','Layout');await expect('Numbers on this screen');
    // more than 2 big numbers: Pace, Cadence and Calories join Time and Steps up top
    for(const n of ['Pace','Steps a minute','Calories'])await p.evaluate(n=>{const row=[...document.querySelectorAll('div')].find(d=>d.children.length===4&&d.firstElementChild.textContent.endsWith(n));row.querySelector('button').click();},n);
    await W(300);
    const bigs=await p.evaluate(()=>[...document.querySelectorAll('[data-rec-big]')].map(e=>e.dataset.recBig));
    for(const n of ['Time','Steps','Pace','Cadence','Calories'])if(!bigs.some(t=>t.toLowerCase()===n.toLowerCase()))throw new Error(n+' is not big: '+bigs.join(', '));
    await click('.x-btn','Done');
    // jogging: a big amber pill with how long and how far; cadence well above average turns amber after 2 s
    await p.evaluate(()=>{window.LMNative.walk._spm=150;});await W(1500);await expect('Jogged');
    const amber=await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--amber').trim());
    const cadCol=()=>p.evaluate(()=>getComputedStyle(document.querySelector('[data-rec-big=cadence] .x-num')).color);
    const toRgb=await p.evaluate(c=>{const d=document.createElement('i');d.style.color=c;document.body.appendChild(d);const r=getComputedStyle(d).color;d.remove();return r;},amber);
    const t0=await p.evaluate(()=>Date.now());await p.clock.setFixedTime(t0+4000);   // the test clock stands still: move it on 4 s
    await W(1500);if(await cadCol()!==toRgb)throw new Error('cadence should turn amber after 3 s above average: '+await cadCol()+' vs '+toRgb);
    await p.evaluate(()=>{window.LMNative.walk._spm=100;});await W(1500);
    if(await has('Jogged'))throw new Error('jog pill should go when you slow down');if(await cadCol()===toRgb)throw new Error('cadence should go back to normal');
    // the step sensor goes quiet (0) while GPS still has you walking: cadence comes from the step count, not 0
    await p.evaluate(()=>{const w=window.LMNative.walk,L=w._pts[w._pts.length-1],now=Date.now();w._spm=0;   // fresh fixes: walking ~4.7 km/h, 110 steps a minute
      for(let k=15;k>=0;k--)w._pts.push([now-k*2000,L[1]+(15-k+1)*0.0000235,L[2],L[3],5,null,L[6]+Math.round((15-k+1)*3.67)]);});await W(1500);
    {const c=await p.evaluate(()=>document.querySelector('[data-rec-big=cadence] .x-num').textContent.trim());if(c==='0')throw new Error('cadence stuck at 0 while walking');}
    await p.evaluate(()=>{window.LMNative.walk._spm=100;});await W(500);
    // step sensors quiet or not allowed: steps from motion, marked ≈, and a button to allow the step sensor
    await p.evaluate(()=>{const w=window.LMNative.walk;w._src='motion';w._issue='permission';});await W(1500);
    await click('button','Allow step counting');await W(400);if(!(await p.evaluate(()=>window.__allowSteps)))throw new Error('Allow step counting did not ask');
    await p.evaluate(()=>{window.LMNative.walk._issue=null;});await W(1500);await expect('Steps from motion');await expect('counted from motion');
    await p.evaluate(()=>{window.LMNative.walk._src='counter';});await W(1200);
    // leave the recording screen: a pinned pill at the top shows it's still going, and opens it again
    await p.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(b=>/^Back/.test(b.getAttribute('aria-label')||''));b&&b.click();});await W(1200);
    const pill=await p.$('[aria-label="Open the recording"]');if(!pill)throw new Error('no recording pill after leaving the recording screen');
    if(!/Walk/.test(await pill.innerText())||!/km/.test(await pill.innerText()))throw new Error('recording pill text: '+await pill.innerText());
    await pill.click();await W(600);if(await p.$('[aria-label="Open the recording"]'))throw new Error('pill should hide on the recording screen');await expect('Started');
    await click('button','Pause');await expect('Resume');await click('button','Resume');
    await click('button','Finish');await expect('Finish this walk');await click('.x-btn','Save walk');await W(1000);
    // a banner says it's saved, the page moves down for it, and its button opens the walk
    const ban=await p.$('[data-drop]');if(!ban||!/Walk saved[\s\S]*km in 25 mins/.test(await ban.innerText()))throw new Error('no "Walk saved" banner: '+(ban&&await ban.innerText()));
    const gap=await p.evaluate(()=>document.querySelector('.x-head h1').getBoundingClientRect().top-document.querySelector('[data-drop]').getBoundingClientRect().bottom);if(gap<0)throw new Error('the banner covers the title');
    await click('[data-drop] button','See route');await W(900);if(await p.$('[data-drop]'))throw new Error('the banner should go when its button is tapped');
    await expect('Pace for each km');await expect('Moving time');
    if(!(await p.evaluate(()=>/25\s*mins\s*0\s*secs/.test(document.body.innerText))))throw new Error('moving time should read 25 mins 0 secs');
    // the map moves with a finger and glides back 2 s later
    const tile0=await p.evaluate(()=>{const i=document.querySelector('[aria-label="Route map"]').parentElement.querySelector('img');return i?i.style.left:null;});
    const box=await (await p.$('[aria-label="Route map"]')).boundingBox();
    await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();await p.mouse.move(box.x+box.width/2+80,box.y+box.height/2+30,{steps:5});await p.mouse.up();await W(200);
    const tile1=await p.evaluate(()=>document.querySelector('[aria-label="Route map"]').parentElement.querySelector('img').style.left);
    if(tile1===tile0)throw new Error('map did not move when dragged');
    await W(2900);const tile2=await p.evaluate(()=>document.querySelector('[aria-label="Route map"]').parentElement.querySelector('img').style.left);
    if(tile2!==tile0)throw new Error('map should glide back after 2 s: '+tile0+' → '+tile2);
    // a point thrown across the road by a tall building is dropped (and so is the distance it added)
    const cl=await p.evaluate(()=>{const a=[];for(let i=0;i<20;i++)a.push([i*2,19.0645+i*0.00005,72.8655+i*0.00003]);
      a.splice(10,0,[19,19.0630,72.8670]);const r=window.__lmCleanTrack(a);return{n:r.pts.length,cut:Math.round(r.cut)};});
    if(cl.n!==20||cl.cut<200)throw new Error('spike not removed: '+JSON.stringify(cl));
    // GPS that barely moved while the steps show real walking (indoors): the distance comes from the steps instead
    const wk=await p.evaluate(()=>{const s=new Date('2026-11-09T14:00:00+05:30').getTime(),pts=[];for(let i=0;i<40;i++)pts.push([i*30,19.0645+i*0.000002,72.8655]);
      window.__lmTest.addTrack({id:'weak1',start:s,end:s+40*60000,kind:'walk',movingMs:40*60000,steps:4125,distGps:370,pts});return true;});
    await W(300);
    const w=await p.evaluate(()=>{const mv=window.__lmTest.moveDay('2026-11-09'),x=mv.walks.find(w=>w.trackId==='weak1');window.__lmTest.dropTrack('weak1');return x&&{km:x.km,weak:x.gpsWeak,h14:mv.hours&&mv.hours[14]};});
    if(!w||!w.weak||w.km<2.5)throw new Error('weak-GPS walk should use steps × step length: '+JSON.stringify(w));
    // and its steps show in the hour it ran, even if Health Connect hasn't got them yet
    if(!(w.h14>=4000))throw new Error('2–2:40 PM walk should put ~4,100 steps in the 2 PM bar: '+JSON.stringify(w));await expect('Climb');
    await expect('How it went over time');await expect('Steps a minute');await expect('Step length');await expect('higher = faster');
    if(!(await p.$('[aria-label="Route map"]')))throw new Error('no route map');
    await p.click('[aria-label="Back"]');await W();});
  await step('Record a hike',async()=>{
    await p.evaluate(()=>{const W=window.LMNative.walk;W.start=async function(kind){this._st='recording';this._kind=kind;this._t0=Date.now()-60*60000;const c=[18.366,73.747];
      this._pts=Array.from({length:300},(_,i)=>{const up=i<150?i:300-i;return[this._t0+i*12000,c[0]+i*0.00006,c[1]+0.0003*Math.sin(i/20),700+up*3+Math.random()*8,6,660+up*3];});return this.status(0);};
      const st=W.status;W.status=async function(from){const r=await st.call(this,from);r.kind=this._kind;r.gainM=120;r.alt=900;r.distanceM=4000;return r;};});
    await tab(0);await p.click('[aria-label="Steps and walks"]');await W(400);await click('[data-startbox] [role=tab]','Hike');await W(200);await click('.x-btn','Start a hike');await W(4800);
    await expect('Climb');await expect('m above sea');if(await p.$('nav.dock-pill'))throw new Error('island should be hidden');await click('button','Finish');await expect('Finish this hike');await click('.x-btn','Save hike');await W(1000);await expect('Hike saved');await click('[data-drop] button','See route');await W(900);
    await expect('Climbed');await expect('Highest point');await expect('Each km: pace and climb');await expect('Speed');
    await p.click('[aria-label="Back"]');await W();});
  await step('Burned counts steps',async()=>{await tab(2);if(!(await has('from steps'))&&!(await has('gym + steps')))throw new Error('Burned does not include steps');});
  await step('Water reminder tapped: pick an amount',async()=>{await tab(0);await p.evaluate(()=>window.__lmWaterPick());await W(700);
    await expect('How much did you drink');await p.click('[aria-label="500 ml"]');await W(3600);
    if(await has('How much did you drink'))throw new Error('picker did not close');});
  await step('Water logged from notification buttons',async()=>{
    await p.evaluate(()=>{window.LMNative.takeLoggedWater=async()=>{const r=window.__q||[];window.__q=[];return r;};window.__q=[{ts:Date.now()-60000,ml:250}];window.dispatchEvent(new Event('lm-resume'));});
    await W(900);await expect('logged from the reminder');});
  await step('Home: a one-time nudge to turn on Google Drive backup sets it up in one go',async()=>{
    await p.evaluate(()=>{const st={email:null,freq:'daily',wifiOnly:true,last:0,lastSize:0,error:null};window.__drive=[];
      window.LMNative.drive={available:()=>true,status:async()=>({...st}),
        signIn:async()=>{st.email='tester@gmail.com';return{...st};},signOut:async()=>{st.email=null;return{...st};},
        schedule:async(f,w)=>{st.freq=f;st.wifiOnly=w;window.__drive.push('schedule:'+f+':'+w);return{...st};},
        backupNow:async()=>{st.last=Date.now();st.lastSize=48000;window.__drive.push('backup');return{...st};},
        list:async()=>[],restore:async()=>({files:0})};});
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-item','Data & backup');await W(400);
    await p.click('[aria-label="Back to settings"]');await W(300);await tab(0);await W(500);
    if(!(await p.$('[data-backup-nudge]')))throw new Error('Home should offer to turn on backup');
    await p.click('[data-backup-on]');await W(400);if(!(await p.$('[data-perm-ask=drive]')))throw new Error('the what-to-tap page should come first');
    await click('.x-btn','OK, show me');await W(800);
    const log=await p.evaluate(()=>window.__drive.join(','));if(!/schedule:daily:true/.test(log)||!/backup/.test(log))throw new Error('drive calls: '+log);
    if(await p.$('[data-backup-nudge]'))throw new Error('the nudge should go once backup is on');});
  await step('Google Drive backup',async()=>{
    await p.evaluate(()=>{const st={email:null,freq:'daily',wifiOnly:true,last:0,lastSize:0,error:null};window.__drive=[];
      window.LMNative.drive={available:()=>true,status:async()=>({...st}),
        signIn:async()=>{st.email='tester@gmail.com';return{...st};},signOut:async()=>{st.email=null;return{...st};},
        schedule:async(f,w)=>{st.freq=f;st.wifiOnly=w;window.__drive.push('schedule:'+f+':'+w);return{...st};},
        backupNow:async()=>{st.last=Date.now();st.lastSize=48000;window.__drive.push('backup');return{...st};},
        list:async()=>[{id:'b1',name:'fitness-backup-1.json',size:'48000',createdTime:new Date().toISOString()}],
        restore:async id=>{window.__drive.push('restore:'+id);return{files:9};}};});
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-item','Data & backup');await W();
    // first, a page says what to tap on Google's sign-in screens
    await click('.x-btn','Sign in with Google');await W(400);if(!(await p.$('[data-perm-ask=drive]')))throw new Error('no what-to-tap page before Google sign-in');
    await expect('Pick your');await click('.x-btn','OK, show me');await W(600);await expect('tester@gmail.com');await expect('KB');
    await click('.x-seg button','Weekly');await click('.x-seg button','Wi-Fi or mobile data');
    await click('.x-btn','Restore from Drive');await W(300);await expect('latest');
    const log=await p.evaluate(()=>window.__drive.join(','));if(!/backup/.test(log)||!/schedule:weekly:false/.test(log))throw new Error('drive calls: '+log);
    await click('.x-btn','Close');await p.click('[aria-label="Back to settings"]');await W();});
  await step('Move reminders',async()=>{await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-item','Reminders');
    // the On/Off inside the Movement section of the one Reminders page
    const seg=lab=>p.evaluate(lab=>{const hd=[...document.querySelectorAll('h2')].find(e=>e.textContent==='Movement');
      const card=hd.closest('div').nextElementSibling;[...card.querySelectorAll('.x-seg button')].find(x=>x.textContent.trim()===lab).click();},lab);
    await seg('On');await W(300);await expect('Remind me after sitting for');await click('.x-chip','45 min');await seg('Off');await W(300);
    await p.click('[aria-label="Back to settings"]');await W();});
  await step('Water in sips, gulps & glasses',async()=>{await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-item','Reminders');
    await click('button','Sips, gulps & glasses');await expect('Your gulp is about');await p.click('[aria-label="Back to settings"]');await W();
    await tab(0);await expect('+1 glass');            // favourites: the sample history is all glassesconst before=await p.evaluate(()=>document.body.innerText.match(/([\d.]+)\s*(ml|L)\b/)?.[0]);
    await click('.x-btn','+1 glass');await W(600);
    await tab(4);await click('.x-item','Reminders');await click('button','ml');await p.click('[aria-label="Back to settings"]');await W();await tab(0);await expect('+250');});
  await step('Logging reminders',async()=>{await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-item','Reminders');
    for(const h of ['Logging','Coach','Movement','Water'])if(!(await p.$(`h2:text-is("${h}")`)))throw new Error('Reminders page should have a '+h+' section');await expect('Next ·');await click('.x-item','Snack');
    // each reminder has its own timing: move Dinner's to 1 h after, the coach's to 2 h before
    const dinnerAt=async()=>p.evaluate(()=>{const r=[...document.querySelectorAll('button.x-item')].find(e=>/\bDinner\b/.test(e.innerText)&&/Usually/.test(e.innerText));return r?r.innerText:'';});
    await p.click('[aria-label="Dinner: 1 h after your usual time"]');await W(300);
    const row=await dinnerAt();if(!/Reminder (today|tomorrow) 9:\d\d PM/.test(row))throw new Error('Dinner reminder should move to ~1 h after its usual time: '+row.replace(/\n/g,' '));
    await p.click('[aria-label="Coach’s plan: 2 h before each usual meal"]');await W(300);
    if(!await p.$('[aria-label="Coach’s plan: 2 h before each usual meal"].on'))throw new Error('coach timing chip did not stick');
    if(await p.$('[aria-label="Brisk walk: 2 h before your usual walk"]'))throw new Error('walk chips should be their own');
    await p.click('[aria-label="Back to settings"]');await W();});
  await step('Burned card and In & out page',async()=>{await tab(0);await expect('Burned');await expect('Resting');await expect('Digesting');
    // the Burned card opens In & out on that day
    await p.click('[aria-label^="Calories burned"]');await W(600);await expect('In & out');await expect('Mifflin');await expect('Rest of today');
    await click('.x-seg button','Week');await expect('Eating target');await click('.x-seg button','Day');await expect('Mifflin');await expect(' kg (');await expect('Most calories');await expect('Breakfast');await expect('From');
    for(const v of ['Month','Qtr','Year','Day','Week'])await click('.x-seg button',v);
    await expect('a day');await expect('Resting burn');await expect('healthy deficit');
    const pairs=await p.evaluate(()=>document.querySelectorAll('svg[aria-label="Calories eaten and burned"] g').length);if(pairs!==7)throw new Error('week should have 7 pairs, got '+pairs);
    await p.click('[aria-label="Back"]');await W();await expect('Fuel');});
  await step('Widget snapshot',async()=>{
    const s=await p.evaluate(()=>window.__lmWidgetSnap());
    if(!s||s.today.date!=='2026-11-09')throw new Error('snapshot is not for today: '+(s&&s.today&&s.today.date));
    if(Object.keys(s.days).length!==14)throw new Error('want 14 days, got '+Object.keys(s.days).length);
    if(s.today.meals.length!==4||s.today.meals[0][0]!=='Breakfast')throw new Error('meals: '+JSON.stringify(s.today.meals));
    if(!(s.today.eat>0)||!(s.today.steps>0)||!(s.restDay>1000)||s.today.hours.length!==24)throw new Error('numbers missing: '+JSON.stringify({eat:s.today.eat,steps:s.today.steps,rest:s.restDay}));
    const d=s.days['2026-11-08'];if(!(d.e>0&&d.o>d.r&&d.r>1000))throw new Error('past day incomplete: '+JSON.stringify(d));});
  await step('Dashboard widget: each part opens its page',async()=>{
    const go=k=>p.evaluate(k=>window.__lmLogOpen(k),k);
    // one after another, without going back: each replaces the page the last one opened
    await go('w-today');await W(600);await expect('Mifflin');
    await go('w-eat');await W(600);await expect('Rest of today');if(await has('Mifflin'))throw new Error('In & out should close when another part is tapped');
    await go('w-steps');await W(600);await p.waitForSelector('[aria-label="Back"]',{timeout:3000});
    await go('w-dash');await W(600);await expect('Fuel');if(await p.$('[aria-label="Back"]'))throw new Error('the Dashboard itself should open Home');});
  await step('Island changes with the screen',async()=>{
    const fab=()=>p.evaluate(()=>{const b=document.querySelector('.dock-add');return b?b.getAttribute('aria-label'):null;});
    await tab(0);if(await fab()!=='Log something')throw new Error('home + should open the Log menu, got '+await fab());
    await tab(1);if(await fab()!=='Log food')throw new Error('Food + should log food, got '+await fab());
    await p.evaluate(()=>document.querySelector('.dock-add').click());await W();await expect('Log food');if(!(await p.$('.x-sheet textarea')))throw new Error('+ on Food should open the food sheet');await close();
    await tab(3);if(await fab()!=='Log weight')throw new Error('Progress + should log weight, got '+await fab());
    await tab(4);if(await fab()!=='Search')throw new Error('Settings should have the round Search button, got '+await fab());
    await tab(0);await p.click('[aria-label^="Calories burned"]');await W(600);
    if(await p.$('nav.dock-pill'))throw new Error('tabs should give way to the page’s own buttons');
    const acts=await p.evaluate(()=>[...document.querySelectorAll('.dock-pill.bar button')].map(b=>b.getAttribute('aria-label')).join('|'));
    if(acts!=='Back|Earlier|Today|Later')throw new Error('In & out island: '+acts);
    if(!(await p.evaluate(()=>document.querySelector('.dock-pill.bar [aria-label=Later]').disabled)))throw new Error('Later should be off on today');
    await p.click('.dock-pill.bar [aria-label=Earlier]');await W();await expect('8 Nov');
    await p.click('.dock-pill.bar [aria-label="Today"]');await W();await expect('Rest of today');
    await p.click('.dock-pill.bar [aria-label=Back]');await W();await expect('Fuel');
    if(!(await p.$('nav.dock-pill')))throw new Error('tabs should be back on Home');});
  await step('Coach plans tomorrow’s reminders',async()=>{
    await p.evaluate(()=>{window.__planned=null;window.LMNative.planLogs=async items=>{window.__planned=items;return{ok:true,count:items.length,next:items[0]||null};};});
    await tab(0);await p.evaluate(()=>window.__lmLogOpen('coach'));await W(800);
    // the setup no longer asks: the first time the coach needs health data, it asks right there
    await expect('Let the AI use your health data');await click('.x-sheet-foot button','Allow');await W(2500);
    await expect('Reminders for');await expect('2 boiled eggs');
    const items=await p.evaluate(()=>window.__planned||[]);const tags=items.filter(x=>x.kind==='nudge').map(x=>x.tag);
    for(const t of ['2026-11-10-Breakfast','2026-11-10-Dinner','2026-11-10-walkPM'])if(!tags.includes(t))throw new Error('missing reminder '+t+'; got '+tags.join(', '));
    if(tags.some(t=>/keep/.test(t)))throw new Error('no "keep it going" nudges: '+tags.join(', '));
    const b=items.find(x=>x.tag==='2026-11-10-Breakfast');if(!/boiled eggs/.test(b.body)||b.open!=='home'||b.icon!=='meal')throw new Error('breakfast tip is wrong: '+JSON.stringify(b));
    const bt=await p.evaluate(at=>{const d=new Date(at);return{h:d.getHours(),m:d.getMinutes(),s:d.toTimeString()};},b.at);if(!(bt.h===7&&bt.m===10))throw new Error('breakfast tip should be 2 h (set in the reminders step) before the usual 9:10, at 7:10; got '+bt.s);
    // "Dinner by 8 PM": the tip comes 2 h before 8 PM (or earlier) and goes stale at 8:15 PM
    const dn=items.find(x=>x.tag==='2026-11-10-Dinner');
    const dt=await p.evaluate(([a,u])=>{const f=x=>{const d=new Date(x);return d.getHours()*60+d.getMinutes();};return{at:f(a),until:u?f(u):null};},[dn.at,dn.until]);
    if(dt.at>18*60||dt.until!==20*60+15)throw new Error('dinner tip timing is wrong: '+JSON.stringify(dt));
    const tm=await p.evaluate(()=>['Eat by 8:30 PM: soup','before 1 pm','at 7.45am','by 8 P.M.','around 13:00 pm','Dinner at home'].map(window.__lmTipMin));
    if(JSON.stringify(tm)!==JSON.stringify([1230,780,465,1200,null,null]))throw new Error('tip times: '+JSON.stringify(tm));
    const wp=items.find(x=>x.tag==='2026-11-10-walkPM');
    if(!/after lunch/.test(wp.title))throw new Error('second walk should be the after-lunch walk: '+wp.title);
    const wt=await p.evaluate(at=>new Date(at).getHours(),wp.at);if(wt<11||wt>=15)throw new Error('after-lunch walk nudge should come around lunch, got hour '+wt);
    // a lunch tip, and still no habit nudge
    await p.evaluate(()=>{window.__lunchTip='Add 150 g dahi to the chapati and sabji.';window.__planned=null;});
    const tc=await p.evaluate(()=>Date.now());await p.clock.setFixedTime(tc+60000);   // a new review gets a new time, which re-plans
    await p.click('[aria-label="Get a fresh review"]');await W(2800);
    const t2=(await p.evaluate(()=>window.__planned||[])).filter(x=>x.kind==='nudge').map(x=>x.tag);await p.evaluate(()=>{window.__lunchTip=null;});
    if(!t2.includes('2026-11-10-Lunch')||t2.includes('2026-11-10-keep0'))throw new Error('want the lunch tip without the habit nudge: '+t2.join(', ')+'');
    await p.click('[aria-label="Back"]');await W(600);
  });
  await step('Sore throat: the coach is told to suggest warm food',async()=>{
    if(await p.evaluate(()=>window.LMNative.store==='play'))return;   // illness symptoms: the GitHub version only
    await p.evaluate(()=>{window.__aiBodies=[];window.__lmLogSymptom('throat');window.__lmLogOpen('coach');});await W(800);
    await p.click('[aria-label="Get a fresh review"]');await W(2500);
    const b=await p.evaluate(()=>(window.__aiBodies||[]).filter(x=>/reviewing one whole day/.test(x)).pop()||'');
    if(!/ILLNESS FOOD RULE \(sore throat/.test(b)||!/no dahi/.test(b))throw new Error('coach prompt has no warm-food rule');
    await p.evaluate(()=>window.__lmLogSymptom('throat',true));await p.click('.dock-pill.bar [aria-label=Back]');await W();});
  await step('Due reminders show as pills',async()=>{try{
    // late evening, dinner not logged: a "Log dinner" pill and a bedtime pill, even with no notification tapped
    // (the day starts at 7 AM, so bedtime is 11:45 PM)
    await p.clock.setFixedTime(new Date('2026-11-09T23:55:00+05:30'));await p.evaluate(()=>{try{localStorage.removeItem('lm-pill-hide')}catch(_){}});
    await tab(1);await tab(0);await W(800);
    const pills=await p.evaluate(()=>[...document.querySelectorAll('.top-pill')].map(e=>e.innerText));
    if(!pills.some(t=>/Log dinner/.test(t)))throw new Error('no Log dinner pill: '+pills.join(' | '));
    if(!pills.some(t=>/Bedtime passed|Lights out/.test(t)))throw new Error('no bedtime pill: '+pills.join(' | '));
    await click('.top-pill button','Bedtime passed');await expect('Start winding down');
    await click('.pill-card button','Got it');await W(400);
    if(await p.evaluate(()=>[...document.querySelectorAll('.top-pill')].some(e=>/Bedtime passed/.test(e.innerText))))throw new Error('bedtime pill should go after Got it');
    await click('.top-pill button','Log dinner');await expect('Write it the way you');await close();
    }finally{await p.clock.setFixedTime(new Date('2026-11-09T20:30:00+05:30'));}});
  await step('Reminder tapped: opens the right log',async()=>{await p.evaluate(()=>window.__lmLogOpen('sleep'));await W(600);await expect('How did you sleep?');await close();
    await p.evaluate(()=>window.__lmLogOpen('Lunch'));await W(600);
    const on=await p.evaluate(()=>[...document.querySelectorAll('.x-sheet .x-chip.on,.x-sheet [aria-pressed=true],.x-sheet .on')].map(e=>e.textContent).join('|'));
    if(!/Lunch/.test(on))throw new Error('Lunch not picked: '+on);await close();});
  await step('Google voice command: "log that I had poha for dinner" opens Log food with it written in',async()=>{
    await p.evaluate(()=>window.__lmLogOpen('food-say',{kind:'food-say',text:'poha and chai',meal:'Dinner'}));await W(600);
    const v=await p.evaluate(()=>document.querySelector('.x-sheet textarea')?.value);
    if(v!=='poha and chai')throw new Error('text not filled in: '+v);
    const on=await p.evaluate(()=>[...document.querySelectorAll('.x-sheet .x-chip.on')].map(e=>e.textContent).join('|'));
    if(!/Dinner/.test(on))throw new Error('Dinner not picked: '+on);
    // no speech input in the browser: no mic button
    if(await p.evaluate(()=>!!document.querySelector('.x-sheet [data-speak]')))throw new Error('mic shown without speech input');
    await close();});
  await step('Voice typing in the box: live words and waveform, ✓ keeps them, ✕ puts back what was there, Undo',async()=>{
    // a stand-in for the phone's speech recognizer (native/SpeechPlugin.kt): the test plays the words and loudness
    await p.evaluate(()=>{window.LMNative.speech={available:async()=>true,listen:async()=>'',live:async(on,lang,alt,hints)=>{window.__vlang=[lang,...(alt||[])].join(' ');window.__vhints=hints||[];let last='';window.__vo={...on,partial:t=>{last=t;on.partial(t);}};
      return{stop:()=>setTimeout(()=>on.end({text:last}),30),cancel:()=>setTimeout(()=>on.end({text:'',cancelled:true}),30)};}};window.__lmSpeechOn(true);});
    await W();
    const val=sel=>p.evaluate(s=>document.querySelector(s).value,sel);
    // Log food: listening swaps the 🎤 for the waveform bar, and the words type themselves in
    await p.evaluate(()=>window.__lmLogOpen('Dinner'));await W(600);
    await p.evaluate(()=>document.querySelector('.x-sheet [data-speak=sheet]').click());await W();
    if(!(await p.evaluate(()=>!!document.querySelector('.x-sheet [data-voice-bar]'))))throw new Error('no waveform while listening');
    // Listening only once the microphone is on, so the first word isn't cut off
    await expect('One moment');await p.evaluate(()=>window.__vo.ready());await W(100);await expect('● Listening');
    if(!(await p.evaluate(()=>window.__vhints.includes('sambar')&&window.__vhints.slice(0,6).includes('matki usal'))))throw new Error('no food hints for the phone');
    await p.evaluate(()=>{window.__vo.partial('poha and');[.2,.8,.5].forEach(v=>window.__lmVoiceLevel(v));});await W(200);
    if(await val('.x-sheet textarea')!=='poha and')throw new Error('words not typed in while speaking');
    // Indian English first, so English words aren't written in Devanagari; Marathi and Hindi when they're spoken
    if(await p.evaluate(()=>window.__vlang)!=='en-IN mr-IN hi-IN')throw new Error('voice languages: '+await p.evaluate(()=>window.__vlang));
    await p.evaluate(()=>window.__vo.partial('poha and chai'));await p.evaluate(()=>document.querySelector('[data-voice-stop]').click());await W(300);
    if(await val('.x-sheet textarea')!=='poha and chai')throw new Error('✓ lost the words: '+await val('.x-sheet textarea'));
    if(await p.evaluate(()=>!!document.querySelector('[data-voice-bar]')))throw new Error('waveform still there after ✓');
    await W(500);await expect('Added from your voice');
    await p.evaluate(()=>document.querySelector('[data-voice-undo]').click());await W();
    if(await val('.x-sheet textarea')!=='')throw new Error('Undo didn’t take the words out');
    await close();
    // Food → Today's box: ✕ puts back what was typed before
    await tab(1);await p.fill('[data-eat-text]','2 chapati');
    await p.evaluate(()=>document.querySelector('[data-speak=box]').click());await W();
    await p.evaluate(()=>window.__vo.partial('and dal'));await W(200);
    if(await val('[data-eat-text]')!=='2 chapati, and dal')throw new Error('box: words not added after what was typed: '+await val('[data-eat-text]'));
    await p.evaluate(()=>document.querySelector('[aria-label="Stop and throw it away"]').click());await W(300);
    if(await val('[data-eat-text]')!=='2 chapati')throw new Error('✕ didn’t put back the typed words: '+await val('[data-eat-text]'));
    // a misheard bit: the AI names it, the app swaps it in and says so; Undo brings back the words as heard, then takes them out
    const say=async t=>{await p.evaluate(()=>document.querySelector('[data-speak=box]').click());await W();
      await p.evaluate(t=>window.__vo.partial(t),t);await p.evaluate(()=>document.querySelector('[data-voice-stop]').click());};
    await p.fill('[data-eat-text]','2 dal vada, sambar,');
    await p.evaluate(()=>{window.__slowAI=true;});await say("who's licence of roasted bread");await W(300);await expect('Checking the words');
    await p.click('[data-eat-meal=Dinner]');await p.evaluate(()=>{window.__slowAI=false;});await W(500);
    if(await val('[data-eat-text]')!=='2 dal vada, sambar, 2 slices of roasted bread')throw new Error('misheard words not fixed: '+await val('[data-eat-text]'));
    await expect('Fixed 1 misheard bit');await expect('changed to 2 slices');
    await p.evaluate(()=>document.querySelector('[data-voice-undo]').click());await W();
    if(await val('[data-eat-text]')!=="2 dal vada, sambar, who's licence of roasted bread")throw new Error('Undo didn’t bring back the words as heard: '+await val('[data-eat-text]'));
    await p.evaluate(()=>document.querySelector('[data-voice-undo]').click());await W();
    if(await val('[data-eat-text]')!=='2 dal vada, sambar,')throw new Error('second Undo: '+await val('[data-eat-text]'));
    // typed over while it checks: what was typed stays. No answer from the AI: the words stay as heard
    await p.evaluate(()=>{window.__slowAI=true;});await say("who's licence of bread");await W(300);await p.fill('[data-eat-text]','just poha');
    await p.evaluate(()=>{window.__slowAI=false;});await W(700);if(await val('[data-eat-text]')!=='just poha')throw new Error('the check changed typed words');
    await p.fill('[data-eat-text]','');await p.evaluate(()=>{window.__fixDown=true;});await say("who's licence of bread");await W(900);
    if(await val('[data-eat-text]')!=="who's licence of bread")throw new Error('AI down: words lost');await expect('Added from your voice');
    await p.evaluate(()=>{window.__fixDown=false;});
    // only whole words change, and never a number that was heard
    const fx=await p.evaluate(()=>[applyVoiceFixes('2 chapati and rice',[{heard:'2 chapati',meant:'3 chapati'},{heard:'ric',meant:'dal'}]).text,applyVoiceFixes('दोन पोळी, some bar',[{heard:'some bar',meant:'sambar'}]).text]);
    if(fx.join('|')!=='2 chapati and rice|दोन पोळी, sambar')throw new Error('applyVoiceFixes: '+fx.join('|'));
    await p.fill('[data-eat-text]','');
    await p.evaluate(()=>{delete window.LMNative.speech.live;window.__lmSpeechOn(false);});await tab(0);});
  await step('Feelings in your own words: said or typed, filled in, kept in the list, Undo',async()=>{
    await p.evaluate(()=>{window.LMNative.speech={available:async()=>true,listen:async()=>'',live:async on=>{let last='';window.__vo={...on,partial:t=>{last=t;on.partial(t);}};
      return{stop:()=>setTimeout(()=>on.end({text:last}),30),cancel:()=>setTimeout(()=>on.end({text:'',cancelled:true}),30)};}};window.__lmSpeechOn(true);});
    const day=()=>p.evaluate(()=>(JSON.parse(localStorage.getItem('lm-symptoms-v1')||'{}')['2026-11-09']||[]));
    const open=async()=>{await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W(500);await click('.x-sheet .x-grid2 button','Feeling');await W(500);};
    const type=async t=>{await p.fill('[data-feel-text]',t);await W(200);await p.evaluate(()=>document.querySelector('[data-feel-add]').click());await W(700);};
    const feelCalls=()=>p.evaluate(()=>(window.__aiBodies||[]).filter(b=>/You log how a person feels/.test(b)).length);
    const before=JSON.stringify((await day()).map(e=>e.id));
    await open();
    // a listed feeling said plainly is read on the phone, with no AI
    await type('very tired since yesterday');
    let l=await (async()=>{await W(900);return day();})();
    let e=l.find(x=>x.id==='energy_low');if(!e||e.sinceOpt!=='yday')throw new Error('“tired since yesterday” not logged as Low Energy: '+JSON.stringify(l));
    if(await feelCalls())throw new Error('a listed feeling should not need the AI');
    await p.evaluate(()=>document.querySelector('[data-feel-undo]').click());await W(1200);
    if(JSON.stringify((await day()).map(e=>e.id))!==before)throw new Error('Undo didn’t take the feeling out');
    // said: several at once. The AI needs the say-so for health data first; the words are still there after it
    await p.evaluate(()=>document.querySelector('[data-speak=feel]').click());await W();await expect('Listening');
    await p.evaluate(()=>window.__vo.partial('stiff shoulder since morning, a mild headache and a bit anxious about work'));
    await p.evaluate(()=>document.querySelector('[data-voice-stop]').click());await W(300);await expect('From your voice');
    await p.evaluate(()=>document.querySelector('[data-feel-add]').click());await W(900);
    if(await p.$('[data-ai-consent]')){if(await feelCalls())throw new Error('sent to the AI before the say-so');await click('.x-btn','Allow');await W(1800);}
    if(await feelCalls()!==1)throw new Error('the AI was not asked once: '+await feelCalls());
    await W(1200);l=await day();const play=await p.evaluate(()=>window.LMNative.store==='play');
    const sh=l.find(x=>x.id==='own:stiff-shoulder'),an=l.find(x=>x.id==='own:anxious');
    if(!sh||sh.sinceOpt!=='morning'||sh.level||!an||an.level!=='mild'||an.note!=='about work')throw new Error('own feelings not filled in: '+JSON.stringify(l));
    if(play?l.some(x=>x.id==='headache')||!(await has('Not logged: headache')):(l.find(x=>x.id==='headache')||{}).level!=='mild')throw new Error('headache: '+JSON.stringify(l));
    if(new Set(l.map(x=>x.ts)).size!==l.length)throw new Error('two feelings with the same ts');
    await expect('Mild · about work');
    // its card: the words, how bad, when
    await p.evaluate(()=>[...document.querySelectorAll('[data-feel-added] .x-item')].find(b=>/Stiff shoulder/.test(b.innerText)).click());await W(500);
    await expect('In your words');await expect('“stiff shoulder since morning”');
    if(!(await p.evaluate(()=>[...document.querySelectorAll('[data-feel="own:stiff-shoulder"] .x-chip.on')].map(b=>b.textContent).join()==='Since morning')))throw new Error('Since morning not picked in the card');
    await close();
    // on the timeline, by name
    await tab(0);await expect('Stiff shoulder');
    // it's a chip in the list from now on
    await open();const chip=await p.evaluate(()=>[...document.querySelectorAll('.x-sheet .x-chips .x-chip')].some(b=>/Anxious/.test(b.textContent)));if(!chip)throw new Error('Anxious not kept in the list');
    // the AI's answer is no good: read on the phone, in the person's words
    await p.evaluate(()=>{window.__feelDown=true;});await type('missing home a bit');await W(1200);await p.evaluate(()=>{window.__feelDown=false;});
    e=(await day()).find(x=>x.id==='own:missing-home');if(!e||e.level!=='mild')throw new Error('not read on the phone when the AI fails: '+JSON.stringify(await day()));
    await click('[data-feel-added] .x-btn','Add something else');
    // typed and not added: closing asks first
    await p.fill('[data-feel-text]','homesick');await W(200);await p.evaluate(()=>document.querySelector('.x-sheet [aria-label=Close]').click());await W(300);
    if(!(await p.$('[data-leave-ask]')))throw new Error('closing threw the typed feeling away');
    await p.evaluate(()=>document.querySelector('[data-leave-drop]').click());await W(500);
    // thoughts of self-harm: help first, and never sent to the AI
    await open();const n=await feelCalls();await type('I want to die');await expect('14416');await expect('go through this alone');
    if(await feelCalls()!==n||!(await p.$('[data-feel-urgent=mind] a[href="tel:14416"]')))throw new Error('self-harm words: no help card, or sent to the AI');
    await close();
    await p.evaluate(()=>{window.__lmDropFeels('2026-11-09',['own:stiff-shoulder','own:anxious','headache','own:missing-home','own:having-a-very-hard-time']);delete window.LMNative.speech.live;window.__lmSpeechOn(false);});await W(1000);
    if(JSON.stringify((await day()).map(e=>e.id))!==before)throw new Error('the test left feelings behind');await tab(0);});
  await step('Time picker: scrolling wheel, with the clock dial a tap away',async()=>{await p.evaluate(()=>window.__lmLogOpen('sleep'));await W(600);
    await click('.x-item','Went to bed');await W(500);
    if(!(await p.$('[role=listbox][aria-label=Minute]')))throw new Error('the time picker should open as a scrolling wheel');
    const row=()=>p.evaluate(()=>[...document.querySelectorAll('.x-item')].find(e=>/Went to bed/.test(e.innerText)).innerText.replace(/\s+/g,' '));
    const before=await row();
    await p.evaluate(()=>{const w=document.querySelector('[role=listbox][aria-label=Minute]');w.scrollTop+=5*+w.dataset.row;});await W(900);
    const after=await row();const mm=t=>{const m=/(\d+):(\d\d) ?([AP]M)/.exec(t);return m?(+m[1]%12+(m[3]==='PM'?12:0))*60+ +m[2]:null;};
    if(mm(before)==null||(mm(after)-mm(before)+1440)%1440!==5)throw new Error('scrolling 5 minutes on: '+before+' → '+after);
    await p.evaluate(()=>{const w=document.querySelector('[role=listbox][aria-label=Hour]');w.scrollTop-=2*+w.dataset.row;});await W(900);
    const h2=await row();if((mm(after)-mm(h2)+1440)%1440!==120)throw new Error('scrolling the hour back 2: '+after+' → '+h2);
    // turning the hour wheel past 12 carries on into AM/PM the way you're turning (11 PM + 1 → 12 AM; back again → 11 PM)
    const fwd=async k=>{await p.evaluate(k=>{const w=document.querySelector('[role=listbox][aria-label=Hour]');w.scrollTop+=k*+w.dataset.row;},k);await W(900);return row();};
    const h0=await row(),toMid=((24-Math.floor(mm(h0)/60))%24)||24,hA=await fwd(toMid);
    if(!/12:\d\d ?AM/.test(hA))throw new Error(`turning ${toMid} hours on from ${h0} should reach 12 AM: ${hA}`);
    const hB=await fwd(-1);if(!/11:\d\d ?PM/.test(hB))throw new Error('turning back 1 from 12 AM should be 11 PM: '+hB);
    // a real wheel: a slow drag moves it as far as the finger; a hard flick of the same distance keeps it going; each number ticks
    await p.evaluate(()=>{window.__ticks=0;window.LMNative.tick=()=>{window.__ticks++;};});
    const mw=await p.$('[role=listbox][aria-label=Minute]'),bx=await mw.boundingBox(),cx=bx.x+bx.width/2,cy=bx.y+bx.height/2;
    const sel=()=>p.evaluate(()=>+document.querySelector('[role=listbox][aria-label=Minute] [aria-selected=true]').innerText);
    let m0=await sel();await p.mouse.move(cx,cy+40);await p.mouse.down();
    for(let i=1;i<=12;i++){await p.mouse.move(cx,cy+40-i*10);await W(60);}await W(200);await p.mouse.up();await W(1500);
    const slow=((await sel())-m0+60)%60;
    m0=await sel();await p.mouse.move(cx,cy+40);await p.mouse.down();
    for(let i=1;i<=4;i++){await p.mouse.move(cx,cy+40-i*30);await W(8);}await p.mouse.up();await W(1800);
    const fast=((await sel())-m0+60)%60,ticks=await p.evaluate(()=>window.__ticks);
    if(slow!==2||!(fast>=4)||ticks<slow+4)throw new Error(`wheel: slow drag moved ${slow} (want 2), flick moved ${fast} (want more than 2), ${ticks} ticks`);
    await p.click('[aria-label="Switch to clock dial"]');await W(400);if(!(await p.$('[aria-label="Hour dial"]')))throw new Error('no clock dial');
    await p.click('[aria-label="Switch to scrolling wheel"]');await W(400);if(!(await p.$('[role=listbox][aria-label=Hour]')))throw new Error('back to the wheel');
    await close();});
  await step('Feeling: a part of the day as the start, shown instead of a clock time',async()=>{
    if(await p.evaluate(()=>window.LMNative.store==='play'))return;   // body ache: the GitHub version only
    await p.evaluate(()=>window.__lmLogSymptom('bodyache'));await W(400);
    await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W(600);await click('.x-sheet button','Feeling');await W(600);
    await p.evaluate(()=>[...document.querySelectorAll('.x-sheet .x-item, .x-sheet button')].find(e=>/Body ache/.test(e.innerText)&&/details/i.test(e.innerText)).click());await W(500);
    await click('.x-sheet .x-chip','Just now');await W(300);await expect('Exact start');
    await click('.x-sheet .x-chip','Afternoon');await W(400);
    if(await has('Exact start'))throw new Error('picking Afternoon should hide the exact start time');
    await expect('Started in the afternoon');
    await close();await tab(0);await W(500);
    const tms=await p.evaluate(()=>[...document.querySelectorAll('.tm')].map(e=>e.innerText).join('|'));
    if(!/Afternoon/.test(tms))throw new Error('the timeline should show "Afternoon" for the body ache, not a time: '+tms);
    await p.evaluate(()=>window.__lmLogSymptom('bodyache',true));await W(300);});
  await step('Sleep sheet with no sleep saved: no stray 0 by Save',async()=>{
    await p.evaluate(()=>window.__lmLogOpen('sleep'));await W(600);
    const ft=await p.evaluate(()=>document.querySelector('.x-sheet-foot').innerText.trim());
    if(/^0|\b0\b/.test(ft))throw new Error('stray 0 in the sleep sheet footer: '+ft);
    await close();});
  await step('"Update ready" notification tapped: opens About & updates',async()=>{
    await p.evaluate(()=>window.__lmLogOpen('update'));await W(600);
    if(!(await p.$('[aria-label="Back to settings"]')))throw new Error('should open a settings page');await expect('Version');
    await p.click('[aria-label="Back to settings"]');await W(300);await tab(0);});
  await step('The saved banner: pushed up, or gone by itself',async()=>{await tab(0);const top=()=>p.evaluate(()=>Math.round(document.querySelector('.x-head h1').getBoundingClientRect().top)),t0=await top();
    await p.evaluate(()=>window.__lmDrop({ms:1500}));await W(700);if(!(await p.$('[data-drop]'))||await top()<=t0)throw new Error('the page should move down for the banner');
    await W(1700);if(await p.$('[data-drop]')||await top()!==t0)throw new Error('the banner should close by itself and the page go back up');
    await p.evaluate(()=>window.__lmDrop({ms:60000}));await W(700);await p.mouse.move(120,60);await p.mouse.down();await p.mouse.move(120,45,{steps:4});await p.mouse.up();await W(500);
    await p.mouse.move(120,70);await p.mouse.down();await p.mouse.move(120,10,{steps:5});await p.mouse.up();await W(700);if(await p.$('[data-drop]')||await top()!==t0)throw new Error('pushing the banner up should close it');});
  await step('Step goal reached: trophy and cheer once a day, told to the widgets',async()=>{
    await tab(0);await p.evaluate(()=>{window.__lmNoCheer=false;window.__lmCheerNow();});await W(700);
    if(!(await p.$('[data-cheer]')))throw new Error('no celebration for 10,120 of 10,000 steps');
    await expect('Step goal reached');await expect('Your 10,000 goal is done');if(!(await p.$('[data-fireworks]')))throw new Error('no fireworks');
    const told=await p.evaluate(()=>window.__lmWidgetSnap().today.cheer.told);if(!told.goal)throw new Error('widgets not told the goal was cheered');
    await click('.lm-cheer .x-btn','Yay');await W(500);if(await p.$('[data-cheer]'))throw new Error('Yay should close it');
    await p.evaluate(()=>window.__lmCheerNow());await W(500);if(await p.$('[data-cheer]'))throw new Error('cheered twice in a day');
    await p.evaluate(()=>{window.__lmNoCheer=true;});
    await tab(4);await click('.x-item','Reminders');await expect('Celebrations');await p.click('[aria-label="Back to settings"]');await W(300);await tab(0);});
  await step('About: made by, powered by, Made with ♥ in India; Share the app; the Claude key stays when on the free AI',async()=>{
    await tab(4);await W(300);
    if(!(await p.$('[data-share-app]')))throw new Error('no Share the app in Settings');
    // the message that gets shared: the line about the app, and the Play Store link
    await p.evaluate(()=>{window.__shared=null;navigator.share=async d=>{window.__shared=d.text;};});await click('[data-share-app]','Share the app');await W(300);
    const sh=await p.evaluate(()=>window.__shared||'');
    if(sh!=='*Yash Fit*: food, steps, walks, water and an AI coach, in one app. Made with ♥ in India by Yash Gumaste\nInstall from Play Store: https://play.google.com/store/apps/details?id=com.yashgumaste.fitnesstracker')throw new Error('shared text is off: '+sh);
    const mw=await p.$eval('[data-mwl]',e=>[e.textContent,e.getAttribute('href'),getComputedStyle(e.querySelector('[aria-label=Love]')).color]);
    if(mw[0]!=='Made with ♥ in India'||mw[1]!=='https://madewithloveinindia.org'||mw[2]!=='rgb(244, 63, 94)')throw new Error('Made in India badge off: '+mw);
    await click('.x-item','About & updates');await expect('Yash Gumaste');await expect('Powered by');
    // the Play version doesn't point to another place to download the app; the GitHub version keeps its links
    const links=await p.evaluate(()=>[...document.querySelectorAll('button')].map(b=>b.textContent.trim()));
    for(const t of ['GitHub ↗','The app’s code ↗','All releases on GitHub'])if(links.includes(t)===PLAY)throw new Error(`About: "${t}" ${PLAY?'is still on the Play version':'is missing on the GitHub version'}`);
    if(!links.some(t=>t.includes('Privacy policy')))throw new Error('About: no privacy policy link');
    await p.click('[aria-label="Back to settings"]');await W(300);
    // switching to the free AI (Play: the app's AI) keeps the Claude key (it's stored on its own) and says so
    const FREE=PLAY?'The app’s AI':'Free (Gemini)',OWN=PLAY?'My Claude key':'Claude';
    await click('.x-item','AI');await W(300);await click('.x-seg button',FREE);await W(300);
    await expect('Works without AI');await expect('Meal calories & macros');
    if(!(await p.$('[data-claude-kept]')))throw new Error('the free AI page should say the Claude key is still saved');
    if(await p.evaluate(()=>localStorage.getItem('kv:anthropic_key'))!=='sk-ant-test')throw new Error('switching to the free AI wiped the Claude key');
    await click('.x-seg button',OWN);await W(300);await expect('Claude key added');
    await click('.x-seg button',FREE);await W(200);
    // health data for the coach: off → asking the coach asks first; Allow → it goes ahead
    await click('[data-ai-share] .x-seg button','Not allowed');await W(200);
    await p.click('[aria-label="Back to settings"]');await W(300);
    // the coach reminder's tap asks for a fresh review of today
    await p.evaluate(()=>window.__lmLogOpen('coach'));await W(600);
    if(!(await p.$('[data-ai-consent]'))){await p.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(x=>/Ask the coach|Get a fresh review/.test(x.textContent||x.getAttribute('aria-label')||''));b&&b.click();});await W(600);}
    if(!(await p.$('[data-ai-consent]')))throw new Error('asking the coach without permission should ask first');
    await click('.x-sheet .x-btn','Allow');await W(1800);
    if(!(await p.evaluate(()=>JSON.parse(localStorage.getItem('lm-prefs-v1')||'{}').aiShare)))throw new Error('Allow was not saved');
    await expect('From the AI: it can get things wrong');
    await p.click('[aria-label="Back"]',{timeout:3000}).catch(()=>{});await W(400);await tab(0);});
  await step('Live steps notification tapped: opens the Home page, whatever was open',async()=>{
    await tab(0);await p.click('[aria-label="Steps and walks"]');await W(400);await expect('By the hour');
    await p.evaluate(()=>window.__lmLogOpen('home'));await W(600);
    if(await p.$('[data-scrollbars]'))throw new Error('the Steps page should close');await expect('Today');
    await tab(4);await click('.x-item','Goals');await W(300);await p.evaluate(()=>window.__lmLogOpen('home'));await W(600);
    if(await p.$('[aria-label="Back to settings"]'))throw new Error('a settings page should close too');
    if(await p.evaluate(()=>document.querySelectorAll('.dock-tab')[0].getAttribute('aria-current'))!=='page')throw new Error('not on the Home tab');});
  await step('Rapid double taps: a second tap cannot dismiss, confirm or open what the first tap brought up',async()=>{
    const dbl=async sel=>{const b=await (await p.$(sel)).boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;await p.mouse.click(x,y);await W(120);await p.mouse.click(x,y);await W(500);};
    await tab(0);await W(300);
    // + then a second tap at the same spot: the Log menu stays open (the second tap doesn't land on whatever is there now)
    await dbl('.dock-add');if(!(await p.$('.x-sheet')))throw new Error('double tap on + should leave the Log menu open');await close();await W(300);
    // a confirm button that appears where Delete was can't be pressed by the same double tap
    await p.evaluate(()=>{const b=[...document.querySelectorAll('.x-stat')].find(e=>/Weight/.test(e.textContent));b.click();});await W(500);
    await dbl('.x-sheet-foot .x-btn.outline');
    if(!(await has('Hold to delete'))||!(await p.$('.x-sheet')))throw new Error('two quick taps on Hold to delete should do nothing');
    await close();await W(300);
    // steppers still take quick taps: two quick taps on + are two
    await p.evaluate(()=>window.__lmLogOpen('sleep'));await W(700);
    const wk=()=>p.evaluate(()=>+[...document.querySelectorAll('.x-sheet b, .x-sheet .x-num')].find(e=>/^\d+$/.test(e.textContent.trim())&&e.closest('div')&&/Woke up in the night/.test(e.closest('.x-card,.x-item,div').parentElement.textContent))?.textContent||NaN);
    await W(400);const k0=(await wk())||0;const plus=await p.evaluateHandle(()=>{const row=[...document.querySelectorAll('.x-sheet *')].find(e=>/^Woke up in the night/.test(e.textContent)&&e.querySelectorAll('button').length>=2);return [...row.querySelectorAll('button')].pop();});
    const pb=await plus.boundingBox();await p.mouse.click(pb.x+pb.width/2,pb.y+pb.height/2);await W(120);await p.mouse.click(pb.x+pb.width/2,pb.y+pb.height/2);await W(400);
    const k1=await wk();if(!(k1===k0+2))throw new Error(`two quick taps on + should add 2: ${k0} → ${k1}`);
    await close();
  });
  await step('Describe an activity: the AI picks the kind, asks what is missing; offline says so',async()=>{
    await tab(2);await W(600);
    if(!(await p.$('[data-act-ai]'))){await p.evaluate(()=>{const b=[...document.querySelectorAll('.x-seg button')].find(x=>x.innerText.trim()==='Today');b&&b.click();});await W(600);}
    if(!(await p.$('[data-act-ai]')))throw new Error('no "Describe it" button');
    await p.click('[data-act-ai]');await W(400);await p.fill('[data-act-ai-text]','yoga and 12 suryanamaskar');
    await click('.x-sheet .x-btn','Work it out');await W(900);
    if(!(await has('How long?')))throw new Error('the missing time should be asked');
    if(await p.evaluate(()=>/kg/.test(document.querySelector('[data-act-ai-res="1"]').innerText)))throw new Error('no weight for suryanamaskar');
    await p.evaluate(()=>[...document.querySelectorAll('[data-act-ai-res="0"] .x-chip')].find(x=>x.innerText==='30 min').click());await W(300);
    await click('.x-sheet button','Save');await W(700);
    const rows=await p.evaluate(()=>[...document.querySelectorAll('.x-item')].map(x=>x.innerText).filter(t=>/Yoga|Suryanamaskar/.test(t)).join(' | '));
    if(!/30 min/.test(rows)||!/12 rounds/.test(rows)||!/kcal/.test(rows))throw new Error('the activities should be saved with their details and calories: '+rows);
    // the kind is remembered: a new "yoga" logs by time
    const kinds=await p.evaluate(()=>JSON.parse(localStorage.getItem('lm-prefs-v1')||'{}').actKinds||{});
    if(!kinds.yoga||kinds.yoga.kind!=='time')throw new Error('the kind should be remembered: '+JSON.stringify(kinds));
    // no internet: a plain message and the bar at the bottom
    await p.evaluate(()=>{window.__lmNetStub=false;});
    await p.click('[data-act-ai]');await W(400);await p.fill('[data-act-ai-text]','badminton 1 hr');await click('.x-sheet .x-btn','Work it out');await W(600);
    if(!(await has('No internet connection')))throw new Error('no internet should say so');
    if(!(await p.$('[data-net="off"]')))throw new Error('the No connection bar should show');
    await p.evaluate(()=>{window.__lmNetStub=true;window.dispatchEvent(new Event('online'));});await W(400);
    if(!(await p.$('[data-net="back"]')))throw new Error('Back online should show');
    await p.keyboard.press('Escape').catch(()=>{});await p.evaluate(()=>document.querySelector('.x-sheet [aria-label="Close"]')?.click());await W(3200);
    if(await p.$('.net-bar'))throw new Error('the bar should go a few seconds after coming back');
    await tab(0);});
  await step('Edit a meal with no internet, or while the AI is still reading it: never the old numbers under new words',async()=>{
    const row=t=>p.evaluate(t=>([...document.querySelectorAll('.x-entry')].find(e=>e.innerText.includes(t))||{innerText:''}).innerText.replace(/\s+/g,' '),t);
    const edit=async(from,to)=>{await click('.x-entry',from);await W(500);await click('.x-sheet-foot .x-btn','Edit');await W(300);await p.fill('.x-sheet textarea',to);await click('.x-sheet .x-btn','Save');await W(900);await close();await W(300);};
    const del=async t=>{await click('.x-entry',t);await W(500);await click('.x-sheet-foot .x-btn','Hold to delete');await W(200);await click('.x-sheet-foot .x-btn','Confirm delete');await W(1200);};
    await tab(1);await p.evaluate(()=>window.__lmLogOpen('Snack'));await W(600);await p.fill('.x-sheet textarea','1 guava');await click('.x-sheet .x-btn','Save');await W(1200);await tab(1);
    if(!/140 kcal/.test(await row('1 guava')))throw new Error('the meal should have its calories: '+await row('1 guava'));
    await p.evaluate(()=>{window.__lmNetStub=false;});
    await edit('1 guava','1 guava');if(!/140 kcal/.test(await row('1 guava')))throw new Error('the same food should keep its calories: '+await row('1 guava'));
    await edit('1 guava','2 jackfruit');const off=await row('2 jackfruit');if(/140 kcal/.test(off)||!/Macros failed/.test(off))throw new Error('other food must not keep the old calories: '+off);
    await p.evaluate(()=>{window.__lmNetStub=true;window.dispatchEvent(new Event('online'));});await W(400);
    await click('.x-entry','2 jackfruit');await W(500);await click('.x-sheet .x-btn','Calculate macros');await W(1000);await close();
    if(!/140 kcal/.test(await row('2 jackfruit')))throw new Error('a tap should work it out: '+await row('2 jackfruit'));
    await del('2 jackfruit');   // (the test's clock stands still, so a second meal would get the same id)
    // logged, and changed before the first answer came: the first answer belongs to the old words
    await p.evaluate(()=>{window.__slowAI=true;window.__lmLogOpen('Snack');});await W(600);await p.fill('.x-sheet textarea','1 custard apple');await click('.x-sheet .x-btn','Save');await W(900);await tab(1);
    await click('.x-entry','1 custard apple');await W(500);await click('.x-sheet-foot .x-btn','Edit');await W(300);await p.fill('.x-sheet textarea','skipped my snack, 1 chikoo');await click('.x-sheet .x-btn','Save');await W(300);
    await p.evaluate(()=>{window.__slowAI=false;});await W(1500);await close();const ed=await row('1 chikoo');if(!/140 kcal/.test(ed)||await has('custard apple'))throw new Error('the changed words should stay, with their calories: '+ed);
    await del('1 chikoo');
    for(let i=errors.length-1;i>=0;i--)if(/No internet connection/.test(errors[i]))errors.splice(i,1);
    await tab(0);});
  await step('Search: by meaning from the round button on Settings, goes there; the AI when nothing fits',async()=>{
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);
    await p.click('.dock-add[aria-label="Search"]');await W(500);
    await p.fill('[data-search-q]','too many notifications');await W(200);
    const hits=await p.evaluate(()=>[...document.querySelectorAll('[data-search-hit]')].map(x=>x.dataset.searchHit));
    if(!hits.length||!/^rem-/.test(hits[0]))throw new Error('"too many notifications" should find the reminders: '+hits);
    await p.click('[data-search-hit]');await W(900);await expect('Logging');
    // newer settings are found too
    for(const [q,id,txt] of [['app size','app-size','App size'],['my watch','watch','On your watch'],['wake up time','day-start','Your day starts around']]){
      await p.click('.dock-add[aria-label="Search"]');await W(400);await p.fill('[data-search-q]',q);await W(200);
      const h=await p.evaluate(()=>[...document.querySelectorAll('[data-search-hit]')].map(x=>x.dataset.searchHit));
      if(h[0]!==id)throw new Error(`"${q}" should find ${id} first: `+h.slice(0,3));
      await p.click('[data-search-hit]');await W(900);await expect(txt);}
    await p.click('.dock-add[aria-label="Search"]');await W(400);await p.fill('[data-search-q]','zzqx blorp');await W(200);
    if(await p.$('[data-search-hit]'))throw new Error('nonsense should find nothing');
    await p.click('[data-search-ai]');await W(800);
    if(!(await p.$('[data-search-hit="backup"]')))throw new Error('the AI suggestion should be listed');
    await close();await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await tab(0);});
  await step('Predictive back: the screen back leads to shows under the page while you swipe; let go early to stay, swipe through to go',async()=>{
    await tab(0);await W(300);await p.evaluate(()=>window.scrollTo(0,0));
    await p.click('button[aria-label="Steps and walks"]');await W(900);
    const swipe=async(to,done)=>{const r=await p.evaluate(([to,done])=>{const g=window.__lmBackGesture;g({phase:'start',progress:0,edge:'left',y:400});
        for(let i=1;i<=10;i++)g({phase:'progress',progress:to*i/10,edge:'left',y:400});
        const pk=document.querySelector('.lm-peek');const out={peek:pk&&pk.dataset.peek,home:!!(pk&&pk.querySelector('button[aria-label="Steps and walks"]'))};
        if(done){const x=g({phase:'done'});if(x!=='later')window.__lmBack();}else g({phase:'cancel'});return out;},[to,done]);await W(700);return r;};
    let r=await swipe(.5,false);
    if(r.peek!=='home:'||!r.home)throw new Error('Home should show under the Steps page: '+JSON.stringify(r));
    if(await p.$('.lm-peek'))throw new Error('letting go early should take the copy away');
    if(!(await p.evaluate(()=>document.getElementById('root').textContent.includes('By the hour'))))throw new Error('letting go early should stay on Steps');
    r=await swipe(1,true);
    if(await p.$('.lm-peek'))throw new Error('the copy should go once back is done');
    if(!(await p.$('button[aria-label="Steps and walks"]')))throw new Error('swiping through should go back to Home');
    if(await p.evaluate(()=>document.getElementById('root').style.transform||document.getElementById('root').style.visibility))throw new Error('the page should be back to normal');
    // a page with nothing kept for it: the plain backdrop, as before
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);
    await click('.x-item','Reminders');await W(900);
    r=await swipe(.5,false);if(r.peek!=='s:')throw new Error('Settings should show under its page: '+JSON.stringify(r));
    await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await tab(0);});
  await step('Walk training: "pick up the pace" goes by the steadier steps a minute, not a moment\'s dip',async()=>{
    const r=await p.evaluate(()=>{const P=window.__lmTrainPlan,N=window.__lmTrainNow;
      const pl=P({slot:'morning',indoor:false,ateMin:null,base:{cad:108,kmh:5.2,stride:0.75,min:30},coach:{min:30,cadence:122}});
      const b=pl.blocks.find(x=>x.cadMin===122),sec=b.from+60;
      return[N(pl,sec,{cad:114,scad:123}).cue,N(pl,sec,{cad:112,scad:115}).cue,N(pl,sec,{cad:125,scad:118}).cue];});
    if(r[0]==='faster')throw new Error('a dip while the last 15 s were on pace should not say faster: '+r);
    if(r[1]!=='faster')throw new Error('slow for 15 s should say faster: '+r);
    if(r[2]==='faster')throw new Error('on pace right now should not say faster: '+r);});
  await step('No zooming, and a long press does not select the page’s text (text boxes still do)',async()=>{
    const r=await p.evaluate(()=>{const m=document.querySelector('meta[name=viewport]').content,i=document.createElement('input');document.body.appendChild(i);
      const o={m,body:getComputedStyle(document.body).userSelect||getComputedStyle(document.body).webkitUserSelect,input:getComputedStyle(i).userSelect||getComputedStyle(i).webkitUserSelect,
        ta:getComputedStyle(document.documentElement).touchAction};i.remove();return o;});
    if(!/user-scalable=no/.test(r.m)||!/maximum-scale=1/.test(r.m))throw new Error('the page can still be zoomed: '+r.m);
    if(r.body!=='none'||r.input==='none')throw new Error('text selection: page '+r.body+', text boxes '+r.input);
    if(!/pan-x pan-y/.test(r.ta))throw new Error('pinch zoom not blocked: '+r.ta);});
  await step('Phone counts steps: turned on in Settings, the higher of the phone and Health Connect for each 10 minutes',async()=>{
    const today=await p.evaluate(()=>new Date().toLocaleDateString('en-CA'));
    await p.evaluate(()=>{const N=window.LMNative;window.__keepPS=N.phoneSteps;window.__keepNat2=N.isNative;N.isNative=true;
      window.__ps={available:true,permission:false,on:false,active:false,since:0,barometer:true};
      const mk=(end,days)=>{const out=[];for(let i=0;i<days;i++){const d=new Date(end+'T12:00:00');d.setDate(d.getDate()-i);const k=d.toLocaleDateString('en-CA');
        const b=Array(144).fill(0);b[50]=900;b[51]=40;b[60]=300;out.push({date:k,minutes:10,b});}return{days:out};};
      N.phoneSteps={available:()=>true,status:async()=>({...window.__ps}),startIfAllowed:async()=>({...window.__ps}),
        enable:async()=>{window.__ps={available:true,permission:true,on:true,active:true,since:Date.now()-86400000,barometer:true};window.__psOn=(window.__psOn||0)+1;return{...window.__ps};},
        stop:async()=>{window.__ps={...window.__ps,on:false,active:false};window.__psOff=(window.__psOff||0)+1;return{...window.__ps};},
        readBuckets:async(end,days)=>mk(end,days),readMinutes:async d=>({date:d,m:[]}),
        readFloors:async n=>({days:[{date:new Date().toLocaleDateString('en-CA'),n:400,h:Array(24).fill(0).map((_,i)=>i===9?400:0)}]})};});
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await click('.x-item','Health Connect');await W(600);
    if(!(await p.$('[data-phone-steps]')))throw new Error('no "Count steps with this phone" card');
    await p.evaluate(()=>[...document.querySelectorAll('[data-phone-steps] .x-seg button')].find(b=>b.textContent==='On').click());await W(1200);
    if(await p.evaluate(()=>window.__psOn)!==1)throw new Error('On should start counting (asking for physical activity first)');
    if(!(await p.evaluate(()=>/Counting/.test(document.querySelector('[data-phone-steps]').innerText))))throw new Error('the card should say it is counting');
    const chk=await p.evaluate(t=>{const s=JSON.parse(localStorage.getItem('lm-steps-v1')||'{}')[t]||{};
      const pb=s.pb||[],hb=s.hb||[],b=s.b||[];let bad=0;for(let i=0;i<144;i++){if((b[i]||0)<Math.max(pb[i]||0,hb[i]||0))bad++;if(hb.length&&(b[i]||0)>Math.max(pb[i]||0,hb[i]||0)&&!s.m)bad++;}
      return{pb:pb.reduce((a,x)=>a+x,0),b:b.reduce((a,x)=>a+x,0),bad};},today);
    if(chk.pb!==1240||chk.bad)throw new Error('each slice should be the higher of the phone and Health Connect: '+JSON.stringify(chk));
    if(!(await has('This phone · counted by this app')))throw new Error('the sources list should show this phone');
    if(!(await p.$('[data-phone-floors]')))throw new Error('Settings should say whether this phone can count floors');
    await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await tab(0);await W(800);
    const fl=await p.evaluate(()=>{const e=document.querySelector('[data-floors-card]');return e&&e.innerText;});
    if(!/400/.test(fl||'')||!/Counted by this phone/.test(fl||''))throw new Error('Home should show the floors the phone counted: '+fl);
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await click('.x-item','Health Connect');await W(600);
    await p.evaluate(()=>[...document.querySelectorAll('[data-phone-steps] .x-seg button')].find(b=>b.textContent==='Off').click());await W(600);
    if(await p.evaluate(()=>window.__psOff)<1)throw new Error('Off should stop counting');
    await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);
    await p.evaluate(()=>{const N=window.LMNative;N.phoneSteps=window.__keepPS;N.isNative=window.__keepNat2;});await tab(0);});
  await step('Animated widgets: on by default, a Settings toggle that tells the phone',async()=>{
    await p.evaluate(()=>{const N=window.LMNative;window.__keepW=N.widgets;window.__keepNat=N.isNative;N.isNative=true;window.__motion=undefined;
      N.widgets={available:()=>true,update:async()=>{},status:async()=>({count:{steps:1},hc:true,steps:true,background:true}),requestBackground:async()=>({}),
        live:async()=>({on:false}),motion:async on=>{window.__motion=on;return{on};}};});
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await click('.x-item','Health Connect');await W(600);
    const sel=()=>p.evaluate(()=>{const b=document.querySelector('[data-motion] .x-seg button.on');return b&&b.textContent;});
    const tap=t=>p.evaluate(t=>[...document.querySelectorAll('[data-motion] .x-seg button')].find(b=>b.textContent===t).click(),t);
    if(await sel()!=='On')throw new Error('Animated widgets should be on by default, shows '+await sel());
    await tap('Off');await W(500);if(await p.evaluate(()=>window.__motion)!==false||await sel()!=='Off')throw new Error('turning it off should tell the widgets');
    await tap('On');await W(500);if(await p.evaluate(()=>window.__motion)!==true)throw new Error('turning it on should tell the widgets');
    await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);
    await p.evaluate(()=>{const N=window.LMNative;N.widgets=window.__keepW;N.isNative=window.__keepNat;});await tab(0);});
  await step('Live widgets: off by default, offered once a widget is on the home screen, a Settings toggle',async()=>{
    await p.evaluate(()=>{const N=window.LMNative;window.__keepW=N.widgets;window.__keepNat=N.isNative;N.isNative=true;window.__live=undefined;
      N.widgets={available:()=>true,update:async()=>{},status:async()=>({count:{steps:1},hc:true,steps:true,background:true}),requestBackground:async()=>({}),
        live:async on=>{if(on!==undefined)window.__live=on;return{on:on===undefined?false:on};},enableLive:async()=>{window.__live=true;window.__enabled=(window.__enabled||0)+1;return{on:true};}};});
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await click('.x-item','Health Connect');await W(600);
    if(!(await p.$('[data-live]')))throw new Error('no Live widgets toggle');
    const sel=()=>p.evaluate(()=>{const b=document.querySelector('[data-live] .x-seg button.on');return b&&b.textContent;});
    if(await sel()!=='Off')throw new Error('Live widgets should be off by default, shows '+await sel());
    if(await p.evaluate(()=>window.__live)===true)throw new Error('the live notification started without being asked for');
    await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);
    await tab(0);await W(900);await click('.top-pill .pill-main','Keep your widgets up to the minute');await W(600);
    if(await p.evaluate(()=>window.__enabled)!==1)throw new Error('the pill should turn live steps on (asking for notifications first)');
    if(await has('Keep your widgets up to the minute'))throw new Error('the offer should go once answered');
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await click('.x-item','Health Connect');await W(600);
    if(await sel()!=='On')throw new Error('Settings should show it on after the pill');
    await p.evaluate(()=>[...document.querySelectorAll('[data-live] .x-seg button')].find(b=>b.textContent==='Off').click());await W(500);
    if(await p.evaluate(()=>window.__live)!==false)throw new Error('turning Live widgets off should stop it: '+await p.evaluate(()=>window.__live));
    await p.evaluate(()=>[...document.querySelectorAll('[data-live] .x-seg button')].find(b=>b.textContent==='On').click());await W(500);
    if(await p.evaluate(()=>window.__enabled)!==2)throw new Error('turning it back on should go through the notification check');
    await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);
    await p.evaluate(()=>{const N=window.LMNative;N.widgets=window.__keepW;N.isNative=window.__keepNat;});await tab(0);});
  await step('A time or meal said with the food sets Eaten at and the meal',async()=>{await tab(1);
    await p.evaluate(()=>document.querySelector('.dock-add').click());await W();await expect('Log food');
    // at 8:30 PM, Dinner is picked; "for breakfast at 9" moves it to Breakfast at 9:00 AM, and the time words come out
    await p.fill('.x-sheet textarea','2 idli for breakfast at 9');await W(300);
    const on=await p.evaluate(()=>[...document.querySelectorAll('[data-sheet-meal].on')].map(e=>e.dataset.sheetMeal).join());
    if(on!=='Breakfast')throw new Error('meal should move to Breakfast, got '+on);
    await expect('9:00 AM');await expect('You said “at 9”');
    // a plain amount is not a time
    await p.fill('.x-sheet textarea','2 chapati and 1.5 katori dal');await W(300);
    if(await p.$('[data-said-time]'))throw new Error('"2 chapati" read as a time');
    // a meal tapped after the words stays
    await p.fill('.x-sheet textarea','2 idli for breakfast at 9');await W(200);await click('[data-sheet-meal]','Snack');
    if(await p.evaluate(()=>document.querySelector('[data-sheet-meal].on').dataset.sheetMeal)!=='Snack')throw new Error('a meal tapped after the words should stay');
    await click('[data-sheet-meal]','Breakfast');await click('.x-sheet-head button','Save');
    // a slow runner can take a moment to save: wait for the entry rather than a fixed time
    await p.waitForFunction(()=>(JSON.parse(localStorage.getItem('lm-diet-v1')||'[]')).some(x=>x.food==='2 idli for breakfast'),null,{timeout:5000}).catch(()=>{});
    const e=await p.evaluate(()=>{const e=JSON.parse(localStorage.getItem('lm-diet-v1')).find(x=>x.food==='2 idli for breakfast');return e&&{...e,h:new Date(e.timestamp).getHours()};});
    if(!e||e.mealType!=='Breakfast'||e.h!==9||!e.timeSet)throw new Error('saved wrong: '+JSON.stringify(e&&{f:e.food,m:e.mealType,t:e.timestamp}));
    // an amount or a workout isn't a time: "about 2 and a half chapati", "a banana 5 minutes before gym"
    const tw=await p.evaluate(()=>['about 2 and a half chapati','a banana 5 minutes before gym','tea 2 hours before','poha around 2 and a banana'].map(t=>(timeFromWords(t,{now:new Date('2026-11-09T18:00:00+05:30').getTime(),today:true})||{}).hm||'-').join());
    if(tw!=='-,-,16:00,14:00')throw new Error('times in the words: '+tw);
    // Food's box: "curd rice at 1:30 pm" goes to Lunch at 1:30 PM even with Dinner tapped before
    await click('[data-eat-meal]','Dinner');await p.fill('[data-eat-text]','curd rice at 1:30 pm');await W(300);
    await expect('Goes to Lunch at 1:30 PM');await click('[data-eat-save]','Save');await W(1200);
    const f=await p.evaluate(()=>{const f=JSON.parse(localStorage.getItem('lm-diet-v1')).find(x=>x.food==='curd rice');return f&&{...f,h:new Date(f.timestamp).getHours()};});
    if(!f||f.mealType!=='Lunch'||f.h!==13)throw new Error('box saved wrong: '+JSON.stringify(f&&{m:f.mealType,t:f.timestamp}));
  });
  await step('Log food with AI',async()=>{await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();
    // logged straight away; the macros follow when the AI answers
    await p.evaluate(()=>{window.__slowAI=true;});
    await click('.x-sheet button','Food');await p.fill('.x-sheet textarea','2 boiled eggs');await click('.x-sheet-head button','Save');await W(500);
    if(await p.$('.x-sheet textarea'))throw new Error('the sheet should close at once, not wait for the AI');
    await tab(1);await expect('2 boiled eggs');await expect('Working out macros');if(!(await p.$('.x-entry [data-glow]')))throw new Error('no glow on the meal being worked out');
    await p.evaluate(()=>{window.__slowAI=false;});await W(1500);await expect('140 kcal');
    // Marathi food words: kobi is cabbage, not cauliflower
    const mb=await p.evaluate(()=>(window.__aiBodies||[]).filter(b=>/2 boiled eggs/.test(b)&&/food nutritionist/.test(b)));
    if(!mb.length)throw new Error('meal prompt not seen');if(!mb.some(b=>/kobi \/ कोबी.*CABBAGE \(never cauliflower\)/.test(b)))throw new Error('the meal prompt should say kobi is cabbage');});
  await step('AI reply in words is handled',async()=>{await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();
    await click('.x-sheet button','Food');await p.fill('.x-sheet textarea','1 plate cabbage rice');await click('.x-sheet-head button','Save');await W(1200);
    await tab(1);await expect('420 kcal');if(!(await p.evaluate(()=>window.__jsonMode)))throw new Error('Gemini was not asked for JSON');});
  await step('Same with Claude',async()=>{await p.evaluate(()=>localStorage.setItem('lm-ai-provider','claude'));await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();
    await click('.x-sheet button','Food');await p.fill('.x-sheet textarea','2 bowls cabbage rice');await click('.x-sheet-head button','Save');await W(1200);
    await p.evaluate(()=>localStorage.setItem('lm-ai-provider','gemini'));await tab(1);await expect('2 bowls cabbage rice');
    if(!(await p.evaluate(()=>window.__jsonMode)))throw new Error('Claude was not told to reply in JSON');});
  await step('Water',async()=>{await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();await click('.x-sheet button','Water');
    // pick the drink, set the time, then one Log button (picking doesn't log on its own)
    const nDr=async()=>p.evaluate(()=>document.querySelectorAll('.x-sheet [aria-label^="Edit "]').length);const n0=await nDr();
    await click('.x-sheet button','Glass');await W(200);if(await nDr()!==n0)throw new Error('picking a drink should not log it yet');
    await click('.x-sheet button','Drank at');await W(400);
    // today can't be logged at a later time than now: scrolling 2 hours on snaps back to now, with a note
    await p.evaluate(()=>{const w=document.querySelector('.x-sheet [role=listbox][aria-label=Hour]');w.scrollTop+=2*+w.dataset.row;});await W(1200);
    await expect('later than now');let ftl=await p.evaluate(()=>document.querySelector('.x-sheet-foot').innerText);
    if(!/8:30\s*PM/i.test(ftl))throw new Error('a later time should snap back to now (8:30 PM), got '+ftl);
    const hw=await p.evaluate(()=>document.querySelector('.x-sheet [role=listbox][aria-label=Hour] [aria-selected=true]').innerText);
    if(hw!=='08')throw new Error('the hour box should scroll back to 08, shows '+hw);
    await p.evaluate(()=>[...document.querySelectorAll('.x-sheet button')].find(b=>b.innerText.trim()==='AM').click());await W(400);   // PM → AM is earlier, fine; AM → PM later than now isn't
    ftl=await p.evaluate(()=>document.querySelector('.x-sheet-foot').innerText);if(!/8:30\s*AM/i.test(ftl))throw new Error('AM should be allowed, got '+ftl);
    await click('.x-sheet button','30 min ago');await W(200);
    const ft=await p.evaluate(()=>document.querySelector('.x-sheet-foot').innerText);if(!/Save 250 ml · 8:00\s*PM/i.test(ft))throw new Error('foot should be "Save 250 ml · 8:00 PM", got '+ft);
    await click('.x-sheet-foot button','Save 250 ml');await W(600);if(await p.$('.x-sheet'))throw new Error('water sheet should close after logging');
    await p.evaluate(()=>document.querySelector('.dock-add').click());await W();await click('.x-sheet button','Water');await W(300);
    {const r=await p.evaluate(()=>[...document.querySelectorAll('.x-sheet [aria-label^="Edit 250 ml"]')].map(e=>e.getAttribute('aria-label')));if(!r.some(t=>/8:00\s*PM/i.test(t)))throw new Error('logged drink should be at 8:00 PM: '+r.join(', '));}
    // edit it: one step more and an hour earlier
    await p.click('.x-sheet [aria-label^="Edit 250 ml"]');await W();await expect('Edit this drink');
    await p.click('.x-sheet [aria-label="Edited drink: 50 ml more"]');await click('.x-sheet button','1 h ago');await click('.x-sheet button','Save');await W();
    const row=await p.evaluate(()=>[...document.querySelectorAll('.x-sheet .x-item')].map(e=>e.innerText).find(t=>/300 ml/.test(t)&&/✎/.test(t))||'');
    if(!/7:30\s*PM/i.test(row))throw new Error('edited drink should be 300 ml at 7:30 PM, got: '+row.replace(/\n/g,' '));
    await close();});
  await step('Walk',async()=>{await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();await click('.x-sheet button','Add a walk');
    await expect('Start + duration');await p.fill('.x-sheet input[inputmode=numeric]','3500');await click('[data-sheet-save]','Save');
    if(await p.$('.x-sheet'))throw new Error('walk panel did not close after saving');});
  await step('Sleep',async()=>{await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();await click('.x-sheet button','Sleep');
    await click('.x-sheet button','Good');await click('.x-sheet-foot button','Save sleep');});
  await step('Weight',async()=>{await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();await click('.x-sheet button','Weight');
    await p.fill('.x-sheet input','78.4');await click('[data-sheet-save]','Save');});
  await step('Feeling',async()=>{await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();await click('.x-sheet button','Feeling');
    await click('.x-sheet .x-chip','Gas');await close();});
  await step('Coach',async()=>{await tab(1);
    // the coach opens full screen from anywhere; it shows the loading indicator while it thinks
    await p.click('button.x-card[aria-label="Ask the coach"], button.x-card[aria-label="Open the coach’s review"]');await W(700);
    await expect('Coach');await expect('🍽️ Food');await expect('Protein was low at lunch.');await expect('Add dal at dinner.');
    await p.evaluate(()=>{window.__slowAI=true;});await p.click('[aria-label="Get a fresh review"]');await W(150);
    if(!await p.$('svg[role=progressbar]'))throw new Error('no loading indicator while the coach thinks');await expect('Reading');
    await p.evaluate(()=>{window.__slowAI=false;});await W(1500);await expect('Protein was low at lunch.');
    await p.click('[aria-label="Back"]');await W(600);await expect('Breakfast');});
  await step('Busy free AI: waits, then the lighter model',async()=>{
    if(PLAY)return;   // Gemini: the GitHub version only
    await p.evaluate(()=>{window.__busyModel='gemini-flash-latest';window.__aiCalls=[];window.__lmLogOpen('coach');});await W(800);
    await p.click('[aria-label="Get a fresh review"]');await p.waitForTimeout(7500);
    const c=await p.evaluate(()=>window.__aiCalls);await p.evaluate(()=>{window.__busyModel=null;});
    if(c.filter(u=>/gemini-flash-latest/.test(u)).length<3||!c.some(u=>/flash-lite/.test(u)))throw new Error('calls: '+c.join(' | '));
    if(await p.evaluate(()=>/Couldn’t get the coach/.test(document.body.innerText)))throw new Error('the review should have come through');
    await p.click('.dock-pill.bar [aria-label=Back]');await W();});
  await step('Free AI used up for the day: the coach switches to the lighter model',async()=>{
    if(PLAY)return;   // Gemini: the GitHub version only
    await p.evaluate(()=>{window.__usedUpModel='gemini-flash-latest';window.__aiCalls=[];window.__lmLogOpen('coach');});await W(800);
    await p.click('[aria-label="Get a fresh review"]');await p.waitForTimeout(3000);
    const c=await p.evaluate(()=>window.__aiCalls);await p.evaluate(()=>{window.__usedUpModel=null;});
    if(c.filter(u=>/gemini-flash-latest/.test(u)).length!==1||!c.some(u=>/flash-lite/.test(u)))throw new Error('calls: '+c.join(' | '));
    if(await p.evaluate(()=>/Couldn’t get the coach|used up its allowance/.test(document.body.innerText)))throw new Error('the review should have come through');
    await p.click('.dock-pill.bar [aria-label=Back]');await W();});
  await step('Free AI used by default',async()=>{const c=await p.evaluate(()=>window.__aiCalls);
    // (Play: the app's own AI; only the step that picks "your own key" goes straight to Anthropic)
    if(PLAY){if(c.some(u=>/generativelanguage/.test(u))||!c.some(u=>/ai\.test/.test(u)))throw new Error('the Play version should use its own AI: '+c.join(','));return;}
    if(!c.some(u=>/generativelanguage/.test(u)))throw new Error('AI did not go to Gemini: '+c.join(','));});
  await step('From the day Pro is paid: the GitHub version has no built-in AI, and the Play version stops saying Pro is free',async()=>{
    const t0=await p.evaluate(()=>Date.now()),al=await p.evaluate(()=>localStorage.getItem('lm-ai-allowance'));
    const look=async at=>{await p.clock.setFixedTime(new Date(at));return p.evaluate(()=>{localStorage.removeItem('lm-ai-allowance');return{on:window.LMNative.proStarted(),key:window.LMNative.hasFreeKey(),line:proLine(null)};});};
    try{
      const a=await look('2027-01-07T23:59:00+05:30'),b=await look('2027-01-08T00:00:00+05:30');
      if(a.on||!b.on)throw new Error('the day should start at midnight in India: '+JSON.stringify([a,b]));
      if(!PLAY&&(!a.key||b.key)||PLAY&&(a.key||b.key))throw new Error('the built-in key: '+JSON.stringify([a,b]));
      if(!/early access/.test(a.line)||/free|early/i.test(b.line))throw new Error('wording: '+a.line+' / '+b.line);
      if(!PLAY&&!(await p.evaluate(()=>window.LMNative.ask('hi',50,'fast').then(()=>false,e=>/add your own Gemini key/.test(e.message)))))throw new Error('without a key the AI should ask for one');
    }finally{await p.clock.setFixedTime(t0);await p.evaluate(v=>{if(v)localStorage.setItem('lm-ai-allowance',v);},al);}});
  await step('The app’s AI (Play): App Check token, install id, a tier not a model; Pro, free for now',async()=>{
    if(!PLAY){   // the GitHub version has no Pro
      await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);
      if(await p.$('[data-pro-banner]')||await p.$('[data-pro-chip]'))throw new Error('the GitHub version shows Pro');return;}
    const rq=await p.evaluate(()=>(window.__appReqs||[]).filter(r=>r.b.op==='ask'));
    if(!rq.length)throw new Error('no requests to the app’s AI');
    const r=rq[rq.length-1];
    if(r.h['x-firebase-appcheck']!=='test-app-check-token'||!/^[A-Za-z0-9-]{8,64}$/.test(r.h['x-install-id']||''))throw new Error('headers: '+JSON.stringify(r.h));
    if(r.b.body.model||!['fast','smart'].includes(r.b.tier))throw new Error('the app should send a tier and no model: '+JSON.stringify(r.b).slice(0,200));
    if(new Set(rq.map(x=>x.h['x-install-id'])).size!==1)throw new Error('the install id should stay the same');
    // Settings: the Pro banner, the Pro page with today's allowance and the early-access note
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);
    if(!(await p.$('[data-pro-banner]')))throw new Error('no Pro banner in Settings');
    await p.click('[data-pro-banner]');await W(600);
    await expect('Yash Fit Pro');await expect('Free during early access');await expect('What’s in Pro');await expect('Always free, Pro or not');
    await expect('There’s nothing to buy');await expect('bought through Google Play');
    if(!(await p.$('[data-allowance]')))throw new Error('no allowance on the Pro page');
    await expect('of 40 AI requests left');
    await p.click('[aria-label="Back to settings"]');await W(300);
    await click('.x-item','AI');await W(500);
    if(!(await p.$('[data-app-ai]')))throw new Error('Settings → AI should show the app’s AI');
    await expect('Claude by Anthropic');if(!(await p.$('[data-app-ai] [data-pro-chip]')))throw new Error('no Pro chip on the app’s AI');
    await p.click('[aria-label="Back to settings"]');await W(300);
    // allowance used up: the sheet says when it comes back, and the error doesn't blame a key
    await p.evaluate(()=>{window.__appLimit=true;window.__lmLogOpen('coach');});await W(800);
    await p.click('[aria-label="Get a fresh review"]');await W(1500);
    if(!(await p.$('[data-ai-limit]')))throw new Error('no allowance-used-up sheet');
    await expect('That’s today’s AI used');await expect('come back at midnight');
    await p.evaluate(()=>{window.__appLimit=false;});await close();
    for(let i=errors.length-1;i>=0;i--)if(/used today’s 40 AI requests/.test(errors[i]))errors.splice(i,1);   // the coach logs the refusal: expected here
    await p.click('.dock-pill.bar [aria-label=Back]',{timeout:3000}).catch(()=>{});await W();
    // Home: the Pro banner, until it's closed
    await tab(0);await W(300);
    if(!(await p.$('[data-pro-home]')))throw new Error('no Pro banner on Home');
    await p.click('[data-pro-home] [aria-label=Hide]');await W(300);
    if(await p.$('[data-pro-home]'))throw new Error('the Home Pro banner should go once closed');});
  await step('Pro (Play): the notice, 3 free meals, the plan at Google Play’s price, buying and restoring, testers, a code, and Yash’s free list',async()=>{
    if(!PLAY){if(await p.evaluate(()=>SEARCH_INDEX&&searchIndex().some(e=>e[0]==='pro-code')))throw new Error('the GitHub version should have no Pro codes in search');return;}
    const plan=async a=>{await p.evaluate(async a=>{window.__appPlan=a;await window.LMNative.appAI.status();},a);await W(400);};
    const proPage=async()=>{await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await p.click('[data-pro-banner]');await W(600);};
    const gone=async(t,why)=>{if(await has(t))throw new Error(why);};
    await p.evaluate(()=>{window.__bill={has:null,buys:0};window.__lmBillingStub={plan:async()=>{if(window.__bill.off)throw new Error('Pro isn’t on sale in Google Play yet');return{price:'₹99.00',period:'P1M',trial:window.__bill.noTrial?null:'P1W'};},
      buy:async()=>{window.__bill.buys++;if(window.__bill.cancel)throw new Error('Cancelled');window.__bill.has='tok-1';window.__appPlan={plan:'pro',why:'paid',limit:40,until:Date.parse('2026-12-09T12:00:00+05:30'),renews:true};return{token:'tok-1'};},
      purchases:async()=>({purchases:window.__bill.has?[{token:window.__bill.has}]:[]}),manage:async()=>{window.__bill.managed=true;}};});
    // before the day: a notice on Home, once, and nothing to buy yet
    await plan({paidFrom:'2027-02-01'});await tab(0);await W(300);
    if(!(await p.$('[data-pro-notice]')))throw new Error('no notice on Home');await expect('Pro becomes paid on 1 Feb 2027');
    await click('[data-pro-notice] button','OK');await W(300);if(await p.$('[data-pro-notice]'))throw new Error('the notice should go after OK');
    await proPage();await expect('Pro becomes paid on 1 Feb 2027');if(await p.$('[data-pro-buy]'))throw new Error('nothing to buy before the day');
    // a tester: no notice, theirs for good
    await plan({paidFrom:'2027-02-01',why:'tester',tag:'K7Q2'});await proPage();await expect('Yours for good');await expect('K7Q2');await gone('Pro becomes paid','a tester shouldn’t be told Pro becomes paid');
    // without Pro: the plan, with everything Google Play asks an offer to say
    await p.evaluate(()=>{window.__bill.off=true;});await plan({plan:'free',limit:3,used:1});await proPage();await W(400);
    await expect('isn’t on sale in Google Play yet');await p.evaluate(()=>{window.__bill.off=false;});await click('[data-pro-plan-err] button','Try again');await W(400);
    await expect('₹99');await gone('₹99.00','the price should be short');await expect('Try free for 7 days');await expect('It renews every month until you cancel');await expect('you pay nothing');await expect('of 3 free meals left');await expect('3 meals a day read by the AI');
    // the coach isn't even asked: the sheet says it's in Pro
    const asks=()=>p.evaluate(()=>(window.__appReqs||[]).filter(r=>r.b.op==='ask').length),n0=await asks();
    await p.evaluate(()=>window.__lmLogOpen('coach'));await W(900);
    if(await asks()!==n0)throw new Error('without Pro the coach shouldn’t be asked');
    if(await p.$('.x-sheet [data-ai-limit=pro]')){await expect('part of Pro');await expect('₹99 a month until you cancel');await click('.x-sheet button','See Pro');await W(700);if(!(await p.$('[data-pro-plan]')))throw new Error('See Pro should open the plan');}
    else if(!(await p.evaluate(()=>/✅|Coach/.test(document.body.innerText))))throw new Error('no Pro sheet for the coach');
    await p.click('.dock-pill.bar [aria-label=Back]',{timeout:3000}).catch(()=>{});await W(300);
    // a meal over the 3: kept, waiting for tomorrow, no red error; then worked out once there's Pro
    await p.evaluate(()=>{window.__appLimit=true;});await tab(1);await p.evaluate(()=>window.__lmLogOpen('Snack'));await W(600);
    await p.fill('.x-sheet textarea','1 vada pav');await click('.x-sheet .x-btn','Save');await W(1500);
    if(!(await p.$('.x-sheet [data-ai-limit=meals]')))throw new Error('no sheet for the 3 free meals');await expect('worked out by themselves tomorrow');await close();
    await tab(1);await W(300);await expect('Calories worked out tomorrow');
    const sent=await p.evaluate(()=>window.__appReqs.filter(r=>r.b.op==='ask').pop().b);if(sent.use!=='meal'||sent.tier!=='fast')throw new Error('a meal should say it is one: '+JSON.stringify(sent).slice(0,120));
    await p.evaluate(()=>{window.__appLimit=false;});
    // Google Play closed without paying: nothing said, nothing changed. Then bought: the token goes with every request
    await proPage();await W(300);await p.evaluate(()=>{window.__bill.cancel=true;});await p.click('[data-pro-buy]');await W(500);if(!(await p.$('[data-pro-plan]')))throw new Error('cancelling should leave the plan there');
    // paid, but the server can't be reached that minute: not "No internet, try again" as if the payment had failed; it's asked again on coming back
    await p.evaluate(()=>{window.__bill.cancel=false;window.__appDown=true;});await p.click('[data-pro-buy]');await W(500);await expect('You have Pro. Thank you!');
    await p.evaluate(()=>{window.__appDown=false;});if(await p.evaluate(()=>window.LMNative.appAI.allowance().at))throw new Error('the last answer should count as old after a purchase it missed');
    await p.evaluate(()=>window.LMNative.appAI.status());await W(700);
    await expect('You have Pro');await expect('renews on 9 Dec');if(await p.$('[data-pro-plan]'))throw new Error('no plan to buy once there is Pro');
    if((await p.evaluate(()=>window.__appReqs.pop().h['x-pro-token']))!=='tok-1')throw new Error('the purchase token should go to the server');
    await click('[data-pro-paid] button','Manage or cancel');if(!(await p.evaluate(()=>window.__bill.managed)))throw new Error('no way to cancel');
    await W(1500);await tab(1);await W(500);await gone('Calories worked out tomorrow','the waiting meal should be worked out once there is Pro');
    // the coach's own 3 a day used, with requests left: says reviews, not that the whole day's AI is gone
    await p.evaluate(()=>window.__lmAiLimit({type:'daily_limit',use:'coach',allowance:{plan:'pro',used:9,limit:40}}));await W(700);await expect('That’s today’s reviews used');await close();
    // ended: restore finds nothing, and the token goes
    await p.evaluate(()=>{window.__bill.has=null;});await plan({plan:'free',limit:3,used:3});await proPage();await W(300);await p.click('[data-pro-restore]');await W(500);
    await p.evaluate(()=>window.LMNative.appAI.status());if(await p.evaluate(()=>window.__appReqs.pop().h['x-pro-token']))throw new Error('an ended purchase should be forgotten');
        // a code: wrong, then right, then Yash's own
    await p.evaluate(()=>{const L=[{code:'K7Q2MNPR',name:'Tester K7Q2',kind:'tester',at:1,used:true,last:'2026-11-09',removed:false}];window.__appPlan={plan:'free',limit:3};window.__freeL=L;
      window.__lmBillingStub={plan:async()=>{throw new Error('Pro isn’t on sale in Google Play yet');},purchases:async()=>({purchases:[]})};
      window.__appOp=b=>{const list=()=>({status:200,body:{people:L.map(x=>({...x}))}}),bad={status:404,body:{error:{type:'bad_code',message:'That code doesn’t work. Check it, or ask Yash for a new link.'}}};
        if(b.op==='claim'){if(/owner/i.test(b.code))return{status:200,body:{owner:true}};if(b.code.replace('-','').toUpperCase()!=='ABCD2345')return bad;
          window.__appPlan={plan:'pro',why:'gift',limit:40};return{status:200,body:{allowance:{plan:'pro',why:'gift',used:0,limit:40,resetsAt:Date.now()+3600e3}}};}
        if(!/owner/i.test(b.owner||''))return{status:403,body:bad.body};
        const g=L.find(x=>x.code===b.code);
        if(b.do==='add'){L.unshift({code:'WXYZ2345',name:b.name,kind:'gift',at:2,used:false,last:null,removed:false});const r=list();r.body.added='WXYZ2345';return r;}
        if(b.do==='rename')g.name=b.name;if(b.do==='remove')g.removed=true;if(b.do==='restore')g.removed=false;return list();};});
    await plan({plan:'free',limit:3});await proPage();await W(300);
    await p.click('[data-pro-code]');await W(1000);if(await p.evaluate(()=>document.querySelector('[data-pro-code-box] button').getBoundingClientRect().bottom>document.querySelector('.dock-tab').getBoundingClientRect().top))throw new Error('the code box is behind the bar');await p.fill('[data-pro-code-box] input','zzzz');await click('[data-pro-code-box] button','Use it');await W(500);
    if(!(await p.$('[data-pro-code-err]')))throw new Error('a wrong code should say so');
    await p.fill('[data-pro-code-box] input','abcd-2345');await click('[data-pro-code-box] button','Use it');await W(700);await expect('Yash gave you Pro');
    if(await p.$('[data-open-free]'))throw new Error('only Yash sees the free list');
    await p.evaluate(()=>window.__lmProCode('OWNER-CODE'));await W(1000);
    if(!(await p.$('[data-free-people]')))throw new Error('Yash’s code should open the free list');await expect('Tester K7Q2');
    await p.click('[data-free-add]');await W(500);await p.fill('.x-sheet [data-free-name]','Neha');await p.click('[data-free-make]');await W(800);
    if(await p.evaluate(()=>document.querySelector('[data-free-code]')?.textContent)!=='WXYZ-2345')throw new Error('no code to send');
    await p.evaluate(()=>{window.__shared=null;Object.defineProperty(navigator,'share',{configurable:true,value:async x=>{window.__shared=x.text;}});});
    await click('[data-free-send]','Send link');const sh=await p.evaluate(()=>window.__shared);if(!/^Hi Neha/.test(sh||'')||!/\/ai\/pro\/WXYZ2345/.test(sh)||!/WXYZ-2345/.test(sh))throw new Error('the invite is off: '+sh);
    await close();await p.click('[data-free-person=K7Q2MNPR]');await W(500);await p.fill('.x-sheet [data-free-name]','Rohan');await p.click('[data-free-rename]');await W(600);
    if(await p.$('[data-free-remove-yes]'))throw new Error('removing should ask first');
    await p.click('[data-free-remove]');await W(300);await expect('Remove Rohan’s free Pro?');await click('[data-free-remove-yes]','Remove');await W(400);
    if(!(await p.evaluate(()=>window.__freeL.find(x=>x.name==='Rohan').removed)))throw new Error('not removed');
    await click('[data-free-restore]','Give it back');await W(400);if(await p.evaluate(()=>window.__freeL.find(x=>x.name==='Rohan').removed))throw new Error('not given back');await close();
    await p.click('[aria-label="Back to settings"]');await W(300);
    await p.evaluate(()=>{window.LMNative.kv.set('pro_owner',null);window.__appPlan=null;delete window.__lmBillingStub;localStorage.removeItem('lm-ai-allowance');});
    // leave the day as it was: Pro free for everyone, and without the extra meal (later steps count on the calories)
    await plan(null);await tab(1);await W(300);await click('.x-entry','vada pav');await W(500);await click('.x-sheet-foot .x-btn','Hold to delete');await W(200);await click('.x-sheet-foot .x-btn','Confirm delete');await W(1500);
    await gone('1 vada pav','the extra meal should be deleted');
    for(let i=errors.length-1;i>=0;i--)if(/3 free meals|part of Pro/.test(errors[i]))errors.splice(i,1);
    });
  await step('Colour picker',async()=>{await tab(4);await click('.x-item','Look & feel');await expect('Cloth-like scrolling');await expect('Springiness');await click('.x-btn','Make your own colour');for(const m of ['RGB','HSV','Hex'])await click('.x-seg button',m);await close();});
  await step('Update check',async()=>{await p.evaluate(()=>{window.LMNative.installSource=async()=>({installedAt:Date.parse('2026-11-01T10:00:00+05:30'),updatedAt:Date.parse('2026-11-09T01:58:00+05:30'),
      installer:'com.google.android.packageinstaller',initiator:'dev.imranr.obtainium',initiatorName:'Obtainium'});});
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-item','About & updates');
    // the Google Play build has no updater of its own: Play updates it
    if(await p.evaluate(()=>window.LMNative.store==='play')){await expect('Updates come from Google Play');if(await p.evaluate(()=>[...document.querySelectorAll('button.x-btn')].some(b=>/Download & install/.test(b.textContent))))throw new Error('the Play build must not download updates itself');
        if(!(await p.$('[data-play-listing]')))throw new Error('the Play build should open its Play Store page');
      await p.click('[aria-label="Back to settings"]');await W();return;}
    await click('.x-btn','Check for updates');await W(500);
    await expect('Last updated:');await expect('Obtainium (dev.imranr.obtainium)');await expect('Android’s installer');
    await expect('Version 99.1');await expect('Faster logging');await expect('Download & install');await expect('Previous versions');await expect('1.12');
    // the download bar's wave keeps flowing while it downloads
    await p.evaluate(()=>{window.LMNative.downloadUpdate=async()=>'native';window.LMNative.updateStatus=async()=>({state:'downloading',done:40,total:100});});
    await click('.x-btn','Download & install');await W(1200);await expect('Downloading…');
    const wave=()=>p.evaluate(()=>{const x=[...document.querySelectorAll('.x-card svg[data-flow] path')].find(e=>e.closest('.x-card').innerText.includes('Downloading'));return x&&x.getAttribute('d');});
    const w1=await wave();await W(300);const w2=await wave();if(!w1||w1===w2)throw new Error('the download wave is not moving '+String(w1).slice(0,80));
    await p.click('[aria-label="Back to settings"]');});
  await step('BMI',async()=>{await tab(3);await W(400);await expect('BMI · ');await expect('Healthy weight for your height');
    // tapped from the BMI card, the measurements sheet leads with BMI, not body fat
    await p.click('[aria-label="BMI"]');await W(500);
    const top=await p.evaluate(()=>document.querySelector('.x-sheet').innerText);
    if(/% body fat/.test(top)||!/BMI · /.test(top))throw new Error('BMI sheet should show BMI, not body fat: '+top.slice(0,160));
    await p.click('.x-sheet [aria-label="Close"]',{timeout:3000}).catch(()=>{});await p.keyboard.press('Escape').catch(()=>{});await W(500);
    await tab(0);await W(400);if(!(await p.evaluate(()=>[...document.querySelectorAll('.x-stat')].some(e=>/Weight/.test(e.textContent)&&/BMI \d/.test(e.textContent))))){
      // the weight tile shows BMI only on a day with a weigh-in
      if(await p.evaluate(()=>[...document.querySelectorAll('.x-stat')].some(e=>/Weight\d/.test(e.textContent))))throw new Error('weight tile has no BMI');}});
  await step('Body fat: only from a neck and waist the person measured, never from example numbers',async()=>{
    const page=async n=>{await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-list .x-item',n);await W(400);};
    const body=()=>p.evaluate(()=>document.body.innerText.replace(/\s+/g,' ')),man=async g=>{await page('Profile');await click('.x-seg button',g);await W(300);};
    const sheet=async(neck,waist)=>{await tab(3);await W(300);await click('.x-sec button','Edit');await W(500);const was=await p.evaluate(()=>[...document.querySelectorAll('.x-sheet .x-lab')].filter(l=>/^(Neck|Waist)/.test(l.textContent)).map(l=>l.querySelector('input').value).join());
      await p.locator('.x-sheet .x-lab',{hasText:'Neck'}).locator('input').fill(neck);await p.locator('.x-sheet .x-lab',{hasText:'Waist'}).locator('input').fill(waist);await click('.x-sheet .x-btn','Save');await W(700);return was;};
    await man('A man');await page('Body');
    if(!/Body fat — .*Waist — Neck —/i.test(await body()))throw new Error('nothing measured, so no body fat, waist or neck: '+(await body()).slice(0,200));
    await tab(3);await W(300);if(await has('% body fat')||await has('a better guide'))throw new Error('Progress shows a body fat nobody measured');
    const was=await sheet('38','86');if(was!==',')throw new Error('neck and waist should start empty: '+was);
    await expect('% body fat');await expect('Waist 33.9″');await page('Body');await expect('86.0 cm');
    if(await sheet('','')!=='38,86')throw new Error('the measured numbers should be in the sheet');if(await has('% body fat'))throw new Error('taken out again, the body fat should go');
    await man('A woman');
    // the example numbers the old setup saved: out, unless typed in since, or the first user's own
    const t=await p.evaluate(()=>{const o={neckCm:35.6,waistCm:94,heightCm:175};return [tapeOf(o),tapeOf({...o,tape:true}),tapeOf({...o,heightCm:170.2},true),tapeOf({...o,heightCm:170.2}),tapeOf({...o,waistCm:90}),tapeOf({heightCm:175})].map(x=>x?x.waist:0).join();});
    if(t!=='0,94,94,0,90,0')throw new Error('which measurements count: '+t);
    await tab(0);});
  await step('Batched step counts don’t spike stride or cadence',async()=>{
    // 15 min at 1.3 m/s and 110 steps a minute, a fix every 2 s; the phone holds the count back from 7 to 9 min
    const r=await p.evaluate(()=>{const pts=[];for(let t=0;t<=900;t+=2){const real=Math.round(t/60*110);
        pts.push([t,18.52+t*1.3/111000,73.85,560,5,(t>=420&&t<540)?Math.round(420/60*110):real]);}
      pts.forEach(q=>{q[4]=q[5];q.length=5;});
      const tr=window.__lmTrackStats(pts).trend;return{cad:tr.map(x=>x.cad).filter(x=>x!=null),st:tr.map(x=>x.stride).filter(x=>x!=null)};});
    if(Math.min(...r.cad)<95||Math.max(...r.cad)>125)throw new Error('cadence '+r.cad.join(','));
    if(Math.max(...r.st)>85||Math.min(...r.st)<60)throw new Error('stride '+r.st.join(','));});
  await step('Floors on a walk: stairs count, small ups and downs and lifts don’t',async()=>{
    // 30 min at 1.2 m/s with the air-pressure sensor's height, a fix every 4 s, 110 steps a minute
    const r=await p.evaluate(()=>{const run=(h,steps=t=>Math.round(t/60*110))=>{const pts=[];for(let t=0;t<=1800;t+=4)pts.push([t,18.52+t*1.2/111000,73.85,560+h(t),steps(t)]);const s=window.__lmTrackStats(pts,'baro');return{f:s.floors,g:s.gain};};
      const up=(t,a,b,h)=>t<a?0:t>b?h:h*(t-a)/(b-a);
      return{wobble:run(t=>1.3*Math.cos(t/40)),slope:run(t=>t/1800*20),stairs:run(t=>up(t,600,700,15.5)),back:run(t=>up(t,300,400,15.5)-up(t,900,1000,15.5)),
        lift:run(t=>up(t,600,640,30),t=>Math.round((t<600?t:t<660?600:t-60)/60*110))};});
    if(!(r.wobble.g>=9)||r.wobble.f!==0)throw new Error('small ups and downs should not be floors: '+JSON.stringify(r.wobble));
    if(r.slope.f!==0)throw new Error('a gentle slope is not floors: '+r.slope.f);
    if(r.stairs.f!==5||r.back.f!==5)throw new Error('15.5 m of stairs is 5 floors, also after coming back down: '+r.stairs.f+', '+r.back.f);
    if(r.lift.f>1)throw new Error('a 10-floor lift is not floors (smoothing may leave one): '+r.lift.f);});
  await step('Floors from GPS height: only big climbs, and coming down doesn’t take them away',async()=>{
    // 30 min, a fix every 4 s; the height drifts by a few metres, slowly
    const r=await p.evaluate(()=>{const run=h=>{const pts=[];for(let t=0;t<=1800;t+=4)pts.push([t,18.52+t*1.2/111000,73.85,560+4*Math.sin(t/50)+2*Math.sin(t/17)+h(t),Math.round(t/60*110)]);return window.__lmTrackStats(pts,'gps').floors;};
      const up=(t,a,b,h)=>t<a?0:t>b?h:h*(t-a)/(b-a);
      return{flat:run(()=>0),stairs:run(t=>up(t,600,700,9)),hill:run(t=>up(t,300,900,36)),back:run(t=>up(t,200,700,36)-up(t,1000,1500,36))};});
    if(r.flat!==0||r.stairs!==0)throw new Error('a flat walk or one small climb should be 0: '+JSON.stringify(r));
    if(r.hill<10||r.hill>15||r.back<10||r.back>15)throw new Error('36 m up is about 12, also after coming back down: '+JSON.stringify(r));});
  await step('Tabs grow out of what you tapped',async()=>{await tab(0);await W(300);await p.click('.x-card.pri.sa');await W(900);await expect('Today');
    if(await p.evaluate(()=>[...document.querySelectorAll('*')].some(e=>e.style&&e.style.viewTransitionName==='lm-hero')))throw new Error('a hero name was left behind');
    await tab(0);await W(600);});
  await step('Naps',async()=>{await tab(0);await W(300);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();
    await click('.x-sheet button','Nap');await W(300);await expect('During the day').catch(()=>{});
    await click('.x-sheet .x-chip','45 mins');await W(200);await expect('Full sleep cycle');await click('.x-sheet-foot button','Save nap');await W(600);
    await expect('45 mins nap');
    // the night's sleep keeps the nap when it's saved, and the nap shows in the sleep sheet
    await p.evaluate(()=>{const b=[...document.querySelectorAll('.x-stat')].find(e=>/Sleep/.test(e.textContent));b.click();});await W(400);
    await expect('Naps on');await expect('+ 45 mins nap =');await expect('in all');await expect('with naps');
    // each nap is listed, and tapping one opens it to change
    if(!(await p.$('[data-nap-row="0"]')))throw new Error('the sleep page should list each nap');
    await p.click('[data-nap-row="0"]');await W(500);await expect('Edit nap');await click('.x-sheet-foot button','Save nap');await W(500);
    await p.evaluate(()=>{const b=[...document.querySelectorAll('.x-stat')].find(e=>/Sleep/.test(e.textContent));b.click();});await W(400);
    await click('.x-sheet-foot button','Save sleep');await W(600);await expect('45 mins nap');});
  await step('Rest of today: what to eat next, from the coach, on Food and In & out, and in the widget',async()=>{
    const t0=await p.evaluate(()=>Date.now());await p.clock.setFixedTime(new Date('2026-11-09T17:00:00+05:30'));
    await tab(1);await W(300);await p.evaluate(()=>{window.dispatchEvent(new Event('lm-resume'));});
    for(let i=0;i<30&&!(await has('From the coach'));i++)await W(300);
    await expect('Rest of today');await expect('paneer bhurji');await expect('From the coach');
    // only meals still ahead (no second snack once one is logged), earliest first
    const rm=await p.evaluate(()=>{const F=window.__lmRodMeals,L=[{meal:'Dinner',by:'9:00 PM'},{meal:'Snack',by:'8:00 PM'},{meal:'Breakfast',by:'9:00 AM'},{meal:'Dinner',by:'10 PM'}];
      return[F(L,[{meal:'Dinner',at:1260}]).map(x=>x.meal).join(),F(L,[{meal:'Snack',at:1200},{meal:'Dinner',at:1260}]).map(x=>x.meal).join()];});
    if(rm[0]!=='Dinner'||rm[1]!=='Snack,Dinner')throw new Error('rest-of-day meals: '+rm.join(' | '));
    // meal names as the AI may write them still count
    const rm2=await p.evaluate(()=>window.__lmRodMeals([{meal:'breakfast (by 9:50 AM)',by:'9:50 AM'},{meal:'Evening snack',by:'6 PM'}],[{meal:'Breakfast',at:590},{meal:'Snack',at:1080}]).map(x=>x.meal).join());
    if(rm2!=='Breakfast,Snack')throw new Error('loosely named meals should still count: '+rm2);
    // the coach changing its mind mid-line keeps only its final pick ("plain curd... no, 1 cup low-fat curd")
    const cc=await p.evaluate(()=>{const C=window.__lmCoachClean;return[C('1 boiled egg whites + 1 cup plain curd... no, 1 cup low-fat curd, 1 banana'),C('1 cup tea, no sugar, 2 rusks'),C('1 cup black coffee — no sugar'),C('grilled fish... no salt, 1 lemon'),
      window.__lmRodMeals([{meal:'Snack',by:'4 PM',eat:'2 roti — actually, 1 katori dal'}],[{meal:'Snack',at:960}])[0].eat];});
    if(cc.join(' | ')!=='1 boiled egg white + 1 cup low-fat curd, 1 banana | 1 cup tea, no sugar, 2 rusks | 1 cup black coffee — no sugar | grilled fish, no salt, 1 lemon | 1 katori dal')throw new Error('coach text not cleaned: '+cc.join(' | '));
    if(!/–[\d,]+ kcal more|kcal over|in range/.test(await p.evaluate(()=>document.querySelector('[data-rod]').innerText)))throw new Error('rest of today should say a range, like the Fuel card');
    const n0=await p.evaluate(()=>window.__rodCalls||0);await p.click('[aria-label="Refresh suggestions"]');await W(1500);
    if(await p.evaluate(()=>window.__rodCalls||0)<=n0)throw new Error('refresh did not ask the coach again');
    // health data not allowed for the AI: ↻ asks first, and nothing goes until Allow
    await p.evaluate(()=>window.__lmTest.aiShare(false));await W(300);
    const n1=await p.evaluate(()=>window.__rodCalls||0);await p.click('[aria-label="Refresh suggestions"]');await W(1200);
    if(await p.evaluate(()=>window.__rodCalls||0)>n1)throw new Error('↻ sent health data to the AI without the say-so');
    if(!(await p.$('[data-ai-consent]')))throw new Error('↻ without the say-so should ask first');
    await click('.x-sheet .x-btn','Allow');await W(1800);
    if(await p.evaluate(()=>window.__rodCalls||0)<=n1)throw new Error('after Allow, ↻ should ask the coach');
    const snap=await p.evaluate(()=>window.__lmWidgetSnap());
    if(!snap.today.rod||!snap.today.rod.meals.length||!/paneer/.test(snap.today.rod.meals[0][2]))throw new Error('widget snapshot has no rest-of-day meals: '+JSON.stringify(snap.today.rod));
    // something changes and the coach can't be reached: the widget keeps the earlier pick for the meal still ahead
    const ahead=snap.today.rod.meals.map(m=>m[0]).join();
    await p.evaluate(()=>{window.__rodDown=1;window.__lmLogSymptom('gas');});await W(2500);
    const s2=await p.evaluate(()=>window.__lmWidgetSnap().today.rod);
    await p.evaluate(()=>{window.__rodDown=0;window.__lmLogSymptom('gas',1);});await W(300);
    if(!s2.meals.length||s2.meals.map(m=>m[0]).join()!==ahead||!/paneer/.test(s2.meals[0][2]))throw new Error('widget lost the coach’s pick when the suggestions went stale: '+JSON.stringify(s2));

    await tab(0);await W(300);await p.evaluate(()=>{const b=[...document.querySelectorAll('button')].find(e=>/Burned/.test(e.getAttribute('aria-label')||'')||/In & out/.test(e.getAttribute('aria-label')||''));b&&b.click();});await W(800);
    await p.clock.setFixedTime(new Date('2026-11-09T22:45:00+05:30'));await tab(1);await W(1200);await expect('Kitchen’s closed');
    await p.clock.setFixedTime(t0);await W(300);});
  await step('Tummy: how full, when hungry, snack and dinner timing; the sheet, Home, the widget, the setting',async()=>{
    // the rules: a snack before you get hungry, skipped only when dinner comes soon after; never two skips
    const r=await p.evaluate(()=>{const T=window.__lmTummy,d0=new Date('2026-12-13T00:00:00+05:30').getTime(),H=(h,m=0)=>d0+(h*60+m)*60000;
      const meals=[{ts:H(8,30),cal:380,fat:12,pro:14},{ts:H(13,15),cal:1050,fat:47,pro:35}],now=H(15,30),t=T.at(meals,now),mm=ms=>(ms-d0)/60000;
      const plan=(ahead,noSkip)=>T.plan({nowM:mm(now),ahead,lightM:mm(t.lightMs),hungryM:mm(t.hungryMs),pctAt:x=>T.at(meals,d0+x*60000).pct,kcalLeft:470,proLeft:30,inRange:false,bedM:23*60+30,noSkip});
      // the pace: dinner stays longer than the same meal at breakfast (slower in the evening, half pace at night), a drink
      // leaves sooner than the same kcal of food, a meal starts slowly, and a cup of tea doesn't hurry the lunch before it
      const plate=h=>[{ts:H(h),cal:650,fat:22,pro:20}],dur=h=>(T.at(plate(h),H(h)).emptyMs-H(h))/60000;
      const tea=T.at([{ts:H(20),cal:150,fat:5,pro:5,liq:1}],H(20)),food=T.at([{ts:H(20),cal:150,fat:5,pro:5}],H(20));
      const lunchTea=T.at([...meals,{ts:H(14),cal:90,fat:3,pro:3,liq:1}],now).emptyMs-T.at(meals,now).emptyMs;
      return{t:[t.pct,t.level,t.slots],late:plan([{meal:'Snack',at:1080},{meal:'Dinner',at:1320}]),soon:plan([{meal:'Snack',at:1020},{meal:'Dinner',at:1170}]),
        no:plan([{meal:'Snack',at:1020},{meal:'Dinner',at:1170}],true),empty:T.at([],now).level,
        morn:dur(8),eve:dur(20),night:dur(23),tea:tea.emptyMs-H(20),food:food.emptyMs-H(20),lunchTea,
        start:100-T.at(plate(8),H(8,15)).pct,later:T.at(plate(8),H(9)).pct-T.at(plate(8),H(9,15)).pct,tail:T.at(plate(8),H(10,30)).pct-T.at(plate(8),H(10,45)).pct,
        chai:[0,10,20].map(m=>T.at([{ts:H(8),cal:150,fat:5,pro:5,liq:1}],H(8,m)).kcalAt(H(8,m)))};});
    if(r.t[0]<64||r.t[0]>80||r.t[1]!=='Full'||r.t[2]!==4)throw new Error('a 1,050 kcal lunch 2 hrs 15 mins ago should be about 71% full: '+r.t);
    if(!(r.eve>=r.morn*1.4)||!(r.night>r.eve))throw new Error('a dinner should stay longer than the same breakfast, and later at night longer still: '+[r.morn,r.eve,r.night].map(Math.round));
    if(!(r.tea<r.food*0.7))throw new Error('a drink should leave sooner than the same kcal of food at night: '+[r.tea,r.food].map(x=>Math.round(x/60000)));
    if(!(r.start<r.later)||!(r.tail<r.later))throw new Error('solid food: a slow start, the most in the middle, then trailing off (a curve): '+[r.start,r.later,r.tail]);
    if(!(r.chai[0]-r.chai[1]>r.chai[1]-r.chai[2]))throw new Error('a drink drops quickly, then slows: '+r.chai.map(Math.round));
    if(!(r.lunchTea>=0))throw new Error('tea after lunch adds a little, it doesn’t empty the lunch sooner: '+Math.round(r.lunchTea/60000));
    if(!r.late.Snack||r.late.Snack.skip||r.late.Snack.at!==1080||!r.late.Dinner.light||!(r.late.Snack.kcal<=300))throw new Error('dinner at 10: snack at 6, before hungry, and a light dinner: '+JSON.stringify(r.late));
    if(!r.soon.Snack||!r.soon.Snack.skip)throw new Error('dinner at 7:30, soon after getting hungry: skip the snack: '+JSON.stringify(r.soon));
    if(r.no.Snack&&r.no.Snack.skip)throw new Error('no skip when skipping isn’t allowed');
    if(r.empty!=='Empty')throw new Error('nothing eaten should be Empty');
    // in the app (sample lunch 620 kcal at 1:40 PM, now 5 PM)
    const t0=await p.evaluate(()=>Date.now());await p.clock.setFixedTime(new Date('2026-11-09T17:00:00+05:30'));
    try{
    await tab(1);await W(600);
    const rod=await p.evaluate(()=>document.querySelector('[data-rod]')?.innerText||'');
    if(!/Tummy · /.test(rod)||!/hungry/i.test(rod))throw new Error('Rest of today should show Tummy: '+rod.slice(0,200));
    await p.click('[data-tummy-gauge]');await W(700);await expect('Feel different?');await expect('a full plate');
    await p.click('[data-tummy-feel="hungry"]');await W(500);await expect('Tummy is learning your pace');await W(1500);   // saved a moment later
    const k=await p.evaluate(()=>JSON.parse(localStorage.getItem('lm-prefs-v1')||'{}').tummy||{});if(!(k.k>1))throw new Error('“Hungry” should make Tummy empty faster: '+JSON.stringify(k));
    await close();
    const snap=await p.evaluate(()=>window.__lmWidgetSnap().today.tummy);
    if(!snap||!snap.on||!(snap.left>0)||!(snap.rate>0)||!snap.hungry)throw new Error('widget snapshot has no Tummy: '+JSON.stringify(snap));
    if(!Array.isArray(snap.curve)||snap.curve[0]!==snap.left||snap.curve.some((v,i)=>i&&v>snap.curve[i-1])||snap.curve[snap.curve.length-1]!==0)
      throw new Error('the widget’s Tummy curve should run down from the last meal to empty: '+JSON.stringify(snap.curve));
    await tab(0);await W(500);if(!(await p.$('[data-fuel-tummy]')))throw new Error('Home’s Fuel card should have the Tummy row');
    // Settings → Goals: off hides it everywhere, on brings it back (and the pace can be reset)
    const goals=async()=>{await tab(4);if(await p.$('[aria-label="Back to settings"]')){await p.click('[aria-label="Back to settings"]');await W();}await click('.x-item','Goals');await W(400);};
    await goals();await expect('Reset Tummy’s pace');
    await p.click('[data-tummy-setting]');await W(400);await tab(1);await W(500);
    if(await p.evaluate(()=>/Tummy · /.test(document.querySelector('[data-rod]')?.innerText||'')))throw new Error('Tummy off should hide it');
    if((await p.evaluate(()=>window.__lmWidgetSnap().today.tummy)).on)throw new Error('the widget should know Tummy is off');
    await goals();await p.click('[data-tummy-setting]');await W(300);
    await click('.x-btn','Reset Tummy’s pace');await W(1800);
    if((await p.evaluate(()=>(JSON.parse(localStorage.getItem('lm-prefs-v1')||'{}').tummy||{}).k))!==1)throw new Error('reset should bring the pace back');
    await p.click('[aria-label="Back to settings"]');await W();
    }finally{await p.clock.setFixedTime(t0);await W(300);}});
  await step('Caffeine: the sums, cups, machines, typing and mic, usuals, the limit, Tummy and Food',async()=>{
    // the sums, on their own
    const r=await p.evaluate(()=>{const C=window.__lmCaf,now=new Date('2026-11-09T13:05:00+05:30').getTime(),o={now,today:true,mine:[{name:'Office coffee',c:{d:'filter',sz:'s',st:'s',sw:'jaggery',tsp:1}}]},H=h=>now+h*3600000;
      const rd=t=>{const x=C.read(t,o);return[x.c.nm||x.c.d,x.c.n,x.c.sz,x.c.st,x.c.sw,x.hm,x.sure].join();};
      return{said:rd('two small strong filter coffees with jaggery at 11'),mach:C.read('strong cappuccino from nescafe premio',o).c.m,mine:rd('office coffee'),odd:C.read('coconut coffee',o).sure,sugar:rd('coffee without sugar'),
        mg:[{d:'cup',sz:'r',st:'r',n:1},{d:'cup',sz:'s',st:'r',n:1},{d:'cup',sz:'r',st:'s',n:1},{d:'cappuccino',sz:'l',st:'r',n:2}].map(c=>C.calc(c).mg).join(),black:C.calc({d:'black',n:1}).kcal,
        food:['poha and 2 cups of chai','tea biscuits','coffee cake','2 chapati, dal','idli, 1 filter coffee','1 cup no sugar tea','bina cheeni ki chai','poha, no tea','2 tea spoons honey','500 ml coke'].map(food=>C.mg({food})).join(),
        named:C.named({food:'1 plate upma 1 cup coffee without sugar, 2 masala chai and tea biscuits',mealType:'Breakfast'}).map(x=>x.name+x.n+'='+x.mg).join()+'/'+[{food:'2 chai',mealType:'Snack',skip:true},{food:'Filter coffee',mealType:'Coffee',caf:{mg:100}},{food:'dal rice'}].map(e=>C.named(e).length).join(),
        plain:[rd('bina cheeni chai'),rd('sugar free chai').replace(/,\w+$/,'')].join(' '),
        lim:[{kg:62,age:30},{kg:45,age:30},{kg:50,age:15},{kg:80,preg:true},{kg:80,own:400},{}].map(x=>C.limit(x).day).join(),once:C.limit({kg:62}).once,
        half:Math.round(C.level([{ts:H(0),mg:100}],H(5))),none:C.level([{ts:H(1),mg:100}],H(0)),
        us:C.usuals([1,2,3,4].map(i=>({ts:H(-24*i),c:{d:'cappuccino'}})).concat([1,2].map(i=>({ts:H(-24*i-5),c:{d:'chai'}})),[{ts:H(-30),c:{d:'latte'}}]),now).map(u=>u.c.d+u.n).join(),
        bad:C.machines.flatMap(m=>m[2]).filter(i=>!C.drinks.some(d=>d.id===i)).join()};});
    const want={said:'filter,2,s,s,jaggery,11:00,true',mach:'premio',mine:'Office coffee,1,s,s,jaggery,,true',odd:false,sugar:'cup,1,r,r,none,,true',mg:'60,40,90,126',black:0,food:'90,0,0,0,100,45,45,0,0,35',named:'Coffee1=60,2 × Masala chai2=90/0,0,0',plain:'chai,1,r,r,none,,true chai,1,r,r,none,',lim:'300,255,150,200,400,300',once:185,half:50,none:0,us:'cappuccino4,chai2',bad:''};
    for(const k in want)if(r[k]!==want[k])throw new Error(`${k}: got ${r[k]}, want ${want[k]}`);
    const diet=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('lm-diet-v1')||'[]').filter(e=>e.caf));
    const t0=await p.evaluate(()=>Date.now());await p.clock.setFixedTime(new Date('2026-11-09T13:05:00+05:30'));
    const openLog=async()=>{await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();await click('.x-sheet .x-card','Coffee');await W(400);};
    try{
      // Home: one tap adds a cup; the card opens the day
      await tab(0);await p.click('[data-caf-add="r"]');await W(1500);
      let l=await diet();if(l.length!==1||l[0].caf.mg!==60||l[0].mealType!=='Coffee'||!(l[0].calories>0))throw new Error('+ Cup should log 60 mg with its milk: '+JSON.stringify(l));
      if(!/60\s*of 300 mg/.test(await p.$eval('[data-caf-card]',e=>e.innerText)))throw new Error('the card should show 60 of 300 mg');
      // a machine's drink, strong; the machine is remembered
      await openLog();await p.click('[data-caf-more-open]');await W();await click('[data-caf-mach]','Nescafé Premio');
      if(await p.$$eval('[data-caf-drink]',e=>e.length)!==19)throw new Error('the Nescafé Premio should list 19 drinks');
      await p.fill('[aria-label="Search coffees"]','flat');await W();if(await p.$$eval('[data-caf-drink]',e=>e.map(x=>x.dataset.cafDrink).join())!=='flatwhite')throw new Error('search should find flat white');
      await p.fill('[aria-label="Search coffees"]','');await W();await p.click('[data-caf-drink="cappuccino"]');await W();await click('.x-sheet .x-seg button','Strong');await W();
      if(!/\+95 mg/.test(await p.$eval('[data-caf-total]',e=>e.innerText)))throw new Error('a strong cappuccino should be 95 mg');
      await click('[data-sheet-save]','Log');await W(1500);l=await diet();if(l.length!==2||l[1].caf.m!=='premio')throw new Error('the cappuccino was not logged with its machine');
      // typed: filled in on the phone, no AI; saved as your own drink
      const calls=await p.evaluate(()=>window.__aiCalls.length);
      await openLog();await p.fill('[data-caf-text]','two small strong filter coffees with jaggery at 11');await p.click('[data-caf-read]');await W(400);
      if(await p.$eval('[data-caf-n]',e=>e.textContent)!=='2')throw new Error('two cups should be filled in');await expect('11:00 AM');
      if(await p.evaluate(()=>window.__aiCalls.length)!==calls)throw new Error('a plain coffee should not need the AI');
      if(!/over your 300 mg/.test(await p.$eval('[data-caf-notes]',e=>e.innerText)))throw new Error('355 mg should say it is over the limit');
      await p.click('[data-caf-keep]');await W();await p.fill('[data-caf-name]','Office coffee');await p.click('[data-caf-name-save]');await W();await expect('Saved as');
      await p.click('.x-sheet [aria-label=Close]');await W(500);
      // an unusual one: the AI works it out
      await openLog();if(!(await p.$('[data-caf-usual="nm:office coffee"]')))throw new Error('your own drink should be in your usuals');
      await p.fill('[data-caf-text]','bulletproof coffee with butter');await p.click('[data-caf-read]');await W(900);
      if(!/Bulletproof coffee/.test(await p.$eval('[data-caf-picked]',e=>e.innerText)))throw new Error('the AI’s drink should be filled in');
      await click('[data-sheet-save]','Log');await W(1500);l=await diet();if(l.length!==3||l[2].caf.mg!==95||l[2].calories!==230)throw new Error('the AI’s amounts were not kept: '+JSON.stringify(l[2]));
      // said: the 🎤 fills it in by itself when it's done
      await p.evaluate(()=>{window.LMNative.speech={available:async()=>true,listen:async()=>'',live:async on=>{let last='';window.__vo={...on,partial:t=>{last=t;on.partial(t);}};
        return{stop:()=>setTimeout(()=>on.end({text:last}),30),cancel:()=>setTimeout(()=>on.end({text:'',cancelled:true}),30)};}};window.__lmSpeechOn(true);});
      await openLog();await p.click('[data-speak="caf"]');await W();await p.evaluate(()=>window.__vo.partial('3 strong chai at 10 am'));await W();await p.click('[data-voice-stop]');await W(500);
      if(await p.$eval('[data-caf-n]',e=>e.textContent)!=='3'||!(await has('10:00 AM')))throw new Error('what was said should fill in by itself');
      await p.evaluate(()=>{delete window.LMNative.speech.live;window.__lmSpeechOn(false);});await close();
      // the day; editing and deleting; the limit
      await p.click('[data-caf-card]>button');await W(500);if(await p.$$eval('[data-caf-row]',e=>e.length)!==3)throw new Error('the day should list 3 coffees');await expect('Still in your body');await expect('left at bedtime');
      await click('[data-caf-row]','Bulletproof');await W(500);await expect('Edit coffee');await click('.x-sheet-foot .x-btn','Hold to delete');await W(200);await click('.x-sheet-foot .x-btn','Confirm delete');await W(1500);
      if((await diet()).length!==2)throw new Error('the coffee was not deleted');
      await p.click('[data-caf-card]>button');await W(500);await p.click('[data-caf-limit-open]');await W(500);await p.click('[data-caf-tog="jit"]');await W();
      if(await p.$eval('[data-caf-limit-n]',e=>e.textContent)!=='200 mg')throw new Error('jittery should make it 200 mg');
      if(!!(await p.$('[data-caf-tog="preg"]'))!==!PLAY)throw new Error('pregnancy is asked on GitHub only');
      await p.click('[data-caf-tog="jit"]');await W();await close();
      // in Tummy and in Food, and never as a meal
      await tab(1);await W(500);if(!/Coffee & tea[\s\S]*155 mg/.test(await p.$eval('[data-coffee-food]',e=>e.innerText)))throw new Error('Food should list the coffees');
      // a drink named in a meal is listed there too, with its meal; the meal keeps its calories. On past days as well
      const cof=()=>p.$eval('[data-coffee-food]',e=>e.innerText),eaten=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('lm-diet-v1')).filter(e=>e.mealType!=='Coffee').length);
      if(await p.$('[data-caf-inmeal]'))throw new Error('no meal names a drink yet');const meals=await eaten();
      await p.evaluate(()=>window.__lmLogOpen('food-say',{kind:'food-say',text:'idli and 1 masala chai',meal:'Breakfast'}));await W(600);await click('.x-sheet .x-btn','Save');await W(1800);await tab(1);await W(400);
      if(await eaten()!==meals+1)throw new Error('the meal with a chai was not saved');
      {const t=await cof();if(!/3 cups · ≈200 mg caffeine/.test(t)||!/Masala chai\s*≈45 mg caffeine\s*\S*\s*In your breakfast/.test(t)||!/stay in the meal/.test(t))throw new Error('Food should list the chai in breakfast: '+t);}
      await click('.x-seg button','History');await W(300);await click('.x-seg button','Every day');await W(500);
      if(!/Coffee & tea\s*3 cups · ≈200 mg/.test(await p.$eval('section[aria-label="Coffee"]',e=>e.innerText)))throw new Error('the day in History should list it too');
      await click('.x-seg button','Today');await W(400);
      await p.click('[data-caf-inmeal]');await W(500);if(!(await has('idli and 1 masala chai'))&&!/idli and 1 masala chai/.test(await p.$$eval('.x-sheet textarea',l=>l.map(x=>x.value).join())))throw new Error('tapping it should open its meal');
      await click('.x-sheet-foot .x-btn','Hold to delete');await W(200);await click('.x-sheet-foot .x-btn','Confirm delete');await W(1500);
      if(await eaten()!==meals||await p.$('[data-caf-inmeal]'))throw new Error('deleting the meal should take its chai away');
      await p.click('[data-tummy-gauge]');await W(600);{const l=await p.$eval('[data-tummy-coffee]',e=>e.innerText);if((l.match(/You had .+ at \d+:\d\d [AP]M/g)||[]).length!==2||!/kcal/.test(l))throw new Error('Tummy should say which coffees you had, and when: '+l);}
      if(await p.$$eval('[data-tummy-cup]',e=>e.length)!==2)throw new Error('Tummy’s day should mark 2 coffees');await close();
    }finally{
      // leave the day as it was
      await close();
      for(let i=0;i<4&&(await diet()).length;i++){await tab(1);await W(300);const id=await p.$('[data-coffee-food] .x-entry');if(!id)break;await id.click();await W(400);await click('.x-sheet-foot .x-btn','Hold to delete');await W(200);await click('.x-sheet-foot .x-btn','Confirm delete');await W(1500);}
      await p.clock.setFixedTime(t0);await W(300);}
    if((await diet()).length)throw new Error('coffees left behind');});
  await step('Injury: where, side, how, walking; walk training goes easy',async()=>{
    await p.evaluate(()=>window.__lmLogSymptom('injury'));await W(400);
    await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W(600);await click('.x-sheet button','Feeling');await W(600);
    await p.evaluate(()=>[...document.querySelectorAll('.x-sheet button')].find(e=>/Injury \/ hurt/.test(e.innerText)&&/details|▾|▴/.test(e.innerText)).click());await W(500);
    for(const c of ['Knee','Left','Fell','Walking with a limp','Moderate'])await click('.x-sheet .x-chip',c);await W(300);
    await expect('left knee · fell · walking with a limp');await expect('Walk training goes easy');
    await click('.x-sheet .x-chip','Can’t walk on it');await W(300);await expect('get it checked by a doctor');
    await close();
    const pl=await p.evaluate(()=>window.__lmTrainPlan({slot:'morning',indoor:false,ateMin:null,base:{cad:108,kmh:5.2,stride:0.75,min:30},prog:{reps:4,jogSec:90},hurt:{walk:'limp',parts:['knee']}}));
    if(pl.mode!=='easy'||pl.canJog||pl.blocks.some(b=>b.jog||b.kmhMin||b.cadMin))throw new Error('hurt: walk training should be easy only: '+JSON.stringify(pl).slice(0,300));
    await p.evaluate(()=>window.__lmLogSymptom('injury',true));await W(300);
    // the newest entry about walking decides; 5 days, longer if you say it still hurts, over once you say it's fine
    const r=await p.evaluate(()=>{const L={'2026-12-07':[{id:'injury',ts:1,parts:['knee'],walk:'limp'}]},e=L['2026-12-07'][0];
      return[!!walkHurt(L,'2026-12-11'),!walkHurt(L,'2026-12-12'),!walkHurt({...L,'2026-12-10':[{id:'injury',ts:2,walk:'ok'}]},'2026-12-11'),
        !!walkHurt({...L,'2026-12-10':[{id:'injury',ts:2,parts:['arm']}]},'2026-12-11'),!!walkHurt({'2026-12-07':[{...e,still:'2026-12-11'}]},'2026-12-15'),
        !walkHurt({'2026-12-07':[{...e,healed:'2026-12-10'}]},'2026-12-11')];});
    if(r.some(x=>!x))throw new Error('walkHurt rules: '+r);});
  await step('Walk training: plans and cues',async()=>{
    const r=await p.evaluate(()=>{const P=window.__lmTrainPlan,N=window.__lmTrainNow,base={cad:108,kmh:5.2,stride:0.75,min:30};
      const jog=P({slot:'morning',indoor:false,ateMin:null,base,prog:{reps:4,jogSec:90}});
      const ate=P({slot:'dinner',indoor:false,ateMin:30,base,prog:{reps:4,jogSec:90}});
      const ind=P({slot:'lunch',indoor:true,ateMin:200,base});
      const race=P({slot:'morning',indoor:false,ateMin:null,base,phase:'build',race:{name:'R',date:'2026-11-29',km:21.1,timed:true,cutoffMin:210,how:'walk'}});
      const eve=P({slot:'morning',indoor:false,base,phase:'eve',race:{date:'2026-11-10',km:21.1}});
      const co=P({slot:'morning',indoor:false,ateMin:null,base,coach:{min:40,kmh:5.8,cadence:112,stride_cm:85,jogs:{count:3,min:2}}});
      const coM=P({slot:'morning',indoor:false,ateMin:null,base,coach:{min:30,kmh:5.6,cadence:110,jogs:{count:2,m:400}}});
      const coAte=P({slot:'dinner',indoor:false,ateMin:20,base,coach:{min:25,kmh:5.4,cadence:108,jogs:{count:2,min:1}}});
      window.__co={mode:co.mode,jogs:co.blocks.filter(b=>b.jog).length,jogSay:co.blocks.find(b=>b.jog).say,brisk:co.blocks.find(b=>b.kind==='brisk'),
        mSay:coM.blocks.find(b=>b.jog).label+' / '+coM.blocks.find(b=>b.jog).say,ateJog:coAte.blocks.some(b=>b.jog),ateWhy:coAte.why,allSay:co.blocks.every(b=>b.say)};
      const jb=jog.blocks.find(b=>b.jog);
      return{jog:jog.mode,jogN:jog.blocks.filter(b=>b.jog).length,jogLen:jog.blocks[jog.blocks.indexOf(jb)+1].from-jb.from,
        ate:ate.mode,ateJog:ate.blocks.some(b=>b.jog),ind:ind.mode,indStride:ind.blocks.some(b=>b.strideMin||b.kmhMin),
        race:race.mode,raceK:(race.blocks.find(b=>b.kind==='race')||{}).kmhMin,eve:eve.mode,
        cueJog:N(jog,jb.from+20,{cad:110,kmh:5}).cue,cueFaster:N(ind,ind.blocks.find(b=>b.kind==='push').from+30,{cad:100,kmh:4}).cue,
        cueGood:N(ind,ind.blocks.find(b=>b.kind==='push').from+30,{cad:120,kmh:5}).cue,
        cueLonger:N({blocks:[{from:0,kind:'brisk',label:'Walk: race rhythm',cadMin:116,kmhMin:5.5}]},60,{cad:121,kmh:4.3}).cue,cueEasy:N(eve,100,{cad:125,kmh:6}).cue};});
    const co=await p.evaluate(()=>window.__co);
    if(co.mode!=='coach'||co.jogs!==3||!/Start jogging for 2 minutes/.test(co.jogSay)||co.brisk.kmhMin!==5.8||co.brisk.cadMin!==112||co.brisk.strideMin!==0.85||!co.allSay)throw new Error('coach plan: '+JSON.stringify(co));
    if(!/400 m/.test(co.mSay)||!/Jog 400 metres/.test(co.mSay))throw new Error('distance jogs: '+co.mSay);
    if(co.ateJog||!/You ate 20 mins ago: fast walking, no jogs\. Jogs are fine 1 hr 30 mins after a meal/.test(co.ateWhy))throw new Error('after a meal the coach’s jogs become brisk walking: '+co.ateWhy);
    const want={jog:'jog',jogN:4,jogLen:90,ate:'pace',ateJog:false,ind:'pace',indStride:false,race:'race',eve:'easy',cueJog:'jog',cueFaster:'faster',cueGood:'good',cueLonger:'longer',cueEasy:'easy'};
    for(const[k,v]of Object.entries(want))if(r[k]!==v)throw new Error(`${k}: ${r[k]} (want ${v}) `+JSON.stringify(r));
    if(!(r.raceK>=6.4&&r.raceK<=6.6))throw new Error('race pace for a 3 h 30 min cutoff over 21.1 km (with a margin) should be ~6.5 km/h: '+r.raceK);
    // eating and jogs: the wait follows the meal's size (light 45 mins, a meal 1 hr 30 mins, big or oily 2 hrs; chai doesn't count);
    // a meal logged mid-walk turns the jogs still to come into fast walking from now; every plan ends with “stop and save”
    const mw=await p.evaluate(()=>{const J=window.__lmJogWait,P=window.__lmTrainPlan,A=window.__lmTrainAfterMeal,N=window.__lmTrainNow,now=Date.parse('2026-11-09T14:00:00+05:30'),ago=m=>now-m*60000,base={cad:108,kmh:5.2,stride:0.75,min:30};
      const light=J([{ts:ago(50),cal:180,fat:5,type:'Snack'}],now),meal=J([{ts:ago(50),cal:450,fat:12,type:'Lunch'},{ts:ago(45),cal:80,fat:2,type:'Lunch'}],now),
        big=J([{ts:ago(100),cal:750,fat:30,type:'Lunch'}],now),chai=J([{ts:ago(10),cal:70,fat:2,type:'Snack'}],now),unk=J([{ts:ago(60),cal:null,fat:null,type:'Lunch'}],now),
        two=J([{ts:ago(130),cal:800,fat:20,type:'Lunch'},{ts:ago(20),cal:150,fat:4,type:'Snack'}],now);
      const jb={...base,jogShare:0.5},bigPlan=P({slot:'lunch',indoor:false,ateMin:big.min,meal:big,base:jb,prog:{reps:3,jogSec:60}}),lightPlan=P({slot:'lunch',indoor:false,ateMin:light.min,meal:light,base:jb,prog:{reps:3,jogSec:60}});
      const jog=P({slot:'morning',indoor:false,ateMin:null,base,prog:{reps:4,jogSec:90}}),js=jog.blocks.filter(b=>b.jog),cool=jog.blocks.find(b=>b.kind==='cool');
      const mid=A(jog,js[1].from+30,{min:10,wait:90,size:'meal',type:'Breakfast'}),before=A(jog,60,{min:0,wait:90,size:'meal',type:'Lunch'}),after=A(jog,cool.from+10,{min:0,wait:90,size:'meal'});
      const nb=mid&&mid.blocks.find(b=>b.label==='Fast walk: no jogs after eating'),end=jog.blocks.filter(b=>b.kind==='done');
      return{light:[light.size,light.wait],meal:[meal.size,meal.wait,meal.min],big:[big.size,big.wait],chai,unk:[unk.size,unk.wait],two:[two.size,two.type,two.min],
        bigJog:bigPlan.blocks.some(b=>b.jog),bigWhy:bigPlan.why,lightJog:lightPlan.blocks.some(b=>b.jog),
        midJogs:mid&&mid.blocks.filter(b=>b.jog).length,midSay:nb&&nb.say,midAt:nb&&nb.from,midCool:mid&&(mid.blocks.find(b=>b.kind==='cool')||{}).from===cool.from,midNote:mid&&mid.note,midAte:!!(mid&&mid.ateSwap),
        beforeJogs:before&&before.blocks.filter(b=>b.jog).length,after,end:end.map(b=>b.from-cool.from),allEnd:[P({slot:'lunch',indoor:true,ateMin:null,base}),P({slot:'morning',indoor:false,base,health:{gentle:true}}),
          P({slot:'morning',indoor:false,base,hurt:{walk:'limp',parts:['knee']}})].every(x=>x.blocks[x.blocks.length-1].kind==='done'),done:N(jog,end[0].from+5,{cad:110,kmh:5})};});
    const okMW=mw.light.join()==='light,45'&&mw.meal.join()==='meal,90,45'&&mw.big.join()==='big,120'&&mw.chai===null&&mw.unk.join()==='meal,90'&&mw.two.join()==='light,Snack,20'
      &&!mw.bigJog&&/^You had a big lunch 1 hr 40 mins ago: fast walking, no jogs\. Jogs are fine 2 hrs after a big or oily meal\.$/.test(mw.bigWhy)&&mw.lightJog
      &&mw.midJogs===2&&/^Walk now\. You’ve had breakfast, so no more jogs on this walk\. Fast walking for /.test(mw.midSay)&&mw.midCool&&mw.midAte&&/^Breakfast logged \(eaten 10 mins ago\)/.test(mw.midNote)
      &&mw.beforeJogs===0&&mw.after===null&&mw.end.join()==='180,480'&&mw.allEnd&&mw.done.done&&/stop and save/.test(mw.done.msg);
    if(!okMW)throw new Error('eating and jogs, plan end: '+JSON.stringify(mw));
    // which meal by the time: the clock, the same every day (5:28 PM is the evening snack, whenever you woke)
    const ma=await p.evaluate(()=>{const M=window.__lmMealAt,h=(x,y)=>x*60+y;return[h(7,0),h(11,29),h(11,30),h(15,59),h(16,0),h(17,28),h(19,29),h(19,30),h(23,0),h(1,0)].map(M).join();});
    if(ma!=='Breakfast,Breakfast,Lunch,Lunch,Snack,Snack,Snack,Dinner,Dinner,Snack')throw new Error('meal by the time: '+ma);
    // races near you: which start soon (2 hrs 30 mins ahead to 20 mins ago); a start time not found counts as 6 AM
    const rs=await p.evaluate(()=>{const S=window.__lmRacesSoon,at=t=>Date.parse('2026-11-08T'+t+':00+05:30'),nm=l=>l.map(x=>x.race.name+':'+x.events.map(e=>e.km).join('/')).join();
      const list=[{name:'Thane Half',date:'2026-11-08',city:'Thane',events:[{label:'Half Marathon',km:21.1,start:'06:00'},{label:'10K',km:10,start:'07:30'}]},
        {name:'Other day',date:'2026-11-15',city:'Thane',events:[{label:'5K',km:5,start:'06:30'}]},{name:'No time',date:'2026-11-08',city:'Thane',events:[]}];
      return{early:nm(S(list,at('03:00'))),a:nm(S(list,at('05:00'))),b:nm(S(list,at('07:45'))),late:nm(S(list,at('08:00')))};});
    if(rs.early!==''||rs.a!=='Thane Half:21.1/10,No time:'||rs.b!=='Thane Half:10'||rs.late!=='')throw new Error('races starting soon: '+JSON.stringify(rs));
    // switch it on, start a walk: the plan goes to the recorder and the card shows the block and the cue
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-item','Walk training');await W(300);
    await click('.x-seg button','On');await W(300);await expect('The buzzes');await expect('Jogs next time: 3 ×');
    // choose the voice's accent from the phone's voices, hear one, use it: the plan carries it to the recorder
    await p.evaluate(()=>{const w=window.LMNative.walk;w.voices=async()=>({voices:[{name:'en-in-x-ena-local',country:'India',network:false},{name:'en-in-x-ena-network',country:'India',network:true},{name:'en-in-x-enb-local',country:'India',network:false},{name:'en-gb-x-gba-local',country:'United Kingdom',network:false},{name:'en-au-x-aua-network',country:'Australia',network:true}]});
      w.sayTest=async(v)=>{window.__said=v;};});
    await click('.x-sheet button, button','Accent:');await W(300);await expect('United Kingdom');if(await has('Needs internet')||await has('Australia'))throw new Error('only offline voices should be listed');
    await p.click('[aria-label="Hear India 2"]');await W(200);if(await p.evaluate(()=>window.__said)!=='en-in-x-enb-local')throw new Error('Hear should speak in that voice');
    await p.evaluate(()=>{const b=[...document.querySelectorAll('.x-item')].filter(e=>/Voice 2/.test(e.innerText))[0];[...b.querySelectorAll('button')].find(x=>x.innerText==='Use').click();});await W(300);await expect('Voice 2 ✓');
    await p.click('[aria-label="Back to settings"]');await W();
    await tab(0);await p.click('[aria-label="Steps and walks"]');await W(400);await click('[data-startbox] [role=tab]','Walk');await W(200);await click('.x-btn','Start a walk');await W(600);
    // around dinner time, dinner not logged and jogs in the plan: “Had dinner?” first; “just now” → fast walking, no jogs
    const askedMeal=await has('Had dinner?');
    if(askedMeal){await expect('Jogs wait 1 hr 30 mins');await click('.x-sheet button','Yes, just now');}
    await W(askedMeal?4800:4200);
    const pl=await p.evaluate(()=>window.__trainPlan);if(!pl||!pl.blocks||pl.blocks.length<4)throw new Error('no training plan sent to the recorder');
    if(askedMeal&&(pl.blocks.some(b=>b.jog)||!/^You had dinner just now/.test(pl.why)))throw new Error('after “Had dinner? Yes, just now” the walk should have no jogs: '+pl.why);
    if(pl.blocks[pl.blocks.length-1].kind!=='done')throw new Error('the plan should end with “stop and save”');
    if(pl.voiceName!=='en-in-x-enb-local')throw new Error('the chosen voice should go to the recorder: '+pl.voiceName);
    if(!(await p.$('[data-train]')))throw new Error('no training card on the walk screen');await expect('Training ·');
    if(!(await p.$('[data-train-end]')))throw new Error('the training card should show the suggested end (or that the plan is done)');
    // with training, a number turns amber at or above the block's aim (not your average); one it doesn't aim for stays green
    const la=await p.evaluate(()=>{const A=window.__lmLiveAbove,b={cadMin:122,kmhMin:5.7,strideMin:0.78},avg={kmh:5.4,cad:123,stride:73};
      return{hit:A(b,{cad:117,kmh:5.7},avg),miss:A(b,{cad:125,kmh:5.5},avg),warm:A({kind:'warm'},{cad:130,kmh:6.5},avg),free:A(null,{cad:117,kmh:5.7},avg)};});
    if(JSON.stringify(la.hit)!=='{"speed":true,"cadence":false,"stride":true}'||JSON.stringify(la.miss)!=='{"speed":false,"cadence":true,"stride":false}'
      ||Object.values(la.warm).some(Boolean)||la.free.cadence||la.free.speed||!la.free.stride)throw new Error('amber marks: '+JSON.stringify(la));
    // a jog not started: the phone's walk service rewrites the plan (a longer break, shorter jogs) and says why; the card follows it
    await p.evaluate(()=>{const w=window.LMNative.walk,t=w._train;w._train={...t,blocks:t.blocks.map(b=>b.jog?{...b,jog:false,kind:'brisk',label:'Fast walk: a longer break'}:b),
      jogSkips:1,adaptNote:"No jog this time? That's fine, take a longer break. Fast walking now. The next jog in 3 minutes, and a shorter one."};});
    await W(1800);if(!(await p.$('[data-train-adapt]')))throw new Error('the card should say how the walk adapted to a skipped jog');await expect('take a longer break');
    await p.click('[aria-label="Stop training cues"]');await W(1500);if(await p.$('[data-train]'))throw new Error('training card should go when switched off');
    await click('button','Finish');await expect('Finish this walk');await click('button','Hold to discard');await W(200);await click('button','Discard this');await W(800);
    await p.click('[aria-label="Back"]',{timeout:3000}).catch(()=>{});await W(600);
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-item','Walk training');await W(300);
    await click('.x-seg button','Off');await p.click('[aria-label="Back to settings"]');await W();});
  await step('Small movements: numbers roll, +250 floats up, the route draws itself, hold to delete, tab icons, the message grows',async()=>{
    const n=q=>p.evaluate(q=>document.querySelectorAll(q).length,q),btn=l=>p.evaluate(l=>{const b=[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===l);b.scrollIntoView({block:'center'});b.click();},l);
    const num=()=>p.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Open water log').querySelector('.x-num').textContent);
    await tab(0);await W(600);const w0=await num();await p.evaluate(()=>{const b=document.querySelector('[data-floors-card]');b&&b.scrollIntoView({block:'center'});});await W(300);
    // the number is right at once (a screen reader never hears the old one); only the drawing rolls, and it goes again
    await btn('Add 500 ml');await W(60);const w1=await num();if(w1===w0)throw new Error(`water stays ${w0}`);if(!(await n('.lm-pop')))throw new Error('no +500 over the button');
    await p.waitForFunction(()=>document.querySelector('.lm-roll.on .o b'),null,{timeout:3000}).catch(()=>{throw new Error('the water number did not roll');});
    await W(1800);if(await n('.lm-pop,.lm-roll.on,.lm-roll.wait'))throw new Error('something stayed after the numbers rolled');
    if(await p.evaluate(()=>[...document.querySelectorAll('.lm-roll')].some(e=>e.querySelector('.o').childNodes.length||getComputedStyle(e.querySelector('.t')).webkitTextFillColor==='rgba(0, 0, 0, 0)')))throw new Error('a number is still see-through');
    await p.evaluate(()=>window.scrollTo(0,0));
    // the bars of Progress grow, then the icon is back
    await tab(3);if(!(await n('.lm-bars i')))throw new Error('no moving bars on Progress');await W(1100);if(await n('.lm-bars'))throw new Error('the bars should go');
    // the message after logging stays until the AI answers, then shows the meal's calories and the day's
    await p.evaluate(()=>{window.__slowAI=true;});await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();
    await click('.x-sheet button','Food');await p.fill('.x-sheet textarea','2 boiled eggs again');await click('.x-sheet-head button','Save');await W(1500);
    if((await n('[data-blob=wait]'))!==1)throw new Error('no “logged” message waiting for the AI');
    await p.evaluate(()=>{window.__slowAI=false;});await p.waitForSelector('[data-blob=open]',{state:'attached',timeout:5000});await W(900);
    const m=await p.evaluate(()=>document.querySelector('.lm-blob').innerText.replace(/\s+/g,' '));if(!/logged 140 kcal 12 g protein .*(today|of )/.test(m))throw new Error('the message says: '+m);
    await W(4700);if(await n('.lm-blob'))throw new Error('the message should go by itself');
    // press and hold: letting go early keeps the meal, a full hold deletes it
    await tab(1);await click('.x-entry','2 boiled eggs again');await W(600);const b=await (await p.$('.x-sheet-foot .lm-hold')).boundingBox();await p.mouse.move(b.x+30,b.y+20);
    await p.mouse.down();await W(450);await p.mouse.up();await W(700);if(!(await p.$('.x-sheet .lm-hold:not(.go)')))throw new Error('half a hold should change nothing');
    await p.mouse.down();await W(1150);await p.mouse.up();await W(2200);if(await p.$('.x-sheet')||await has('2 boiled eggs again'))throw new Error('a full hold should delete the meal');
    // a walk's page: the route draws itself, then it's a plain map again
    const s=await p.evaluate(()=>{const s=Date.now()-7200000,pts=[];for(let i=0;i<=60;i++)pts.push([i*20,19.06+i*.0001,72.86+Math.sin(i/9)*.001,10,i*25]);
      window.__lmTest.addTrack({id:'draw1',start:s,end:s+1200000,kind:'walk',altSrc:'gps',movingMs:1200000,steps:1500,distGps:1100,distSteps:0,pts});return s;});
    await tab(2);await W(500);await p.evaluate(()=>{const e=[...document.querySelectorAll('button')].find(b=>/1\.1\d? km/.test(b.textContent)&&/1,500 steps/.test(b.textContent));if(!e)throw new Error('no card for the walk');e.click();});
    await p.waitForSelector('[data-drawing]',{state:'attached',timeout:4000}).catch(()=>{throw new Error('the route should draw itself');});
    await p.waitForFunction(()=>/ km/.test(document.querySelector('[data-d=txt]')?.textContent||''),null,{timeout:4000});
    await p.waitForSelector('[data-drawing]',{state:'detached',timeout:8000});if(await n('[data-d=all][stroke-dasharray]'))throw new Error('the route should be whole again');
    await click('button','Hold to delete this walk');await W(200);await click('button','Confirm: delete this walk');await W(700);
    // the phone's animations are off: nothing moves, and the numbers and messages are still right
    await p.emulateMedia({reducedMotion:'reduce'});await tab(0);await W(500);const w2=await num();await btn('Add 250 ml');await W(60);
    const still=await n('.lm-pop,.lm-roll.on,.lm-roll.wait'),w3=await num();await p.emulateMedia({reducedMotion:null});await p.evaluate(()=>window.scrollTo(0,0));
    if(still||w3===w2)throw new Error(`animations off: ${still} moving, water ${w2} to ${w3}`);});
  await step('From walk to walk with the arrows: only that walk’s map shows',async()=>{
    // two recorded walks in the afternoon, next to each other (the morning's walk was typed in: no map)
    await p.evaluate(()=>{const mk=(id,at,lat,km)=>{const s=new Date(`2026-11-09T${at}:00+05:30`).getTime(),pts=[];for(let i=0;i<=40;i++)pts.push([i*30,lat+i*km*.0002,72.86,10,i*35]);
      window.__lmTest.addTrack({id,start:s,end:s+1200000,kind:'walk',altSrc:'gps',movingMs:1200000,steps:1400,distGps:km*1000,distSteps:0,pts});};mk('nav1','15:30',19.06,1.42);mk('nav2','17:30',19.09,1.31);});
    await tab(2);await W(500);await p.evaluate(()=>{const e=[...document.querySelectorAll('button')].find(b=>/1\.3 km/.test(b.textContent)&&/1,400 steps/.test(b.textContent));if(!e)throw new Error('no card for the walk');e.click();});
    const see=async(l,km,n)=>{if(l)await p.evaluate(l=>document.querySelector(`.dock [aria-label="${l}"]`).click(),l);await W(900);   // not a real tap: the clock stands still here, so the double-tap guard would take the second one
      
      const r=await p.evaluate(()=>{const m=[...document.querySelectorAll('[aria-label="Route map"]')];return{km:document.querySelector('.x-card.mint.sa .x-num').textContent,maps:m.length,del:document.querySelectorAll('.x-wrap .lm-hold').length,tile:m.length?m[0].parentElement.querySelector('img').src:''};});
      if((km&&r.km!==km)||r.maps!==n||r.del!==n)throw new Error(`${l||'opened'}: should show ${km||'a walk'} with ${n} map and ${n} delete button, not ${JSON.stringify(r)}`);return r.tile;};
    const a=await see('','1.31',1),b=await see('Previous walk','1.42',1);if(a===b)throw new Error('the map is still the other walk’s');
    await see('Previous walk','',0);await see('Next walk','1.42',1);if(await see('Next walk','1.31',1)!==a)throw new Error('back at the first walk, its map should be back');
    await p.evaluate(()=>['nav1','nav2'].forEach(i=>window.__lmTest.dropTrack(i)));await p.evaluate(()=>window.__lmBack());await W(700);});
  await step('Google Play: an update waiting shows as a reminder, and opens the Play Store page',async()=>{
    await tab(4);await click('.x-item','About & updates');await W(300);
    if(!PLAY){if(await p.$('[data-play-listing]'))throw new Error('the GitHub version has no Play Store button');await p.click('[aria-label="Back to settings"]');await W(300);await tab(0);return;}
    await p.evaluate(()=>{window.__store=0;window.__lmOpenStoreStub=async()=>{window.__store++;};window.__lmPlayUpdStub={newer:false,play:true};});
    await click('[data-play-listing]','Open in Play Store');if(await p.evaluate(()=>window.__store)!==1)throw new Error('Open in Play Store did nothing');
    await click('.x-btn','Check for updates');await W(400);await expect('You have the latest version');
    await p.evaluate(()=>{window.__lmPlayUpdStub={newer:true,play:true,latest:'1.150',items:[]};});
    await click('.x-btn','Check for updates');await W(400);await expect('Version 1.150');await expect('waiting for you on Google Play');
    await click('[data-play-update]','Update on Google Play');if(await p.evaluate(()=>window.__store)!==2)throw new Error('Update on Google Play did nothing');
    await p.click('[aria-label="Back to settings"]');await W(300);await tab(0);await W(300);
    // the reminder on Home goes straight to the Play Store page
    await click('.top-pill .pill-main','Update 1.150 on Google Play');if(await p.evaluate(()=>window.__store)!==3)throw new Error('the update reminder should open the Play Store page');
    await p.click('[aria-label="Hide: Update 1.150 on Google Play"]');await W(300);if(await has('Update 1.150 on Google Play'))throw new Error('the reminder should hide');
    // closed, it's back the next day: an update waiting is always shown
    await p.evaluate(()=>localStorage.setItem('lm-update-skip',JSON.stringify({v:'1.150',at:Date.now()-21*3600e3})));await tab(1);await tab(0);await W(300);
    if(!(await has('Update 1.150 on Google Play')))throw new Error('the update reminder should be back the next day');
    await p.evaluate(()=>{window.__lmPlayUpdStub=null;window.__lmOpenStoreStub=null;localStorage.removeItem('lm-update-skip');});});
  await step('Race: look it up, save it, and the app plans around it',async()=>{
    await p.evaluate(()=>{const f0=window.fetch;window.__geoN=0;
      window.fetch=async(u,o)=>{u=String(u);const body=o&&o.body?String(o.body):'';
        if(/nominatim/.test(u)){window.__geoN++;const k=window.__geoN;return{ok:true,status:200,json:async()=>[{lat:String(19.20+k*0.01),lon:String(72.97+k*0.005)}]};}
        if(/routing\.openstreetmap/.test(u))return{ok:true,status:200,json:async()=>({routes:[{distance:21300,geometry:{coordinates:[[72.975,19.21],[72.978,19.215],[72.98,19.22],[72.985,19.23]]}}]})};
        if(/Look up this running event/.test(body)){window.__raceSearch=/google_search|web_search/.test(body);
          const t=JSON.stringify({found:true,name:'Thane Lakes Half Marathon 2026',date:'2026-11-10',city:'Thane',place:'Upvan Lake, Thane',
            events:[{label:'Half Marathon',km:21.1,start:'05:45',cutoff_min:210},{label:'10K Run',km:10,start:'06:30',cutoff_min:null}],
            course:'Starts at Upvan Lake, out along Pokhran Road 2 and back.',landmarks:['Upvan Lake','Pokhran Road 2','Hiranandani Estate'],url:'https://example.com/race',note:null});
          return{ok:true,status:200,clone(){return this;},text:async()=>t,json:async()=>(/generativelanguage/.test(u)?{candidates:[{content:{parts:[{text:t}]}}],usageMetadata:{promptTokenCount:10,candidatesTokenCount:10}}
            :{content:[{type:'text',text:t}],usage:{input_tokens:10,output_tokens:10}})};}
        return f0(u,o);};});
    await p.evaluate(()=>{window.__planned=null;window.LMNative.planLogs=async items=>{window.__planned=items;return{ok:true,count:items.length,next:items[0]||null};};});
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-item','Profile');await W(400);
    await p.click('[aria-label="Add a race"]');await W(300);
    await p.fill('[data-race-edit] input.x-field','thane lakes half');await click('[data-race-edit] button','Look it up');
    for(let i=0;i<40&&await has('Finding the route');i++)await W(300);
    for(let i=0;i<20&&!(await has('Which one are you doing'));i++)await W(300);
    if(!(await p.evaluate(()=>window.__raceSearch)))throw new Error('the race lookup did not search the web');
    await click('[data-race-edit] .x-chip','Half Marathon');await W(200);
    const dr=await p.evaluate(()=>[...document.querySelectorAll('[data-race-edit] input')].map(i=>i.value));
    const dt=await p.evaluate(()=>document.querySelector('[data-race-edit]').innerText);
    if(!/10 Nov 2026/.test(dt)||!/5:45 AM/.test(dt)||!dr.includes('21.1')||!dr.includes('3')||!dr.includes('30'))throw new Error('draft not filled: '+dr.join(' | ')+' / '+dt.slice(0,300));
    // the app's own pickers (as in food logging), not the system's
    if(await p.$('[data-race-edit] input[type=date],[data-race-edit] input[type=time]'))throw new Error('race form still uses the system date/time inputs');
    await p.click('[aria-label="Race date"]');await W(300);await expect('In 2 weeks');await p.click('[aria-label="Race date"]');await W(200);
    await p.click('[aria-label="Start time"]');await W(300);await expect('5:30 AM');await p.click('[aria-label="Start time"]');await W(200);
    if(!(await p.$('[data-race-edit] [aria-label="Route map"]')))throw new Error('no course map');
    await click('[data-race-edit] button','Save race');await W(500);
    await expect('Half marathon');await expect('Cutoff 3 hrs 30 mins');await expect('Tomorrow');await expect('Race tomorrow: rest');
    // the race is tomorrow (test clock: 9 Nov): reminders, workouts, targets and the coach follow
    await tab(0);await W(1800);await expect('race tomorrow');
    // each day keeps its own targets: only the day before the race drops to 6,000 steps, not yesterday
    const ofGoal=()=>p.evaluate(()=>[...document.querySelectorAll('span')].map(e=>e.textContent.trim()).find(t=>/^of [\d,]+$/.test(t)));
    if(await ofGoal()!=='of 6,000')throw new Error('the day before the race should aim for 6,000 steps, got '+await ofGoal());
    await p.evaluate(()=>document.querySelectorAll('.x-day')[5].click());await W(500);
    const ofY=await ofGoal();if(!ofY||ofY==='of 6,000')throw new Error('yesterday was judged by the race-eve step goal: '+ofY);
    await p.evaluate(()=>document.querySelectorAll('.x-day')[6].click());await W(300);
    // at 5 PM the evening's kit check and early night are still to come
    const tNow=await p.evaluate(()=>Date.now());await p.clock.setFixedTime(new Date('2026-11-09T17:00:00+05:30'));
    await p.evaluate(()=>{window.__planned=null;window.dispatchEvent(new Event('lm-resume'));});await W(800);
    const items=await p.evaluate(()=>window.__planned||[]);await p.clock.setFixedTime(tNow);const tags=items.filter(x=>x.kind==='nudge').map(x=>x.tag);
    for(const t of ['2026-11-09-racekit','2026-11-09-racesleep','2026-11-10-racewake','2026-11-10-racewarm'])if(!tags.includes(t))throw new Error('missing race reminder '+t+'; got '+tags.join(', '));
    if(tags.some(t=>/walkAM|walkPM/.test(t)))throw new Error('brisk-walk nudges should pause around the race: '+tags.join(', '));
    const wake=items.find(x=>x.tag==='2026-11-10-racewake');const wt=await p.evaluate(a=>{const d=new Date(a);return d.getHours()*60+d.getMinutes();},wake.at);
    if(wt!==2*60+45)throw new Error('race-morning reminder should be 3 h before the 5:45 start, got '+wt);
    if(await has('/ 200 g'))throw new Error('carbs target should go up on the day before the race');
    await tab(2);await W(400);await click('.x-seg button','Today');await W(300);await expect('Rest: race tomorrow');
    await tab(0);await p.evaluate(()=>window.__lmLogOpen('coach'));await W(1500);
    const tc=await p.evaluate(()=>Date.now());await p.clock.setFixedTime(tc+60000);
    await p.click('[aria-label="Get a fresh review"]',{timeout:3000}).catch(()=>{});await W(2800);
    if(!(await p.evaluate(()=>(window.__aiBodies||[]).some(b=>/race phase \\"eve\\"/.test(b)&&/Thane Lakes Half Marathon/.test(b)))))throw new Error('the coach was not told about the race');
    await p.click('[aria-label="Back"]',{timeout:3000}).catch(()=>{});await W(500);
    // ── race mode ──
    const rp=await p.evaluate(()=>{const P=window.__lmRacePlan,V=window.__lmRaceView,base={name:'H',km:21.1,how:'mix',timed:true,cutoffMin:210};
      const mix=P(base),walk=P({...base,how:'walk'}),limp=P(base,{hurt:{walk:'limp'}}),cant=P(base,{hurt:{walk:'cant'}}),reh=P(base,{rehearse:true});
      const len=(pl,k)=>{const i=pl.blocks.findIndex(b=>b.kind===k);return pl.blocks[i+1].from-pl.blocks[i].from;};
      const firstDrink=pl=>(pl.blocks.find(b=>b.kind==='drink')||{}).from;
      const rb=mix.blocks.find(b=>b.kind==='run'),db=mix.blocks.find(b=>b.kind==='drink');
      return{runLen:len(mix,'run'),walkLen:len(mix,'walk'),drink:firstDrink(mix),end:mix.blocks[mix.blocks.length-1].from>=mix.goalMin*60,goalM:mix.goalM,
        walkOnly:walk.blocks.every(b=>!b.jog),limpRun:len(limp,'run'),limpWalk:len(limp,'walk'),cantJog:cant.blocks.some(b=>b.jog),
        rehRun:len(reh,'run'),rehGoal:reh.goalM,rehDrink:firstDrink(reh),
        vRun:V(mix,rb.from+30,5000,{cad:160}).word+'/'+V(mix,rb.from+30,5000,{cad:160}).tone,vDrink:V(mix,db.from+10,8000,null).word+'/'+V(mix,db.from+10,8000,null).tone,
        vTired:V(mix,rb.from+60,5000,{cad:100}).word,
        // the recorder moved the plan on (you ran in a walk break): the screen follows, and pace still uses real time
        vShift:V({...mix,shift:rb.from-100},rb.from+30,1500,null).word+'/'+V({...mix,shift:600,hasGoal:true},600+mix.pace*2*60,2000,null).pace,vDone:V(mix,9000,21100,null).word,togo:V(mix,rb.from+30,17600,null).kmLeft.toFixed(1)};});
    const rwant={runLen:240,walkLen:60,end:true,goalM:21100,walkOnly:true,limpRun:60,limpWalk:120,cantJog:false,rehRun:60,rehGoal:2000,vRun:'RUN/run',vDrink:'DRINK/alert',vTired:'EASE UP',vShift:'RUN/on',vDone:'DONE',togo:'3.5'};
    for(const [k,v] of Object.entries(rwant))if(rp[k]!==v)throw new Error(`race plan ${k}: got ${rp[k]}, want ${v}`);
    if(!(rp.drink>=1500&&rp.drink<=1900)||!(rp.rehDrink>=240&&rp.rehDrink<=360))throw new Error('drinks should come every ~25 min (rehearsal: ~5 min): '+rp.drink+' / '+rp.rehDrink);
    // Preview: the whole race fast, standing still, with the phone's voice and buzz
    await p.evaluate(()=>{window.__said=null;window.__buzz=[];window.LMNative.walk.sayTest=async v=>{(window.__saidAll=window.__saidAll||[]).push(v.text);window.__said=v;};});
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-item','Profile');await W(300);
    await p.click('[aria-label="Preview race mode"]');await W(2500);
    if(!(await p.$('[data-race-screen]')))throw new Error('Preview should show the race screen');
    const said=await p.evaluate(()=>(window.__saidAll||[]).join(' | '));if(!/Start easy/.test(said))throw new Error('Preview should speak the cues: '+said);
    const pb=await p.$('[aria-label="Hold to stop preview"]');const bb=await pb.boundingBox();await p.mouse.move(bb.x+20,bb.y+10);await p.mouse.down();await W(1200);await p.mouse.up();await W(300);
    if(await p.$('[data-race-screen]'))throw new Error('holding should stop the preview');
    // Race day: Steps → Race → Start race mode
    await tab(0);await p.click('[aria-label="Steps and walks"]');await W(400);await click('[data-startbox] [role=tab]','Race');await W(200);
    await click('.x-btn','Start race mode');await W(4800);
    const rpl=await p.evaluate(()=>window.__trainPlan);if(!rpl||!rpl.race||rpl.goalM!==21100)throw new Error('race plan not sent to the recorder: '+JSON.stringify(rpl&&{race:rpl.race,goalM:rpl.goalM}));
    if(!(await p.$('[data-race-screen]')))throw new Error('no race screen');await expect('km to go');
    const fb=await p.$('[aria-label="Hold to finish"]');const fbb=await fb.boundingBox();await p.mouse.move(fbb.x+20,fbb.y+10);await p.mouse.down();await W(300);await p.mouse.up();await W(300);
    if(!(await p.$('[data-race-screen]')))throw new Error('a short tap must not finish the race');
    await p.mouse.down();await W(1200);await p.mouse.up();await W(1200);
    if(await p.$('[data-race-screen]'))throw new Error('holding should finish the race');
    // the walk it saved shows when each cue came (to check them after a rehearsal)
    if(!(await has('cues given'))){await p.evaluate(()=>window.scrollTo(0,0));}
    await expect('cues given');await expect('Thane Lakes Half Marathon');   // named after the race, not "Afternoon walk"
    await p.click('[aria-label="Back"]',{timeout:3000}).catch(()=>{});await W(500);
    // with a race coming, Settings → Reminders opens (the race's reminders have no timing choice; this once crashed to a black screen)
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await click('.x-item','Reminders');await W(800);
    await expect('Logging');await expect('Race');if(await has('That page couldn’t open'))throw new Error('Reminders crashed with a race set');
    await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);
    // remove it again so the rest of the checks see a normal day
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W();await click('.x-item','Profile');await W(300);
    await click('[data-race] button','Remove');await W(300);await expect('Add a race');
    await p.click('[aria-label="Back to settings"]');await W();});
  await step('Google Play version: no medical features (health conditions, BP and sugar, prescriptions, illness symptoms); the report is in Data & backup',async()=>{
    if(!(await p.evaluate(()=>window.LMNative.store==='play')))return;
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);
    if(await has('Health & doctor'))throw new Error('the Play version should have no Health & doctor page');
    await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W(500);
    const tiles=await p.evaluate(()=>[...document.querySelectorAll('.x-sheet .x-grid2 button')].map(b=>b.innerText).join('|'));
    if(/\bBP\b|Sugar/.test(tiles))throw new Error('the Play version should have no BP or Sugar tiles: '+tiles);
    await click('.x-sheet .x-grid2 button','Feeling');await W(400);
    const feel=await p.evaluate(()=>document.querySelector('.x-sheet').innerText);
    if(/Feverish|Cough|Sore throat|Dizzy|Vomiting/.test(feel)||!/Stressed/.test(feel)||!/Injury/.test(feel))throw new Error('the Play version should keep only non-medical feelings');
    await close();
    await tab(4);await W(300);await p.click('.dock-add[aria-label="Search"]');await W(400);await p.fill('[data-search-q]','blood pressure');await W(250);
    if(await p.$('[data-search-hit]'))throw new Error('search should find nothing medical on the Play version');
    await p.fill('[data-search-q]','doctor report');await W(250);
    if(!(await p.evaluate(()=>[...document.querySelectorAll('[data-search-hit]')].some(e=>/Report for your doctor/.test(e.innerText)&&/Data & backup/.test(e.innerText)))))throw new Error('search should find the report for your doctor in Data & backup');
    await close();await tab(0);});
  await step('Health & doctor: conditions, BP and sugar, a prescription read, the coach and meal checks told',async()=>{
    if(await p.evaluate(()=>window.LMNative.store==='play'))return;   // the GitHub version only
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await click('.x-item','Health & doctor');await W(400);
    await click('[data-doc=conds] .x-chip','Diabetes');await W(200);await expect('What the app does for this');await expect('sugary drinks and refined carbs');
    // a prescription photo, read by the AI (on the free key it asks first)
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
    await p.setInputFiles('[data-rx-input]',{name:'rx.png',mimeType:'image/png',buffer:png});await W(500);
    if(await has('Send this to the free AI?'))await click('.x-btn','Read it anyway');await W(1500);
    await expect('Metformin');await click('.x-btn','Add to my health profile');await W(300);
    const h=await p.evaluate(()=>JSON.parse(localStorage.getItem('lm-prefs-v1')||'{}').health||null);await W(1200);
    const h2=await p.evaluate(()=>JSON.parse(localStorage.getItem('lm-prefs-v1')||'{}').health||{});
    if(!(h2.conds||[]).includes('bp')||!/sugar/.test(h2.foodsAvoid||''))throw new Error('the prescription was not added to the profile: '+JSON.stringify(h2));
    // BP: a high reading, saved to the day
    await click('.x-btn','Log BP');await W(500);
    await p.fill('[aria-label="Upper (SYS)"]','142');await p.fill('[aria-label="Lower (DIA)"]','91');await W(200);
    if(await p.$eval('[data-band]',e=>e.dataset.band)!=='s2')throw new Error('142/91 should be stage 2');
    await click('.x-sheet .x-btn','Save');await W(500);
    // sugar: a low fasting reading warns what to do
    await click('.x-btn','Log sugar');await W(500);
    await p.evaluate(()=>{const i=document.querySelector('.x-sheet input[aria-label="Blood sugar"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'64');i.dispatchEvent(new Event('input',{bubbles:true}));});
    await click('.x-sheet .x-chip','Fasting');await W(200);await expect('have 15 g of fast sugar');await click('.x-sheet .x-btn','Save');await W(500);
    // reminders to check: twice a day plans two a day
    await p.evaluate(()=>[...document.querySelectorAll('[data-doc=bp] .x-seg button')].find(b=>/2× a day/.test(b.textContent)).click());await W(300);await expect('Evening at');
    await p.click('[aria-label="Back to settings"]');await W(300);
    // on the day's timeline, and in what the meal check is told
    await tab(0);await W(500);await expect('BP 142/91 mmHg');await expect('Sugar 64 mg/dL');
    await p.evaluate(()=>document.querySelector('.dock-add').click());await W(500);
    const tiles=await p.$$eval('.x-sheet .x-grid2 button',b=>b.map(x=>x.innerText.split('\n').filter(Boolean)[1]));
    if(!tiles.includes('BP')||!tiles.includes('Sugar'))throw new Error('the Log menu should have BP and Sugar as separate tiles: '+tiles);
    await click('.x-sheet .x-grid2 button','Sugar');await W(500);const st=await p.evaluate(()=>document.querySelector('.x-sheet').innerText);if(!/Blood sugar/.test(st)||/Blood pressure/.test(st))throw new Error('the sugar sheet should be sugar only');await close();
    await tab(1);await p.evaluate(()=>document.querySelector('.dock-add').click());await W(500);await p.fill('.x-sheet textarea','1 ladoo');await p.keyboard.press('Enter');await W(1500);
    const bodies=await p.evaluate(()=>(window.__aiBodies||[]).filter(b=>/1 ladoo/.test(b)));
    if(!bodies.some(b=>/food nutritionist/.test(b)&&/HEALTH: this person has [^.]*Diabetes/.test(b)))throw new Error('the meal check was not told about diabetes');
    const hc=await p.evaluate(()=>window.__lmHealthCtx());
    if(!/Conditions: Diabetes, High BP/.test(hc)||!/Metformin/.test(hc)||!/BP, last 7 days: 1 reading/.test(hc)||!/latest 64/.test(hc))throw new Error('the coach is not told the health profile, prescription and readings: '+hc.slice(0,300));
    // a heart condition not cleared by the doctor: training walks have no jogs
    const pl=await p.evaluate(()=>window.__lmTrainPlan({slot:'morning',base:{cad:110,kmh:5.5,min:30,jogShare:.5},health:{gentle:true,why:'x'}}));
    if(pl.blocks.some(b=>b.jog))throw new Error('jogs planned despite the health limit');
    // tidy up for the rest of the checks
    await p.evaluate(()=>window.__lmTest.health({conds:[],foodsMore:'',foodsAvoid:'',track:{bp:{freq:'off',times:['08:00','20:00']},sugar:{freq:'off',times:['07:30','14:30']}}}));await W(300);});
  await step('Data & backup: Delete all my data asks first',async()=>{
    await tab(4);await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);await click('.x-item','Data & backup');await W(300);
    await click('[data-erase] .x-btn','Delete all my data');await W(200);await expect('Yes, delete everything');await click('[data-erase] .x-btn','Cancel');
    await p.click('[aria-label="Back to settings"]');await W(300);await tab(0);});
  await step('What’s new: a card per change, opened for the whole story, Show me, marks for a day, every version',async()=>{
    await tab(0);await W(300);
    // a release for the installed version (CI builds have their real number), put back afterwards
    const V=await p.evaluate(()=>window.LMNative.version);
    await p.evaluate(V=>{const C=window.LM_CHANGELOG;window.__wnKeep=C.releases.find(r=>r.version===V)||null;C.releases=C.releases.filter(r=>r.version!==V);
      C.releases.unshift({version:V,date:'2026-11-09',items:[
        {icon:'notifications',title:'Reminders',sub:'Nudges at your usual times',text:'Reminders for meals, sleep and water at your usual times.',where:'settings:reminders'},
        {icon:'not_an_icon',title:'Brighter charts',sub:'Easier to read',text:'Charts are brighter.',where:'progress'},
        {text:'An old-style change with no title.'}]});
      window.__lmWhatsNew(V,true);},V);await W(600);
    await expect('Yash Fit v'+V);await expect('Mark what’s new for a day');await expect('Let me in already');
    if(await p.evaluate(()=>document.querySelectorAll('[data-wn-card]').length)!==3)throw new Error('expected 3 cards');
    if(await p.evaluate(()=>!!document.querySelector('.dock')))throw new Error('the island shows over the What’s new page');
    // an unknown icon still draws (a sparkle); the untitled item shows its text
    if(await p.evaluate(()=>[...document.querySelectorAll('.wn-tile svg path')].some(x=>!x.getAttribute('d'))))throw new Error('an icon has no drawing');
    await expect('An old-style change with no title');
    // closed cards hide the story; tapping opens it
    const vis=()=>p.evaluate(()=>{const b=document.querySelector('.wn-more');return b.getBoundingClientRect().height>8;});
    if(await vis())throw new Error('the card starts open');
    await p.evaluate(()=>document.querySelector('.wn-top').click());await W(600);
    if(!(await vis()))throw new Error('tapping the card did not open it');
    if(await p.evaluate(()=>document.querySelector('.wn-top').getAttribute('aria-expanded'))!=='true')throw new Error('aria-expanded not set');
    // a plain tab (nothing to see there) gets no Show me; a Settings page does
    if(await p.evaluate(()=>document.querySelectorAll('[data-wn-card]')[1].querySelector('.wn-body .x-btn')))throw new Error('Show me on a change with nothing to show');
    // Show me goes to the place
    await click('.wn-body .x-btn','Show me');await W(600);
    if(await has('Let me in already'))throw new Error('Show me left the page open');
    await expect('Logging');
    // Back from where Show me took you comes back to What's new; then Let me in already, and Back goes on as usual
    await p.click('[aria-label="Back to settings"]');await W(500);await expect('Let me in already');
    await click('.wn-go','Let me in already');await W(500);await expect('Logging');
    // the place was visited, so its mark is gone; the page again: Let me in already goes back
    await p.click('[aria-label="Back to settings"]');await W(400);
    if(await p.evaluate(()=>!!document.querySelector('[data-new-chip]')))throw new Error('Reminders still marked New after a visit');
    await p.evaluate(V=>window.__lmWhatsNew(V,true,true),V);await W(500);
    await click('.wn-go','Let me in already');await W(500);
    if(await has('Let me in already'))throw new Error('Let me in already did not close the page');
    // marked for a day: a dot on Settings, a New chip on Reminders
    await tab(0);await W(300);
    if(!(await p.evaluate(()=>!!document.querySelectorAll('.dock-tab')[4].querySelector('[data-new-dot]'))))throw new Error('no dot on Settings');
    await tab(4);await W(400);if(!(await p.evaluate(()=>[...document.querySelectorAll('[data-new-chip]')].some(e=>/Reminders/.test(e.closest('.x-item').textContent)))))throw new Error('no New chip on Reminders');
    // switched off: no marks
    await p.evaluate(V=>window.__lmWhatsNew(V,true),V);await W(500);
    await p.evaluate(()=>document.querySelector('[data-wn-mark]').click());await W(300);
    if(await p.evaluate(()=>document.querySelector('[data-wn-mark]').getAttribute('aria-checked'))!=='false')throw new Error('the switch did not turn off');
    await click('.wn-go','Let me in already');await W(400);
    if(await p.evaluate(()=>!!document.querySelector('[data-new-dot],[data-new-chip]')))throw new Error('marks still show with the switch off');
    await p.evaluate(V=>window.__lmWhatsNew(V,true),V);await W(400);await p.evaluate(()=>document.querySelector('[data-wn-mark]').click());await click('.wn-go','Let me in already');
    // About: this version's cards, and every earlier version opens the same page (Done, no switch)
    await tab(4);await click('.x-item','About & updates');await W(500);
    await expect('What’s new in this version');if(!(await p.evaluate(()=>document.querySelectorAll('[data-about-whatsnew] [data-wn-card]').length===3)))throw new Error('About has no cards');
    await p.evaluate(()=>[...document.querySelectorAll('.wn-ver')].find(e=>/1\.12(?!\d)/.test(e.textContent)).click());await W(600);
    await expect('Yash Fit v1.12');await expect('Gemini or Claude');await expect('Done');if(await has('Mark what’s new for a day'))throw new Error('an old version offers the switch');
    // Back closes the page
    await p.evaluate(()=>window.__lmBack());await W(500);if(await has('Yash Fit v1.12'))throw new Error('Back did not close the page');
    await p.click('[aria-label="Back to settings"]',{timeout:3000}).catch(()=>{});await W(300);
    await p.evaluate(V=>{const C=window.LM_CHANGELOG;C.releases=C.releases.filter(r=>r.version!==V);if(window.__wnKeep)C.releases.unshift(window.__wnKeep);},V);});
  await step('A finished race shows its course distance; the GPS distance is kept',async()=>{
    const r=await p.evaluate(()=>{const T=window.__lmTest,d0=new Date('2026-11-09T06:00:00+05:30').getTime();
      const pts=Array.from({length:60},(_,i)=>[i*50,19.2+i*0.0007,72.97,10,i*120]);
      const mk=(id,dist,cues)=>({id:String(id),start:id,end:id+52*60000,kind:'walk',race:{name:'Test 5K',rehearse:false,goalM:5000,cues},altSrc:'gps',movingMs:51*60000,steps:6600,distGps:dist,distSteps:0,pts});
      T.addTrack(mk(d0,4960,[[3059,'finish','That’s the full distance. Well done!']]));
      T.addTrack(mk(d0+3*3600000,4400,[]));   // stopped well short: GPS distance stays
      return new Promise(res=>setTimeout(()=>{const T=window.__lmTest,ws=T.moveDay('2026-11-09').walks||[];   // the hook after the re-render
        const a=ws.find(w=>w.trackId===String(d0)),b=ws.find(w=>w.trackId===String(d0+3*3600000));
        T.dropTrack(String(d0));T.dropTrack(String(d0+3*3600000));
        res({a:a&&[a.km,a.kmGps],b:b&&[b.km,b.kmGps]});},300));});
    if(!r.a||Math.abs(r.a[0]-5)>1e-9||Math.abs(r.a[1]-4.96)>1e-9)throw new Error('finished race should count 5 km with GPS 4.96: '+JSON.stringify(r));
    if(!r.b||Math.abs(r.b[0]-4.4)>1e-9||r.b[1]!=null)throw new Error('an unfinished race keeps its GPS distance: '+JSON.stringify(r));
  });
  await step('“What did you eat?” box on Food → Today: auto by the time, the meal from the words, a tapped meal, saved there',async()=>{
    await tab(1);await W(300);await click('.x-seg button','Today');await W(400);
    const why=()=>p.$eval('[data-eat-why]',e=>e.innerText);
    if(!/Goes to Dinner, by the time/.test(await why()))throw new Error('8:30 PM should go to dinner: '+await why());
    await p.fill('[data-eat-text]','2 idli and chutney for breakfast');await W(200);
    if(!/Goes to Breakfast, you wrote “breakfast”/.test(await why()))throw new Error('the meal from the words: '+await why());
    {const t=await p.$eval('[data-eat-time]',e=>e.innerText);if(!/\d:\d\d AM/.test(t)||/Now/.test(t))throw new Error('breakfast logged later should go at its usual morning time: '+t);}
    await p.click('[data-eat-meal="Lunch"]');await W(200);
    if(!/Goes to Lunch, you chose it/.test(await why()))throw new Error('a tapped meal: '+await why());
    if(!(await p.$eval('[data-eat-meal="Lunch"]',e=>e.classList.contains('on'))))throw new Error('the tapped meal should light up');
    await p.click('[data-eat-meal="Lunch"]');await W(200);
    if(!/Goes to Breakfast/.test(await why()))throw new Error('tapping again goes back to auto');
    const before=await p.evaluate(()=>[...document.querySelectorAll('.x-meal')].find(s=>/Breakfast/.test(s.innerText)).querySelectorAll('.x-entry,[data-entry]').length);
    await p.click('[data-eat-save]');await W(800);
    if(await p.$eval('[data-eat-text]',e=>e.value))throw new Error('the box should empty after Save');
    if(await p.evaluate(()=>document.activeElement&&document.activeElement.matches('[data-eat-text]')))throw new Error('after Save the box should let go (the keyboard goes down)');
    const bf=await p.evaluate(()=>[...document.querySelectorAll('.x-meal')].find(s=>/Breakfast/.test(s.innerText)).innerText);
    if(!/idli/i.test(bf))throw new Error('the meal should be under Breakfast: '+bf.slice(0,200));
    await tab(0);});
  await step('Closing a food sheet with food typed but not saved asks first: keep editing, save it, or don’t save',async()=>{
    await tab(1);await p.evaluate(()=>window.__lmLogOpen&&window.__lmLogOpen('Lunch'));await W(500);
    if(!(await p.$('.x-sheet textarea')))throw new Error('the food sheet should be open');
    await p.fill('.x-sheet textarea','1 bowl poha');await p.click('.x-sheet [aria-label="Close"]');await W(300);
    if(!(await p.$('[data-leave-ask]')))throw new Error('closing with food typed should ask first');
    await click('[data-leave-ask] button','Keep editing');await W(200);
    if(await p.$('[data-leave-ask]')||!(await p.$('.x-sheet textarea')))throw new Error('Keep editing should leave the sheet open');
    await p.click('.x-sheet [aria-label="Close"]');await W(300);await p.click('[data-leave-save]');await W(900);
    if(await p.$('.x-sheet textarea'))throw new Error('Save it should save and close');
    await tab(1);await expect('1 bowl poha');
    // Don't save: closes, nothing added
    await p.evaluate(()=>window.__lmLogOpen&&window.__lmLogOpen('Lunch'));await W(500);await p.fill('.x-sheet textarea','2 vada pav');
    await p.click('.x-sheet [aria-label="Close"]');await W(300);await p.click('[data-leave-drop]');await W(500);
    if(await p.$('.x-sheet'))throw new Error('Don’t save should close the sheet');
    await tab(1);if(await has('2 vada pav'))throw new Error('Don’t save shouldn’t add the meal');
    // an empty sheet closes straight away
    await p.evaluate(()=>window.__lmLogOpen&&window.__lmLogOpen('Lunch'));await W(500);await p.click('.x-sheet [aria-label="Close"]');await W(500);
    if(await p.$('.x-sheet'))throw new Error('an empty food sheet should just close');
    await tab(0);});
  await step('Report a problem: an error has Report, which sends only the message (no food, no key), where, version and phone',async()=>{
    const info=await p.evaluate(()=>window.LMNative.reportInfo({msg:'Macros for “paneer sandwich” failed: key sk-ant-api03-secret1 refused',where:'macros'}));
    if(/paneer|secret1/.test(info.msg)||!/“…”/.test(info.msg)||info.where!=='macros'||!info.ver||info.store!==(PLAY?'play':'github'))throw new Error('report: '+JSON.stringify(info));
    // the GitHub build opens a GitHub issue with it filled in
    await p.evaluate(()=>{window.__opened=[];window.open=u=>{window.__opened.push(u);return null;};});
    await p.evaluate(()=>window.__lmToast&&window.__lmToast('Test: something failed','var(--danger)'));await W(300);
    if(!(await p.$('.x-snack [data-report]')))throw new Error('a red message should have Report');
    await p.click('.x-snack [data-report]');await W(300);
    const u=await p.evaluate(()=>window.__opened[0]||'');
    if(!/github\.com\/yashgumaste\/fitness-tracker\/issues\/new\?labels=app-report/.test(u)||!/Test%3A%20something%20failed/.test(u))throw new Error('Report should open a GitHub issue: '+u.slice(0,160));
    await p.evaluate(()=>window.__lmToast&&window.__lmToast('Saved','var(--ok)'));await W(200);
    if(await p.$('.x-snack [data-report]'))throw new Error('a green message shouldn’t have Report');});
  await step('Settings → Reminders → On your watch: walks on your watch, off until turned on, kept',async()=>{
    await tab(4);await click('.x-item','Reminders');await W(400);
    await p.evaluate(()=>document.querySelector('[data-watch-settings]').scrollIntoView({block:'center'}));await W(200);
    await expect('Walks on your watch');
    if(await p.evaluate(()=>JSON.parse(localStorage.getItem('lm-prefs-v1')||'{}').watchWalk))throw new Error('walks on the watch should start off');
    await click('[data-watch-settings] .x-seg button','On');await W(1800);
    if(!(await p.evaluate(()=>JSON.parse(localStorage.getItem('lm-prefs-v1')||'{}').watchWalk)))throw new Error('On should be kept');
    await p.click('[aria-label="Back to settings"]');await W(300);await tab(0);});
  await step('“Skipped lunch, too busy”: noted as a skipped meal with the reason, without the AI; food with it goes to the AI',async()=>{
    const r=await p.evaluate(()=>[skipRead('Skipped lunch, too busy'),skipRead("didn't have dinner because I wasn't hungry"),skipRead('lunch nahi kiya'),
      skipRead('skipped lunch, had 2 biscuits'),skipRead('2 chapati and dal'),skipRead('no breakfast today')].map(x=>x?x.meal+'|'+x.why:'-').join(' / '));
    if(r!=="Lunch|Too busy / Dinner|I wasn't hungry / Lunch| / - / - / Breakfast|")throw new Error('skips read as: '+r);
    // a meal not named isn't skipped ("2 bananas" in the morning isn't "skipped lunch")
    const nm=await p.evaluate(()=>[mealsNamed('2 bananas'),mealsNamed('had poha, skipped lunch'),mealsNamed('no dinner tonight, raat ka khana nahi')].map(x=>x.join('+')).join(' / '));
    if(nm!==' / Lunch / Dinner')throw new Error('meals named: '+nm);
    await tab(1);await p.fill('[data-eat-text]','Skipped lunch, too busy');await p.click('[data-eat-save]');await W(2000);
    const sk=await p.evaluate(()=>[...document.querySelectorAll('[data-skip]')].map(e=>e.textContent).join());
    if(!/Skipped · Too busy/.test(sk))throw new Error('the skipped lunch should show with its reason: '+sk);
    const saved=await p.evaluate(()=>(JSON.parse(localStorage.getItem('lm-diet-v1')||'[]')).find(e=>e.skip));
    if(!saved||saved.mealType!=='Lunch'||saved.pending)throw new Error('saved as: '+JSON.stringify(saved));
    await tab(0);});
  await step('Long press on an entry: its actions (move to another meal, log again, delete); a tap still opens it',async()=>{
    await tab(1);
    const hold=async sel=>{await p.evaluate(sel=>{const el=document.querySelector(sel),r=el.getBoundingClientRect(),o={bubbles:true,clientX:r.left+20,clientY:r.top+10,button:0,pointerId:1,isPrimary:true};
      el.dispatchEvent(new PointerEvent('pointerdown',o));},sel);await W(700);
      await p.evaluate(sel=>{const el=document.querySelector(sel);el&&el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1}));},sel);await W(300);};
    const sel='.x-entry[data-lp*="Skipped lunch"]';
    if(!(await p.$(sel)))throw new Error('the skipped lunch row should be there');
    await hold(sel);
    if(!(await p.$('[data-item-menu]')))throw new Error('a long press should open the actions');
    await W(1600);await click('[data-move-to]','Snack');await W(2000);
    const mt=await p.evaluate(()=>(JSON.parse(localStorage.getItem('lm-diet-v1')||'[]')).find(e=>e.skip)?.mealType);
    if(mt!=='Snack'){await W(1500);const m2=await p.evaluate(()=>(JSON.parse(localStorage.getItem('lm-diet-v1')||'[]')).find(e=>e.skip)?.mealType);if(m2!=='Snack')throw new Error('Move to should move it: '+m2);}
    await hold(sel);await click('.x-sheet .x-btn','Hold to delete');await W(200);await click('.x-sheet .x-btn','Confirm delete');await W(1800);
    if(await p.evaluate(()=>(JSON.parse(localStorage.getItem('lm-diet-v1')||'[]')).some(e=>e.skip)))throw new Error('Delete should delete it');
    // a plain tap opens the meal, no actions
    const any='.x-entry[data-lp]';if(await p.$(any)){await p.click(any);await W(500);
      if(await p.$('[data-item-menu]'))throw new Error('a tap should open the meal, not the actions');await p.click('.x-sheet [aria-label="Close"]');await W(400);}
    await tab(0);});
  await step('Lunch logged late from + goes at the usual lunch time it shows, not now',async()=>{
    const t0=await p.evaluate(()=>Date.now());await p.clock.setFixedTime(new Date('2026-11-09T17:00:00+05:30'));
    try{await tab(1);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();await expect('Log food');
      await click('.x-sheet .x-chip','Lunch');await W(300);
      const shown=await p.evaluate(()=>document.querySelector('.x-sheet')?.innerText||'');
      if(!/usual time/.test(shown))throw new Error('the sheet should show the usual lunch time: '+shown.slice(0,200));
      await p.fill('.x-sheet textarea','1 plate late test lunch');await click('.x-sheet-head button','Save');await W(1800);
      const e=await p.evaluate(()=>(JSON.parse(localStorage.getItem('lm-diet-v1')||'[]')).find(x=>x.food==='1 plate late test lunch'));
      if(!e)throw new Error('not saved');
      const h=+new Date(e.timestamp).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',hour12:false});
      if(!(h>=11&&h<=15)||!e.approxTime||e.timeSet)throw new Error('should be saved at the usual lunch time (approx), got '+e.timestamp+' '+JSON.stringify({a:e.approxTime,t:e.timeSet}));
    }finally{await close();await p.clock.setFixedTime(t0);await W(300);}});
  await step('Nap reminders after a short night: nap, log it, then gone',async()=>{
    const t0=await p.evaluate(()=>Date.now()),T=h=>new Date('2026-11-09T'+h+':00+05:30');
    const old=await p.evaluate(()=>window.__lmTest.sleepOn('2026-11-09')||null);
    const open=async(h,sleep)=>{await p.clock.setFixedTime(T(h));await p.evaluate(s=>window.__lmTest.setSleep('2026-11-09',s),sleep);await W(1700);
      return p.evaluate(()=>({plan:(window.__planned||[]).filter(x=>/2026-11-09-nap/.test(x.tag||'')).map(x=>[x.tag.slice(11),new Date(x.at).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'})].join(' ')).join(),
        pills:[...document.querySelectorAll('.top-pill .pill-main')].map(e=>e.innerText).join('|')}));};
    const short={bed:'01:00',wake:'06:30'};
    try{await tab(0);
      await p.evaluate(()=>{window.__planned=null;window.LMNative.planLogs=async items=>{window.__planned=items;return{ok:true,count:items.length,next:items[0]||null};};});
      let r=await open('10:00',short);if(r.plan!=='nap 13:45,napLog 15:00')throw new Error('short night should plan both: '+JSON.stringify(r));
      r=await open('10:01',{bed:'23:30',wake:'06:30'});if(r.plan)throw new Error('7 hours is enough, got '+r.plan);
      r=await open('10:02',{bed:'05:00',wake:'11:30'});if(r.plan)throw new Error('no nap within 3 hours of waking, got '+r.plan);
      r=await open('13:50',{...short,q:2});if(!/Time for a nap/.test(r.pills)||r.plan!=='napLog 15:00')throw new Error('nap pill: '+JSON.stringify(r));
      r=await open('15:10',{...short,q:3});if(!/Log your nap/.test(r.pills)||/Time for a nap/.test(r.pills))throw new Error('log pill: '+JSON.stringify(r));
      await click('.pill-main','Log your nap');await W(500);await click('[data-pill-btn]','Log nap');await W(700);
      await expect('2:00 PM');await expect('2:30 PM');await click('.x-sheet .x-btn','Save nap');await W(1700);
      if(await p.evaluate(()=>/Log your nap/.test([...document.querySelectorAll('.top-pill')].map(e=>e.innerText).join())))throw new Error('the pill should go once the nap is logged');
      if(await p.evaluate(()=>window.__planned.some(x=>/2026-11-09-nap/.test(x.tag||''))))throw new Error('nothing more to plan once the nap is logged');
    }finally{await close();await p.evaluate(s=>window.__lmTest.setSleep('2026-11-09',s),old);await p.clock.setFixedTime(t0);await W(300);}});
  // The page above runs as a website. This one runs as the installed app, with stand-ins for the phone's plugins, so the
  // app's own bridge (src/native.js) is what brings the water in
  await step('Phone app: water logged from a notification shows on Home, opened fresh or brought back',async()=>{
    const c2=await b.newContext({viewport:{width:393,height:860},deviceScaleFactor:+process.env.SHOT_SCALE||1,timezoneId:'Asia/Kolkata',isMobile:true,hasTouch:true});
    try{const q=await c2.newPage();q.on('pageerror',e=>errors.push('phone app: '+e.message));
      // opened from https://localhost, like the installed app: a file:// page sometimes came back with its storage empty
      const www=path.join(__dirname,'..','www');
      await q.route(/^https?:/,r=>{const u=new URL(r.request().url());if(u.origin!=='https://localhost')return r.abort();
        const f=path.join(www,decodeURIComponent(u.pathname));return f.startsWith(www+path.sep)&&fs.existsSync(f)?r.fulfill({path:f}):r.fulfill({status:404,body:''});});
      await q.clock.setFixedTime(new Date('2026-11-09T14:00:00+05:30'));
      await q.addInitScript(()=>{
        window.__lmNoCheer=true;window.__lmNetStub=true;
        const J=(k,d)=>JSON.parse(localStorage.getItem('t:'+k)||d),put=(k,v)=>localStorage.setItem('t:'+k,JSON.stringify(v));
        localStorage.setItem('lm-prefs-v1',JSON.stringify({setupDone:true,water:{on:true}}));
        const on={};window.__phone={fire:n=>(on['App.'+n]||[]).forEach(f=>f({})),asked:0,hcRemoved:[],hcSent:[],plans:[],perm:'granted'};
        const P=window.__phone,own={
          Filesystem:{readFile:async({path})=>{const v=J('file:'+path,'null');if(v==null)throw new Error('File does not exist');return{data:v};},writeFile:async({path,data})=>{put('file:'+path,data);return{uri:path};}},
          Preferences:{get:async()=>({value:null})},
          LocalNotifications:{checkPermissions:async()=>({display:P.perm}),requestPermissions:async()=>{P.asked++;return{display:P.perm};},getPending:async()=>({notifications:[]})},
          // like WaterReminderPlugin.kt: hands over the drinks once
          WaterReminder:{takeLogged:async()=>{const d=J('queue','[]');put('queue',[]);return{drinks:d};},schedule:async o=>{P.plans.push(o);return{count:0};},takePick:async()=>({pick:false})},
          WalkTracker:{status:async()=>({state:'idle'})},
          HealthConnect:{available:async()=>({available:true}),granted:async()=>({read:[],write:['Hydration']}),upsert:async o=>{P.hcSent.push(...(o.records||[]).map(r=>r.id));return{};},remove:async o=>{P.hcRemoved.push(...(o.ids||[]));return{};}}};
        const plugin=n=>new Proxy({},{get:(_,m)=>m==='then'?undefined:m==='addListener'?async(ev,f)=>{(on[n+'.'+ev]=on[n+'.'+ev]||[]).push(f);return{remove(){}};}:(own[n]||{})[m]||(async()=>({}))});
        window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{},registerPlugin:plugin};
        window.__drink=(ts,ml)=>put('queue',[...J('queue','[]'),{ts,ml}]);});
      const url='https://localhost/index.html';
      const total=()=>q.evaluate(()=>{const g=document.getElementById('lm-water-glass');return g?g.parentElement.querySelector('.x-num').innerText:'no water card';});
      const want=async(t,when)=>{const e=Date.now()+10000;let v;while((v=await total())!==t&&Date.now()<e)await q.waitForTimeout(100);if(v!==t)throw new Error(`${when}: Home should show ${t}, shows ${v}`);};
      const shot=async n=>{if(!process.env.SHOT_DIR)return;await q.evaluate(()=>document.getElementById('lm-water-glass').scrollIntoView({block:'center'}));await q.waitForTimeout(900);await q.screenshot({path:path.join(process.env.SHOT_DIR,n)});};
      const at=h=>new Date('2026-11-09T'+h+':00+05:30').getTime(),drink=(h,ml)=>q.evaluate(([t,m])=>window.__drink(t,m),[at(h),ml]);
      await q.goto(url);await q.waitForTimeout(2500);await want('0 ml','before');
      // left in the background, logged from two reminders, back a few hours later
      await drink('14:30',250);await drink('16:00',500);await q.clock.setFixedTime(new Date(at('18:00')));await shot('1-before.png');
      await q.evaluate(()=>window.__phone.fire('resume'));await want('750 ml','brought back');await shot('2-brought-back.png');
      // sent to Health Connect, and still there after coming back once more
      await q.waitForTimeout(4600);await q.evaluate(()=>window.__phone.fire('resume'));await q.waitForTimeout(600);
      const hc=await q.evaluate(()=>[window.__phone.hcSent.length,window.__phone.hcRemoved.length]);if(hc[0]<2||hc[1])throw new Error('Health Connect sent, removed: '+hc);
      // notifications off: coming back must not ask Android again (its question itself brings the app back)
      await q.evaluate(()=>{window.__phone.perm='denied';window.__phone.asked=0;window.__phone.fire('resume');});await q.waitForTimeout(500);
      if(await q.evaluate(()=>window.__phone.asked))throw new Error('coming back should not ask for notifications');
      // closed, logged again, opened fresh (given time to open, as at the start: a busy test machine is slow)
      await drink('18:30',250);await q.clock.setFixedTime(new Date(at('21:00')));await q.goto(url);await q.waitForTimeout(2500);await want('1 L','opened fresh');await shot('3-opened-fresh.png');
      // left open overnight: the reminders' total starts again from 0
      await q.clock.setFixedTime(new Date('2026-11-10T08:00:00+05:30'));await q.evaluate(()=>{window.__phone.plans=[];window.__phone.fire('resume');});await q.waitForTimeout(400);
      const pl=await q.evaluate(()=>window.__phone.plans[0]);if(!pl||pl.todayMl!==0)throw new Error('a new day should start at 0, got '+JSON.stringify(pl&&[pl.date,pl.todayMl]));
    }finally{await c2.close();}});
  // Scan a packet: only looking logs nothing; Add to my food logs the packet's own numbers; a packet that isn't found is
  // read from a photo of its label (the scanner and Open Food Facts are stand-ins)
  await step('Scan a packet',async()=>{
    const ts=await p.evaluate(()=>Date.now());await p.clock.setFixedTime(ts+1000);   // the clock stands still, and an entry's id is its time: not the same as an earlier step's
    const diet=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('lm-diet-v1')||'[]'));
    const txt=sel=>p.$eval(sel,e=>e.innerText),bad=m=>{throw new Error(m);},tap=sel=>p.evaluate(s=>document.querySelector(s).click(),sel);   // (the clock stands still, so real taps would look like double taps)
    await p.evaluate(()=>{window.__scanFetch=window.fetch;});
    await p.evaluate(()=>{
      window.__scanNext='8901234567890';window.__looked=[];
      window.LMNative.scan={start:async()=>{const c=window.__scanNext;if(c&&c.code)throw c;return c;},lookup:async c=>{window.__looked.push(c);if(window.__scanDown)throw Object.assign(new Error('x'),{code:'offline'});
        return c!=='8901234567890'?null:{product_name:'Butter biscuits',brands:'Sample Foods',quantity:'120 g',product_quantity:'120',product_quantity_unit:'g',serving_size:'4 biscuits (40 g)',serving_quantity:'40',
          nutriments:{'energy-kcal_100g':480,proteins_100g:7,carbohydrates_100g:68,fat_100g:20,sugars_100g:24,'saturated-fat_100g':9.5,sodium_100g:.36},
          ingredients_text_en:'Refined Wheat Flour (Maida) (60%), Sugar, Refined Palm Oil, Invert Syrup, _Milk_ Solids, Raising Agents [503(ii), 500(ii)], Iodised Salt, Emulsifier (INS 322)',
          additives_tags:['en:e322','en:e500','en:e503'],allergens_tags:['en:gluten','en:milk','en:soybeans'],traces_tags:['en:nuts'],nova_group:4,ingredients_analysis_tags:['en:palm-oil']};}};});
    // the sums, on their own
    const u=await p.evaluate(()=>{const mk=n=>({n:{kcal:100,pro:1,carbs:1,fat:1,sugar:1,sat:.1,salt:.1,...n},ing:[],add:[]});return{
      ok:[barcodeOk('8901234567890'),barcodeOk('8901234567891'),barcodeOk('96385074')].join(),
      low:packetRating(mk({})).v,none:packetRating(mk({sugar:null})).v,two:packetRating(mk({sugar:30,salt:2})).v,salt:packetRating(mk({salt:98})).v,
      kj:packetFromOff({product_name:'x',nutriments:{energy_100g:2008}},'1').n.kcal,odd:[packetOdd(mk({kcal:480,pro:7,carbs:68,fat:20})),packetOdd(mk({kcal:2008,pro:7,carbs:68,fat:20})),packetOdd(mk({kcal:40,pro:7,carbs:68,fat:20}))].join(),
      nums:packetIngredients('Water, Colour (150d), Acidity Regulator (INS 338), Oats 100%, Flavour Enhancers (627, 631)').add.join(),piece:JSON.stringify(pkPiece('2 pcs (25g)')),
      // a real label (Chaska Maska): the serving with the grams first, and sodium in mg, which is rated as salt
      real:(x=>[x.n.kcal,x.n.salt.toFixed(2),packetLevel(x,'salt'),packetLevel(x,'sat'),packetLevel(x,'sugar'),packetRating(x).v,x.pc.n,x.pc.word,x.pc.g,x.serv,packetOdd(x),packetMacros(x,packetStart(x)).calories].join())(packetFromForm(labelForm({name:'Chaska Maska',per:100,kcal:525,protein_g:7.7,carbs_g:63.8,sugar_g:9.8,fat_g:26.5,sat_g:13,sodium_mg:1065,serving:'12 g (5 Biscuits)'}),'8901063367456',null,'label')),
      // a squash (Mapro Ginger): no fat, so no saturated fat; mixed with water, so 30 ml of it; the colour named after the list
      squash:(x=>[x.n.sat,packetLevel(x,'sugar'),packetLevel(x,'salt'),packetRating(x).v,packetAmount(x,packetStart(x)),x.add.join(' '),x.ing[1]].join())(packetFromForm({name:'Ginger Squash',liquid:true,kcal:'170',pro:'0',carbs:'43.15',sugar:'42.73',fat:'0',sat:'',na:'6.25',pack:'750',ing:'WATER,SUGAR, ACIDITY REGULATOR (CITRIC ACID), GINGER PASTE (0.5%), PRESERVATIVE (INS-211) CONTAINS PERMITTED SYNTHETIC FOOD COLOUR (INS-124) & ADDED FLAVOURS'},'8901044571179',null,'typed')),
      // a real entry with its first lines lost and a bracket left open (Bourbon, 60 g): the colours' numbers aren't ingredients
      lost:(x=>[x.ing.length,x.ing[1],x.add.join(' '),x.rough].join())(packetIngredients('EDIBLE MAIZI CH, 122, 110, 13 & 102), COCOA SOLIDS (2.7%), EMULSIFIERS [471 & 322(1), M.K CHOCOLATE (0.1%), IODSED SALT.')),whole:packetIngredients('Maida, Sugar, Colours (150a, 122 & 102), Raising Agents [500(ii)& [503(ii)], Salt').ing.join(),
      // slips seen in the real database: 3 kcal biscuits, sodium in mg entered as g, 0 salt on a salted snack, a web address as the ingredients
      slip:(x=>[x.n.kcal,x.calc,x.n.salt,packetOdd(x),x.ing[0]].join())(packetFromOff({product_name:'x',ingredients_text:'INGREDIENTS MAIDA, Sugar, Salt',nutriments:{'energy-kcal_100g':3,proteins_100g:6.9,carbohydrates_100g:77.3,fat_100g:13,salt_100g:0}},'1')),
      mg:packetFromOff({product_name:'x',nutriments:{salt_100g:702.5}},'1').n.salt,web:packetFromOff({product_name:'x',ingredients_text:'Find us on: facebook.com/x'},'1').ing.length,empty:packetFromOff({},'1')};});
    const want={ok:'true,false,true',low:0,none:null,two:2,salt:1,kj:480,odd:'false,true,true',nums:'150d,338,627,631',piece:'{"n":2,"word":"pieces","g":12.5}',real:'525,2.66,High,High,Medium,2,5,biscuits,2.4,12,false,63',squash:'0,High,Low,1,30 ml,211 124,SUGAR',lost:'4,COCOA SOLIDS (2.7%),122 110 102 471 322,true',whole:'Maida,Sugar,Salt',slip:'454,true,,false,MAIDA',mg:null,web:0,empty:null};
    for(const k in want)if(u[k]!==want[k])bad(`${k}: ${u[k]}, not ${want[k]}`);
    const n0=(await diet()).length;
    await tab(1);await tap('[data-scan-btn]');await p.waitForSelector('[data-scan-look]');await W(500);
    if(!/Once in a while/.test(await txt('[data-scan-rating]'))||!/High in sugar and saturated fat, made mostly from maida/.test(await txt('[data-scan-rating]')))bad('the rating: '+await txt('[data-scan-rating]'));
    if(!/High/.test(await txt('[data-scan-level=sugar]'))||!/Medium/.test(await txt('[data-scan-level=salt]')))bad('the levels are wrong');
    const ing=await txt('[data-scan-ing]');for(const t of ['Palm oil','Hidden sugar','INS 503, INS 500, INS 322','3 additives'])if(!ing.toLowerCase().includes(t.toLowerCase()))bad(`no "${t}" in: ${ing}`);
    await expect('May contain nuts');
    // both buttons are on the screen at the top of the page and at the end of it, with the list behind them
    for(const y of [0,1e6]){await p.evaluate(y=>window.scrollTo(0,y),y);await W();
      const r=await p.$$eval('.x-sheet-foot.float button',l=>l.map(e=>{const b=e.getBoundingClientRect(),h=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return b.bottom<=innerHeight&&e.contains(h);}));
      if(r.length!==2||r.includes(false))bad('Scan another and Add to my food should float on the screen');}
    await close();await W(1200);if((await diet()).length!==n0)bad('only looking should log nothing');
    // from the + menu, seen before: opens without internet; then logged
    await p.evaluate(()=>{window.__scanDown=true;});await tab(0);await p.evaluate(()=>document.querySelector('.dock-add').click());await W();await click('.x-sheet .x-card','Scan a packet');await p.waitForSelector('[data-scan-look]');await W(500);
    if((await p.evaluate(()=>window.__looked.length))!==1)bad('a packet seen before should not be looked up again');
    await tap('[data-scan-add]');await W();if(!/4 *\n*biscuits, 40 g/.test((await txt('[data-amt]')).replace(/\s*[−+]\s*/g,'')))bad('4 biscuits should be filled in: '+await txt('[data-amt]'));await expect('192');
    await tap('[aria-label=Less]');await W();await tap('[data-scan-meal=Snack]');await tap('[data-sheet-save]');await W(1500);
    let e=(await diet()).pop();if(e.food!=='Butter biscuits, 3 biscuits, 30 g'||e.calories!==144||e.items[0].fat!==6||e.mealType!=='Snack'||e.pending)bad('logged wrong: '+JSON.stringify(e));
    // Edit keeps the packet's numbers
    await tab(1);await click('.x-entry','Butter biscuits');await W(400);await click('.x-sheet-foot .x-btn','Edit');await W(400);await click('[data-amt-unit]','Part of the pack');await click('[data-amt] button','Half');await tap('[data-sheet-save]');await W(1500);
    e=(await diet()).pop();if(e.calories!==288||!/half of the pack, 60 g/.test(e.food)||(await diet()).length!==n0+1)bad('edited wrong: '+JSON.stringify(e));
    // no internet, then not there: a photo of the label, checked, then only shown
    await p.evaluate(()=>{window.__scanNext='8901234500019';});await tap('[data-scan-btn]');await p.waitForSelector('[data-scan-retry]');await W(700);await expect('No internet');
    await p.evaluate(()=>{window.__scanDown=false;const f=window.fetch;window.fetch=async(u,o)=>{if(!/Read this food packet/.test(String(o&&o.body||'')))return f(u,o);window.__labelSent=/image\/jpeg|inline_?data/i.test(o.body);
      const t=JSON.stringify({name:'Masala oats',brand:null,liquid:false,per:40,kcal:156,protein_g:4.8,carbs_g:26,sugar_g:1,fat_g:3.6,sat_g:.8,sodium_mg:320,pack:40,serving:null,ingredients:'Rolled oats (73%), Spices, Salt',allergens:['Gluten']}),gem=/generativelanguage/.test(String(u));
      return{ok:true,status:200,clone(){return this;},text:async()=>t,json:async()=>gem?{candidates:[{content:{parts:[{text:t}]}}]}:{content:[{type:'text',text:t}],usage:{input_tokens:1,output_tokens:1}}};};});
    await tap('[data-scan-retry]');await p.waitForSelector('[data-scan-missing]');await W(700);
    const photos=await p.evaluate(()=>labelPhotos());   // off in a Google Play beta: typed instead
    if(!photos){if(await p.$('[data-scan-label]'))bad('no label photos in a Google Play beta');await tap('[data-scan-type]');await W();
      for(const [k,v]of Object.entries({name:'Masala oats',kcal:'390',pro:'12',carbs:'65',fat:'9',na:'800',ing:'Rolled oats (73%), Spices, Salt'}))await p.fill(`[data-pk=${k}]`,v);}
    else{await tap('[data-scan-label]');await W();
    await p.setInputFiles('[data-label-photo]',{name:'label.png',mimeType:'image/png',buffer:blank});await p.waitForSelector('[data-label-read]');await W();await tap('[data-label-read]');await p.waitForSelector('[data-pk=kcal]');await W(700);
    if(await p.$eval('[data-pk=kcal]',e=>e.value)!=='390'||await p.$eval('[data-pk=na]',e=>e.value)!=='800')bad('the label is per 40 g: it should be turned into per 100 g');
    if(!(await p.evaluate(()=>window.__labelSent)))bad('the photo should go to the AI');}
    await tap('[data-sheet-save]');await p.waitForSelector('[data-scan-look]');await expect('Masala oats');await expect('Whole grain');await close();await W(1200);
    if((await diet()).length!==n0+1)bad('reading a label should log nothing');
    if(!(await p.evaluate(()=>{const k=JSON.parse(localStorage.getItem('lm-packets-v1')||'{}');return k['8901234500019']&&k['8901234500019'].src===(labelPhotos()?'label':'typed')&&!!k['8901234567890'];})))bad('packets should be kept on the phone');
    // typed numbers aren't lost by closing; the scanner not opening: the number can be typed
    await p.evaluate(()=>{window.__scanNext='8901234500026';});await tap('[data-scan-btn]');await p.waitForSelector('[data-scan-missing]');await W(700);await tap('[data-scan-type]');await W();
    await p.fill('[data-pk=name]','Test');await tap('.x-sheet [aria-label=Close]');await W();if(!(await p.$('[data-leave-ask]')))bad('closing should ask first');await tap('[data-leave-drop]');await W(500);
    await p.evaluate(()=>{window.__scanNext={code:'unavailable'};});await tap('[data-scan-btn]');await p.waitForSelector('[data-scan-num]');await W(700);await p.fill('[data-scan-num]','8901234567890');await tap('[data-sheet-save]');await p.waitForSelector('[data-scan-look]');await close();
    await p.evaluate(()=>{window.__scanNext='';});await tap('[data-scan-btn]');await W(400);if(await p.$('.x-sheet'))bad('closing the scanner should leave you where you were');
    await p.evaluate(()=>{window.fetch=window.__scanFetch;});
  });
  // the walk notification's Finish: opens the walk and asks "Finish this walk?", also when that tap starts the app;
  // tapping the notification itself only opens the walk
  await step('Finish on the walk notification',async()=>{
    const www=path.join(__dirname,'..','www'),c3=await b.newContext({viewport:{width:393,height:860},timezoneId:'Asia/Kolkata',isMobile:true,hasTouch:true});
    try{const q=await c3.newPage();q.on('pageerror',e=>errors.push('page error (walk notification): '+e.message));
      await q.route(/^https?:/,r=>{const u=new URL(r.request().url());if(u.origin!=='https://localhost')return r.abort();
        const f=path.join(www,decodeURIComponent(u.pathname));return f.startsWith(www+path.sep)&&fs.existsSync(f)?r.fulfill({path:f}):r.fulfill({status:404,body:''});});
      await q.addInitScript(()=>{window.__lmNoCheer=true;window.__lmNetStub=true;localStorage.setItem('lm-prefs-v1',JSON.stringify({setupDone:true}));
        const on={},cold=location.hash==='#finish';
        window.__walkOpen=e=>(on['WalkTracker.open']||[]).forEach(f=>f(e));
        const own={Filesystem:{readFile:async()=>{throw new Error('File does not exist');}},Preferences:{get:async()=>({value:null})},
          WalkTracker:{status:async()=>({state:'recording',kind:'walk',start:Date.now()-600000,movingMs:600000,distanceM:900,steps:1200,gps:'ok',from:0,count:0,points:[]})}};
        const plugin=n=>new Proxy({},{get:(_,m)=>m==='then'?undefined:m==='addListener'?async(ev,f)=>{(on[n+'.'+ev]=on[n+'.'+ev]||[]).push(f);
          if(cold&&n==='WalkTracker'&&ev==='open')setTimeout(()=>f({finish:true}),0);return{remove(){}};}:(own[n]||{})[m]||(async()=>({}))});
        window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{},registerPlugin:plugin};});
      const ask=q.getByRole('dialog',{name:'Finish this walk?'});
      await q.goto('https://localhost/index.html');await q.getByText('Pause',{exact:false}).first().waitFor({timeout:15000});
      await q.evaluate(()=>window.__walkOpen({finish:false}));await q.waitForTimeout(500);if(await ask.count())throw new Error('a tap on the notification should not ask to finish');
      await q.evaluate(()=>window.__walkOpen({finish:true}));await ask.waitFor({timeout:5000});
      if(process.env.SHOT_DIR)await q.waitForTimeout(700).then(()=>q.screenshot({path:path.join(process.env.SHOT_DIR,'finish.png')}));
      await q.evaluate(()=>{location.hash='finish';});await q.reload();await ask.waitFor({timeout:15000});
    }finally{await c3.close();}});
  // Theme → System follows what the phone says (PhoneTheme, native/ThemePlugin.kt), also when the web page's own
  // prefers-color-scheme keeps the old answer; a theme picked in the app stays
  await step('System theme follows the phone',async()=>{
    const www=path.join(__dirname,'..','www'),c4=await b.newContext({viewport:{width:393,height:860},colorScheme:'dark',isMobile:true,hasTouch:true});
    try{const q=await c4.newPage();q.on('pageerror',e=>errors.push('page error (System theme): '+e.message));
      await q.route(/^https?:/,r=>{const u=new URL(r.request().url());if(u.origin!=='https://localhost')return r.abort();
        const f=path.join(www,decodeURIComponent(u.pathname));return f.startsWith(www+path.sep)&&fs.existsSync(f)?r.fulfill({path:f}):r.fulfill({status:404,body:''});});
      await q.addInitScript(()=>{window.__lmNoCheer=true;window.__lmNetStub=true;
        if(!localStorage.getItem('lm-prefs-v1'))localStorage.setItem('lm-prefs-v1',JSON.stringify({setupDone:true}));
        const on=[];window.__phoneLight=l=>{localStorage.setItem('t:light',l?'1':'');on.forEach(f=>f({light:l}));};
        const own={Filesystem:{readFile:async()=>{throw new Error('File does not exist');}},Preferences:{get:async()=>({value:null})},WalkTracker:{status:async()=>({state:'idle'})},
          PhoneTheme:{get:async()=>({light:!!localStorage.getItem('t:light')})}};
        const plugin=n=>new Proxy({},{get:(_,m)=>m==='then'?undefined:m==='addListener'?async(ev,f)=>{if(n==='PhoneTheme')on.push(f);return{remove(){}};}:(own[n]||{})[m]||(async()=>({}))});
        window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{},registerPlugin:plugin};});
      const want=async(t,when)=>{try{await q.waitForFunction(t=>document.documentElement.dataset.theme===t,t,{timeout:10000});}catch(_){throw new Error(when+': the app should be '+t);}};
      const open=async()=>{await q.goto('https://localhost/index.html');await q.waitForTimeout(2500);};
      await open();await want('dark','phone in dark mode');
      await q.evaluate(()=>window.__phoneLight(true));await want('light','phone changed to light');
      await q.evaluate(()=>window.__phoneLight(false));await want('dark','phone changed back to dark');
      await q.evaluate(()=>window.__phoneLight(true));await open();await want('light','opened with the phone in light mode');
      await q.evaluate(()=>{const p=JSON.parse(localStorage.getItem('lm-prefs-v1'));localStorage.setItem('lm-prefs-v1',JSON.stringify({...p,theme:'dark'}));});
      await open();await want('dark','Dark picked in the app');
    }finally{await c4.close();}});
  // Opening: Android's splash, the page's loading screen (same logo, same place, same size, whatever the app size) and
  // the app follow each other with nothing in between (native/OpeningPlugin.kt): the loading screen says when it's there,
  // and goes only once the saved data is on screen. Here the phone shows things small (502 dp wide) and reads slowly.
  await step('The app opens without flashes',async()=>{
    const www=path.join(__dirname,'..','www'),size={width:502,height:1116},c5=await b.newContext({viewport:size,screen:size,colorScheme:'light',isMobile:true,hasTouch:true});
    try{const q=await c5.newPage();q.on('pageerror',e=>errors.push('page error (opening): '+e.message));
      await q.route(/^https?:/,r=>{const u=new URL(r.request().url());if(u.origin!=='https://localhost')return r.abort();
        const f=path.join(www,decodeURIComponent(u.pathname));return f.startsWith(www+path.sep)&&fs.existsSync(f)?r.fulfill({path:f}):r.fulfill({status:404,body:''});});
      await q.addInitScript(()=>{window.__lmNoCheer=true;window.__lmNetStub=true;const o=window.__o={};
        localStorage.setItem('lm-boot',JSON.stringify({d:'#00FFFF',l:'#00A6A6',top:0,sh:1116}));
        const prefs=JSON.stringify({v:JSON.stringify({setupDone:true,theme:'light',accent:'#FF0000',profile:{name:'Slow'}})}),late=x=>new Promise(r=>setTimeout(()=>r(x),900));
        const own={Filesystem:{readFile:async({path})=>{const x=await late(path.includes('lm-prefs-v1')?prefs:null);if(!x)throw new Error('File does not exist');o.read=performance.now();return{data:x};}},
          Preferences:{get:async()=>({value:null})},WalkTracker:{status:async()=>({state:'idle'})},PhoneTheme:{get:async()=>({light:true})}};
        const Opening={background:async x=>{o.background=x;},done:async()=>{o.done=!document.getElementById('splash');},shown:async()=>{const r=document.getElementById('splash-logo').getBoundingClientRect(),k=screen.width/innerWidth;
          o.shown={k,w:r.width*k,y:(r.top+r.height/2)*k,bg:getComputedStyle(document.documentElement).backgroundColor};}};
        const plugin=n=>new Proxy({},{get:(_,m)=>m==='then'?undefined:m==='addListener'?async()=>({remove(){}}):(own[n]||{})[m]||(async()=>({}))});
        window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{Opening},registerPlugin:plugin};
        // what's under the loading screen as it starts to go
        const look=()=>{const s=document.getElementById('splash');if(s&&s.style.opacity==='0'){o.left={at:performance.now(),theme:document.documentElement.dataset.theme,
          pri:document.documentElement.style.getPropertyValue('--pri'),home:!!document.querySelector('.dock-tab')};return;}requestAnimationFrame(look);};look();});
      await q.goto('https://localhost/index.html');
      await q.waitForFunction(()=>window.__o.left&&'done' in window.__o,null,{timeout:15000});
      const o=await q.evaluate(()=>window.__o),s=o.shown,bad=m=>{throw new Error(m+': '+JSON.stringify(o));};
      if(!s)bad('the loading screen never said it was there');
      if(!(s.k>1.15))bad('the page should be shown bigger on this phone');
      if(Math.abs(s.w-160)>1||Math.abs(s.y-559.6)>1.5)bad('the logo is not where and as big as Android’s');
      if(s.bg!=='rgb(255, 255, 255)')bad('not white behind it in light mode');
      if(!o.done)bad('told Android too early that the loading screen has gone');
      if(!o.read||o.left.at<o.read)bad('the loading screen went before the saved data was read');
      if((o.background||{}).color!=='#F6FAFA')bad('an empty web view should have the app’s own colour');
      if(o.left.theme!=='light'||!o.left.home||!o.left.pri||/00FFFF|00A6A6/i.test(o.left.pri))bad('what it uncovered was not the app with its saved settings');
    }finally{await c5.close();}});
  await step('Saved to storage',async()=>{await W(1200);const ok=await p.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('fs:')));if(!ok)throw new Error('nothing was saved');});

  await b.close();
  console.log(steps.join('\n'));
  if(errors.length)console.log('\nErrors:\n'+errors.join('\n'));
  const failed=steps.filter(s=>s.startsWith('✗')).length+errors.length;
  console.log(failed?`\n${failed} problem(s) — tonight's build will not be published`:'\nAll checks passed');
  process.exit(failed?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
