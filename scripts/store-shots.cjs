// Google Play store screenshots (1080×2160, light and dark) from a built www/ with the smoke test's sample data,
// and a fuller coach review. Build the Play version first (STORE=play node scripts/build-web.cjs), then:
//   PW_PATH=… CHROME=… node scripts/store-shots.cjs . /tmp/store
// docs/play/ holds the ones in the listing (dark: Today, Tummy, Food, coach, Steps, by the hour, Pro, the Tummy sheet).
const path=require('path'),fs=require('fs');
const {chromium}=require(process.env.PW_PATH||'playwright');
const repo=process.argv[2],out=process.argv[3];fs.mkdirSync(out,{recursive:true});
const src=fs.readFileSync(path.join(repo,'tests','smoke.cjs'),'utf8');
const a=src.indexOf('await p.addInitScript(()=>{')+'await p.addInitScript('.length,b=src.indexOf('\n  await p.goto(');
const initSrc=src.slice(a,b).replace(/\);\s*$/,'');   // the ()=>{…} sample data and fake AI
(async()=>{
  const br=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
  for(const theme of ['dark','light']){
    const ctx=await br.newContext({viewport:{width:360,height:720},deviceScaleFactor:3,timezoneId:'Asia/Kolkata',isMobile:true,hasTouch:true,colorScheme:theme});
    const p=await ctx.newPage();
    p.on('pageerror',e=>console.log('page error',e.message));
    const blank=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64');
    await p.route(/tile\.openstreetmap\.org|raw\.githubusercontent\.com/,r=>r.fulfill({status:200,contentType:'image/png',body:blank}));
    await p.clock.setFixedTime(new Date('2026-11-09T20:30:00+05:30'));
    await p.addInitScript(eval(initSrc));
    // set up already, as the first-time setup leaves it (its screens change too often to drive here)
    await p.addInitScript(theme=>{localStorage.setItem('lm-seen-version','1.99');window.__lmNoCheer=true;
      localStorage.setItem('lm-prefs-v1',JSON.stringify({theme,proIntro:1,setupDone:true,dayStart:'07:00',aiShare:true,aiShareAt:Date.now(),
        profile:{name:'Aditi',gender:'female',goal:'lose',activity:'light'},goalsSet:true,
        goals:{calMin:1500,calMax:1700,protein:100,steps:10000,floors:10,walkSteps:3400,walkKm:2,walkMin:30,water:2500}}));},theme);
    await p.goto('file://'+path.join(repo,'www','index.html'));await p.waitForTimeout(1500);
    const W=ms=>p.waitForTimeout(ms||400);
    const click=async(sel,txt)=>{await p.evaluate(([s,t])=>{const e=[...document.querySelectorAll(s)].find(e=>e.textContent.includes(t));e&&e.click();},[sel,txt]);await W();};
    await W(1200);
    await p.evaluate(()=>{const x=document.querySelector('.top-pill [aria-label^="Not now"],.top-pill [aria-label="Dismiss"]');x&&x.click();});
    // passing prompts (the floating pills, island tips) aren't part of the screens; a fuller coach review
    await p.addStyleTag({content:'.top-pill,.fab-tip,.x-snack{display:none!important}'});
    await p.evaluate(()=>{const f0=window.fetch;window.fetch=async(u,o)=>{const body=String(o&&o.body||'');
      if(/reviewing one whole day/.test(body)){const t=JSON.stringify({rating:'✅ Solid day',
        summary:'10,120 steps with a brisk morning walk, and under your calories. Protein was the one gap: 34 g of 100.',
        food_insight:'Poha and the dal-chapati lunch were light and balanced, but protein stayed low all day. Make dinner protein-first: paneer bhurji or 2 eggs with dal, and keep rice to half a katori.',
        walk_insight:'Morning walk: 2.9 km in 39 min (13:27 min/km, 4.5 km/h) at 112 steps a minute, a steady brisk pace. The evening stroll added 1.2 km. Both are above your 7-day average.',
        workout_insight:null,body_insight:'7 h 10 min of sleep. Water came late: most of it after 4 PM.',
        top_win:'Two walks and your step goal done before 7 PM.',focus_next:'Protein at every meal: aim for 20 g at breakfast.',recovery_tip:'Stretch your calves for 5 minutes before bed.',
        tomorrow:{Breakfast:'Besan chilla with a katori of curd: about 20 g protein.',Lunch:'2 chapati, dal, sabji and a bowl of sprouts.',Snack:'Roasted chana or buttermilk at 5 PM.',
          Dinner:'Paneer bhurji, 1 chapati and salad, done by 8:30 PM.',walk_morning:'Same route; try 12:45 min/km.',walk_second:'15 minutes after dinner.',keep:[],
          water:'500 ml before 10 AM.',move:'Stand up for a few minutes every hour after lunch.'}});
        return{ok:true,status:200,clone(){return this;},text:async()=>t,json:async()=>({content:[{type:'text',text:t}],usage:{input_tokens:1,output_tokens:1}})};}
      return f0(u,o);};});
    const snap=async n=>{await W(3200);await p.screenshot({path:path.join(out,`${n}-${theme}.png`)});};
    const tab=async i=>{await p.evaluate(i=>document.querySelectorAll('.dock-tab')[i].click(),i);await W(700);};
    await snap('1-home');
    await tab(1);await snap('2-food');
    await p.evaluate(()=>window.__lmLogOpen('coach'));await W(1500);await snap('3-coach');
    await p.evaluate(()=>{const b=document.querySelector('.dock-pill.bar [aria-label=Back]');b&&b.click();});await W(600);
    await tab(0);await p.click('[aria-label="Steps and walks"]');await W(900);await snap('4-steps');
    await p.evaluate(()=>window.scrollTo(0,520));await snap('5-steps-hours');
    await p.evaluate(()=>window.scrollTo(0,0));await p.click('[aria-label="Back"]');await W(600);
    await tab(3);await snap('6-progress');
    await tab(4);await p.click('[data-pro-banner]');await W(800);await snap('7-pro');
    // Tummy, just after lunch: how full you are, when you'll be hungry and when to have the snack
    await p.evaluate(()=>{const b=document.querySelector('[aria-label="Back to settings"]');b&&b.click();});await W(400);
    await p.evaluate(()=>{const f0=window.fetch;window.fetch=async(u,o)=>{const body=String(o&&o.body||'');
      if(/Rest of today plan/.test(body)){const t=JSON.stringify({headline:'A protein snack before you get hungry, then a light dinner',
        meals:[{meal:'Snack',by:'5:00 PM',eat:'1 bowl sprouts chaat, 1 glass buttermilk',kcal:270,protein:16},{meal:'Dinner',by:'8:30 PM',eat:'1 chapati, 1 katori dal, small katori paneer bhurji, salad',kcal:330,protein:24}],tip:'Water through the afternoon keeps hunger honest'});
        return{ok:true,status:200,clone(){return this;},text:async()=>t,json:async()=>/generativelanguage/.test(String(u))?{candidates:[{content:{parts:[{text:t}]}}],usageMetadata:{promptTokenCount:1,candidatesTokenCount:1}}:({content:[{type:'text',text:t}],usage:{input_tokens:1,output_tokens:1}})};}
      return f0(u,o);};});
    await p.clock.setFixedTime(new Date('2026-11-09T14:15:00+05:30'));await tab(1);await W(1500);
    await p.evaluate(()=>{const e=document.querySelector('[data-rod]');if(e){window.scrollTo(0,e.getBoundingClientRect().top+window.scrollY-90);}});await snap('8-tummy');
    await p.click('[data-tummy-gauge]');await W(900);await snap('9-tummy-sheet');
    await ctx.close();
  }
  await br.close();
})();
