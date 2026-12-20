// Speed check for the weekly review: opens the built app (www/) in a phone-sized headless Chrome (412×915, CPU slowed
// 4× like a mid-range phone) with a week of sample data, and measures
//   - cold load: from opening the page to the first screen (Home's tabs) drawn
//   - tab switch: tapping each tab (Home, Food, Fitness, Progress, Settings) to the next frame drawn (3 rounds, median)
//   - Home scroll: the total of long tasks (over 50 ms) while scrolling Home from top to bottom, plain and with
//     Carousel Home on
//   - bundle: the built www/index.html and native.js, raw and gzipped
// Runs 3 times and prints the medians as JSON (the review keeps them in docs/review/perf.json).
//   node tests/perf.cjs      (PW_PATH=/path/to/playwright CHROME=/path/to/chrome for a local Playwright)
//   WWW=/other/www: time another build (e.g. last week's, from a git worktree); RUNS=n; PERF_DEBUG=1: each run's numbers
const path=require('path'),fs=require('fs'),zlib=require('zlib');
const {chromium}=require(process.env.PW_PATH||'playwright');
const RUNS=+process.env.RUNS||3,THROTTLE=4;
const www=path.resolve(process.env.WWW||path.join(__dirname,'..','www')),url='file://'+path.join(www,'index.html');
const median=a=>{const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};
const r1=x=>Math.round(x*10)/10;
const TABS=['home','diet','fitness','progress','settings'];

// a week of meals, walks, steps and weight (the same sample data as the smoke test), the AI turned off
function seed(){
  const at=(d,h)=>new Date(`${d}T${h}:00+05:30`).toISOString();
  const it=(n,c,pr,cb,f)=>[{name:n,calories:c,protein:pr,carbs:cb,fat:f}];
  if(!localStorage.getItem('lm-diet-v1')){
    const diet=[];let id=1;
    for(let i=6;i>=0;i--){const d=new Date('2026-11-09T12:00:00+05:30');d.setDate(d.getDate()-i);const k=d.toLocaleDateString('en-CA');
      diet.push({id:id++,food:'Poha with peanuts',mealType:'Breakfast',timestamp:at(k,'09:10'),emoji:'🍲',items:it('poha',380,8,60,12)});
      diet.push({id:id++,food:'2 chapati, dal, matki usal',mealType:'Lunch',timestamp:at(k,'13:40'),emoji:'🍛',items:it('lunch',620,26,80,18)});}
    localStorage.setItem('lm-diet-v1',JSON.stringify(diet));
    const walks={};for(let i=0;i<7;i++){const d=new Date('2026-11-09T12:00:00+05:30');d.setDate(d.getDate()-i);const k=d.toLocaleDateString('en-CA');
      walks[k]={morning:{from:'06:15',to:'06:45',steps:'3400',km:'2.1'},dayTotal:'9000'};}
    localStorage.setItem('lm-walk-v1',JSON.stringify(walks));
    const b=Array(144).fill(0);for(let i=48;i<126;i++)b[i]=(i*37)%9===0?160:40;
    localStorage.setItem('lm-steps-v1',JSON.stringify({'2026-11-09':{b,at:Date.now()}}));
    localStorage.setItem('lm-weight-v1',JSON.stringify({'2026-11-06':79.1,'2026-11-09':78.8}));
  }
  window.__lmNoCheer=true;window.__lmNetStub=true;
  // no network: the AI and pictures fail at once (nothing here measures them)
  window.fetch=async()=>{throw new TypeError('offline (perf test)');};
  // when the first screen is drawn: the tabs are on the page
  window.__firstRender=null;
  new MutationObserver((_,o)=>{if(!window.__firstRender&&document.querySelector('.dock-tab')){
    requestAnimationFrame(()=>{window.__firstRender=performance.now();});o.disconnect();}}).observe(document,{childList:true,subtree:true});
  window.__long=[];
  try{new PerformanceObserver(l=>{for(const e of l.getEntries())window.__long.push(e.duration);}).observe({type:'longtask',buffered:true});}catch(_){}
}

async function newPage(b,state){
  const ctx=await b.newContext({viewport:{width:412,height:915},deviceScaleFactor:1,timezoneId:'Asia/Kolkata',isMobile:true,hasTouch:true});
  const p=await ctx.newPage();
  await p.route(/^https?:/,r=>r.abort());
  await p.clock.setFixedTime(new Date('2026-11-09T20:30:00+05:30'));
  if(state)await p.addInitScript(s=>{if(!sessionStorage.getItem('perf-seeded')){for(const [k,v] of Object.entries(s))localStorage.setItem(k,v);sessionStorage.setItem('perf-seeded','1');}},state);
  await p.addInitScript(seed);
  const cdp=await ctx.newCDPSession(p);await cdp.send('Emulation.setCPUThrottlingRate',{rate:THROTTLE});
  return{ctx,p};
}

