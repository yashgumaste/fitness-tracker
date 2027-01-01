// The app's AI server, the parts with no Google or network code (so they're easy to test):
// checking a request, which model it gets, the allowance and the day it counts in.

// The app asks with a tier, never a model: meal maths is 'fast' (Haiku), coaching is 'smart' (Sonnet)
const MODELS={fast:'claude-haiku-5-5',smart:'claude-sonnet-5-5'};

// Defaults; Firestore's config/ai document overrides any of these without a redeploy (see server/README.md)
const DEFAULTS={
  enabled:true,        // false pauses the app's AI for everyone (the app says so)
  freeForAll:true,     // early access: everyone gets the Pro allowance, free (until paidFrom, if that's set)
  paidFrom:'2027-01-08', // Yash, 1 Jan 2027. 'YYYY-MM-DD' (IST): the day Pro becomes paid. The app gives notice until then, and it switches by itself
  perDay:40,           // AI requests a day for each phone while freeForAll (or on Pro)
  freePerDay:3,        // once Pro is paid: meals a day the AI reads for someone without Pro (nothing else)
  freeVoicePerDay:6,   // and how often it checks their spoken words for misheard ones
  coachPerDay:3,       // once Pro is paid: day reviews a day on Pro (they cost the most)
  smartPerDay:6,       // and everything else that needs the bigger model (weekly review, races)
  perMinute:8,         // bursts from one phone
  globalPerDay:800,    // all phones without Pro together: a ceiling on the day's cost whatever happens
  oneUseTokens:false,  // true: each App Check token works once (needs the app that sends a new one each time: Play builds from 21 Dec 2026)
  maxTokens:8192,
  maxBytes:9*1024*1024 // a photo or PDF of a prescription is the biggest thing the app sends
};

// The app's day is India's: allowances reset at midnight IST
const IST=5.5*3600e3;
function dayIST(now=Date.now()){return new Date(now+IST).toISOString().slice(0,10);}
function nextMidnightIST(now=Date.now()){const d=new Date(now+IST);d.setUTCHours(24,0,0,0);return d.getTime()-IST;}

const isObj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const IMG=['image/jpeg','image/png','image/webp','image/gif'];

// One content block from the app: text, a photo or a PDF (base64). Anything else is refused.
function okBlock(b){
  if(!isObj(b))return false;
  if(b.type==='text')return typeof b.text==='string';
  if(b.type==='image')return isObj(b.source)&&b.source.type==='base64'&&IMG.includes(b.source.media_type)&&typeof b.source.data==='string';
  if(b.type==='document')return isObj(b.source)&&b.source.type==='base64'&&b.source.media_type==='application/pdf'&&typeof b.source.data==='string';
  return false;
}

// What the app sent → the request Claude gets, or why it can't go. Only what the app itself uses gets through:
// the model is chosen here, the length is capped, and the only tool is a short web search (finding a race).
function cleanAsk(input,cfg=DEFAULTS){
  const bad=m=>({ok:false,status:400,message:m});
  if(!isObj(input))return bad('Bad request');
  const tier=input.tier;
  if(!MODELS[tier])return bad('Unknown tier');
  const b=input.body;
  if(!isObj(b))return bad('Missing body');
  const max=Math.floor(+b.max_tokens);
  if(!(max>=1&&max<=cfg.maxTokens))return bad('max_tokens out of range');
  const msgs=b.messages;
  if(!Array.isArray(msgs)||!msgs.length||msgs.length>8)return bad('Bad messages');
  for(const m of msgs){
    if(!isObj(m)||!['user','assistant'].includes(m.role))return bad('Bad message');
    if(typeof m.content==='string'){if(!m.content.trim())return bad('Empty message');}
    else if(!Array.isArray(m.content)||!m.content.length||m.content.length>12||!m.content.every(okBlock))return bad('Bad message content');
  }
  const req={model:MODELS[tier],max_tokens:max,messages:msgs};
  if(b.system!=null){if(typeof b.system!=='string'||b.system.length>20000)return bad('Bad system');req.system=b.system;}
  if(b.tools!=null){
    if(!Array.isArray(b.tools)||b.tools.length!==1)return bad('Bad tools');
    const t=b.tools[0];
    if(!isObj(t)||!/^web_search_\d+$/.test(t.type||'')||t.name!=='web_search')return bad('Only web search is allowed');
    req.tools=[{type:t.type,name:'web_search',max_uses:Math.max(1,Math.min(5,Math.floor(+t.max_uses)||5))}];
  }
  // the app's per-model settings (thinking, effort): passed on as they are, if they're plain settings
  if(b.thinking!=null){if(!isObj(b.thinking)||typeof b.thinking.type!=='string')return bad('Bad thinking');req.thinking=b.thinking;}
  if(b.output_config!=null){if(!isObj(b.output_config))return bad('Bad output_config');req.output_config=b.output_config;}
  return{ok:true,tier,req};
}