// once: go through the first-time setup and keep what it saved, so each run opens straight on Home
async function setupState(b){
  const {ctx,p}=await newPage(b,null);
  await p.goto(url);await p.waitForTimeout(1500);
  const click=async(sel,txt)=>{await p.evaluate(([s,t])=>{const e=[...document.querySelectorAll(s)].find(e=>e.textContent.includes(t));if(!e)throw new Error('setup: no '+t);e.click();},[sel,txt]);await p.waitForTimeout(300);};
  const has=t=>p.evaluate(t=>document.body.innerText.includes(t),t);
  await click('.x-btn','Let’s go');
  await p.fill('input[aria-label="Your name"]','Tester');await click('.x-card','A woman');
  await p.fill('input[aria-label="Your age in years"]','34');await click('.x-btn','Next');
  await p.fill('input[aria-label="Height in cm"]','165');await p.fill('input[aria-label="Weight in kg"]','62');await click('.x-btn','Next');
  await click('.x-card','Lose fat');await click('.x-btn','Next');
  await click('[data-setup-day] .x-chip','7 AM');await click('.x-btn','Next');
  for(let i=0;i<3&&!(await has('all set'));i++)await click('.x-btn','Next');
  if(await has('Skip the tour'))await click('.x-btn','Skip the tour');
  else{await click('.x-btn','Show me around');for(let i=0;i<8&&await p.$('.tour');i++){await p.evaluate(()=>{const b=[...document.querySelectorAll('.tour .x-btn')].pop();b&&b.click();});await p.waitForTimeout(300);}}
  await p.waitForTimeout(1500);
  const s=await p.evaluate(()=>{const o={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);o[k]=localStorage.getItem(k);}return o;});
  await ctx.close();return s;
}

async function once(b,state){
  const {ctx,p}=await newPage(b,state);
  const out={};
  await p.goto(url);
  await p.waitForFunction(()=>window.__firstRender!=null,null,{timeout:60000});
  out.coldLoadMs=await p.evaluate(()=>window.__firstRender);
  await p.waitForTimeout(3000);   // let the first screen settle
  if(await p.$('.tour')||!(await p.$('.dock-tab')))throw new Error('Home did not open straight away');
  // tab switches: Home → Food → Fitness → Progress → Settings → Home, each to the next drawn frame
  // three rounds, the median of each tab (one switch alone swings a lot)
  const tm={};
  for(let round=0;round<3;round++)for(const i of [1,2,3,4,0]){
    // (tabs change inside a view transition, so wait for the tapped tab to be the open one, then its frame)
    const ms=await p.evaluate(i=>new Promise(res=>{const t=performance.now(),el=()=>document.querySelectorAll('.dock-tab')[i];el().click();
      const look=()=>{const e=el();if(e&&e.classList.contains('on'))requestAnimationFrame(()=>setTimeout(()=>res(performance.now()-t),0));else requestAnimationFrame(look);};look();}),i);
    (tm[TABS[i]]=tm[TABS[i]]||[]).push(ms);await p.waitForTimeout(1200);
  }
  out.tabMs=Object.fromEntries(TABS.map(t=>[t,median(tm[t])]));
  // Home scroll: wheel down to the bottom in steps, adding up the long tasks
  await p.waitForTimeout(1000);out.loadLongTasks=await p.evaluate(()=>window.__long.length);await p.evaluate(()=>{window.__long=[];});
  await p.mouse.move(206,450);
  for(let i=0;i<30;i++){await p.mouse.wheel(0,220);await p.waitForTimeout(60);}
  await p.waitForTimeout(800);
  out.homeScrolledPx=await p.evaluate(()=>Math.round(window.scrollY||document.scrollingElement.scrollTop));
  out.homeScrollLongTaskMs=await p.evaluate(()=>window.__long.reduce((a,x)=>a+x,0));
  // the same with Carousel Home on (Settings → Look & feel; off by default): every scroll frame moves the cards
  await p.evaluate(()=>{const k='lm-prefs-v1',o=JSON.parse(localStorage.getItem(k)||'{}');o.homeCarousel=true;localStorage.setItem(k,JSON.stringify(o));});
  await p.reload();await p.waitForFunction(()=>window.__firstRender!=null,null,{timeout:60000});await p.waitForTimeout(3000);
  if(!(await p.$('[data-home-carousel]'))){out.carouselScrollLongTaskMs=null;await ctx.close();return out;}   // an older build without it
  await p.evaluate(()=>{window.__long=[];});await p.mouse.move(206,450);
  for(let i=0;i<30;i++){await p.mouse.wheel(0,220);await p.waitForTimeout(60);}
  await p.waitForTimeout(1200);
  out.carouselScrollLongTaskMs=await p.evaluate(()=>window.__long.reduce((a,x)=>a+x,0));
  await ctx.close();return out;
}

(async()=>{
  const b=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
  const state=await setupState(b);if(process.env.PERF_STATE)fs.writeFileSync(process.env.PERF_STATE,JSON.stringify(state));
  const runs=[];for(let i=0;i<RUNS;i++)runs.push(await once(b,state));if(process.env.PERF_DEBUG)console.error(JSON.stringify(runs));
  await b.close();
  const size=f=>{const d=fs.readFileSync(path.join(www,f));return{kb:r1(d.length/1024),gzKb:r1(zlib.gzipSync(d).length/1024)};};
  const res={coldLoadMs:r1(median(runs.map(r=>r.coldLoadMs))),
    tabMs:Object.fromEntries(TABS.map(t=>[t,r1(median(runs.map(r=>r.tabMs[t])))])),
    homeScrollLongTaskMs:r1(median(runs.map(r=>r.homeScrollLongTaskMs))),
    carouselScrollLongTaskMs:runs.some(r=>r.carouselScrollLongTaskMs==null)?null:r1(median(runs.map(r=>r.carouselScrollLongTaskMs))),
    bundle:{'index.html':size('index.html'),'native.js':size('native.js')},
    setup:{viewport:'412x915',cpuThrottle:THROTTLE,runs:RUNS}};
  console.log(JSON.stringify(res,null,2));
})().catch(e=>{console.error(e);process.exit(1);});