// Is Pro still free for everyone on this day? (freeForAll, until the day in paidFrom)
const isEarly=(cfg,day)=>!!cfg.freeForAll&&!(/^\d{4}-\d{2}-\d{2}$/.test(cfg.paidFrom||'')&&day>=cfg.paidFrom);
// Who gets how much. Early access: everyone, the full allowance. After it: Pro is for people who pay (paid: what Google
// Play said about their purchase) and people Yash gave it to (gift: the testers and the free list); others get a few meals.
function planFor(cfg,{day='',paid=null,gift=null,trying=false}={}){
  const why=gift?gift.kind:paid?'paid':null;
  if(isEarly(cfg,day)&&!trying)return{plan:'early',why,perDay:cfg.perDay};
  return why?{plan:'pro',why,perDay:cfg.perDay}:{plan:'free',why:null,perDay:cfg.freePerDay};
}
// What a request counts against, or null if this plan doesn't have it. use: what the app wants the AI for ('meal',
// 'voice', 'coach'); versions from before Pro was paid don't say, and their quick requests count as meals.
//   count: whether it counts in the day's allowance; field/max: a limit of its own as well
function costOf(cfg,plan,tier,use){
  if(plan.plan==='early')return{count:true};
  if(plan.plan==='pro')return tier!=='smart'?{count:true}:use==='coach'?{count:true,field:'coach',max:cfg.coachPerDay}:{count:true,field:'smart',max:cfg.smartPerDay};
  if(tier!=='fast'||!(plan.perDay>0))return null;
  if(use==='voice')return{count:false,field:'voice',max:cfg.freeVoicePerDay};
  return !use||use==='meal'?{count:true}:null;
}

// ── Free Pro: codes Yash gives out, one for each person (no letters that look like digits) ──
const ALPHA='ABCDEFGHJKMNPQRSTVWXYZ23456789';
const newCode=(rand=n=>require('crypto').randomInt(n))=>Array.from({length:8},()=>ALPHA[rand(ALPHA.length)]).join('');
const tidyCode=c=>String(c||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,40);
const showCode=c=>c.length===8?c.slice(0,4)+'-'+c.slice(4):c;
const okCode=c=>new RegExp(`^[${ALPHA}]{8}$`).test(c);
// Yash's own code opens the list of people. Only its SHA-256 is here: the code is 98 random bits, so it can't be guessed
const OWNER_HASH='29545f57fb8e0b8a6d60e82f7e796453c82bc46abd218e390cbc88e8b833afd1';
function isOwner(code,hash=OWNER_HASH){
  const c=require('crypto'),h=c.createHash('sha256').update(tidyCode(code)).digest();
  return c.timingSafeEqual(h,Buffer.from(hash,'hex'));
}
// Trying the paid page before Pro is paid (docs/PLAY_STORE.md, "Pro: paid"): this code shows it on one phone for two hours,
// or until it's entered again. Not a secret: it gives nothing, it only takes free Pro away for a while.
const TRY_CODE='TESTPAYS',TRY_MS=2*3600e3;
const cleanName=n=>String(n||'').replace(/[\u0000-\u001f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,40);

// What Google Play says about a purchase (purchases.subscriptionsv2.get) → is it Pro now, and until when.
// Cancelled still counts until the paid time runs out; on hold, paused, pending and expired don't.
const PRO_ID='pro';
function readSub(d,now){
  const line=((d&&d.lineItems)||[]).filter(l=>l.productId===PRO_ID).sort((a,b)=>Date.parse(b.expiryTime||0)-Date.parse(a.expiryTime||0))[0];
  const until=line?Date.parse(line.expiryTime||'')||0:0;
  const ok=until>now&&['SUBSCRIPTION_STATE_ACTIVE','SUBSCRIPTION_STATE_CANCELED','SUBSCRIPTION_STATE_IN_GRACE_PERIOD'].includes(d.subscriptionState);
  return{ok,until,renews:!!(line&&line.autoRenewingPlan&&line.autoRenewingPlan.autoRenewEnabled),ack:d&&d.acknowledgementState!=='ACKNOWLEDGEMENT_STATE_PENDING'};
}

// The page behind an invite link: opens the app with the code, or Google Play if it isn't installed yet
const PKG='com.yashgumaste.fitnesstracker';
function invitePage(code){
  const c=showCode(code),play=`https://play.google.com/store/apps/details?id=${PKG}`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Yash Fit Pro, free for you</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:17px/1.5 system-ui,sans-serif;background:#041414;color:#e9f6f5}main{max-width:340px;padding:28px 22px;text-align:center}h1{font-size:27px;line-height:1.15;margin:0 0 10px}p{color:#a9bfbd;margin:0 0 20px}.c{font-size:30px;font-weight:800;letter-spacing:.06em;background:#0f2323;border-radius:22px;padding:16px;margin:0 0 20px}a{display:block;border-radius:28px;padding:15px;font-weight:750;text-decoration:none;margin:0 0 12px}.a{background:#00fdf0;color:#002b29}.b{border:2px solid #2d4a49;color:#e9f6f5}</style></head>
<body><main><h1>Yash Fit Pro, free for you</h1><p>Install the app first, then come back and tap the second button.</p><div class="c">${c}</div>
<a class="b" href="${play}">1. Get it on Google Play</a><a class="a" href="intent://pro/${code}#Intent;scheme=yashfit;package=${PKG};S.browser_fallback_url=${encodeURIComponent(play)};end">2. Open Yash Fit</a>
<p>If nothing opens, type the code in the app: Settings → Pro → I have a code.</p></main></body></html>`;
}

// The phone's id: a random id the app made when it was installed (nothing about the person)
const okInstall=id=>typeof id==='string'&&/^[A-Za-z0-9-]{8,64}$/.test(id);

// A problem report from the app (its Report button): only short plain fields, nothing else kept. Anything in quotes
// (a food's name) and anything that looks like a key is taken out, as the app does too. sig groups the same fault.
const REPORT_FIELDS={msg:300,where:60,code:40,ver:16,store:10,ai:12,models:24,android:12,webview:8,screen:16,at:20};
function cleanReport(input){
  if(!input||typeof input!=='object')return null;
  const r={};
  for(const [k,n] of Object.entries(REPORT_FIELDS)){const v=input[k];if(v==null)continue;
    r[k]=String(v).replace(/[\u0000-\u001f]/g,' ').replace(/[“"‘][^”"’]*[”"’]/g,'“…”').replace(/sk-ant-[\w-]+/g,'sk-ant-…').replace(/AIza[\w-]+/g,'AIza…').trim().slice(0,n);}
  if(!r.msg)return null;
  r.sig=[r.where||'',r.code||'',r.msg.replace(/\d+/g,'#').replace(/\s+/g,' ').slice(0,80)].join('|');
  return r;
}
module.exports={MODELS,DEFAULTS,dayIST,nextMidnightIST,cleanAsk,isEarly,planFor,costOf,okInstall,okBlock,cleanReport,newCode,tidyCode,showCode,okCode,isOwner,TRY_CODE,TRY_MS,cleanName,readSub,invitePage,PRO_ID,PKG};
