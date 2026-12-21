// The app's AI server, the parts with no Google or network code (so they're easy to test):
// checking a request, which model it gets, the allowance and the day it counts in.

// The app asks with a tier, never a model: meal maths is 'fast' (Haiku), coaching is 'smart' (Sonnet)
const MODELS={fast:'claude-haiku-5-5',smart:'claude-sonnet-5-5'};

// Defaults; Firestore's config/ai document overrides any of these without a redeploy (see server/README.md)
const DEFAULTS={
  enabled:true,        // false pauses the app's AI for everyone (the app says so)
  freeForAll:true,     // early access: everyone gets the Pro allowance, free
  perDay:40,           // AI requests a day for each phone while freeForAll (or on Pro)
  freePerDay:0,        // later, once Pro is paid: what someone without Pro gets
  perMinute:8,         // bursts from one phone
  globalPerDay:800,    // all phones together: a ceiling on the day's cost whatever happens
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

// Who gets how much. Pro isn't sold yet: while freeForAll, everyone is on early access with the full allowance.
// Later the app sends its Google Play purchase token and isPro(token) checks it (see index.js).
function planFor(cfg,isPro){
  if(cfg.freeForAll)return{plan:'early',perDay:cfg.perDay};
  return isPro?{plan:'pro',perDay:cfg.perDay}:{plan:'free',perDay:cfg.freePerDay};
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
module.exports={MODELS,DEFAULTS,dayIST,nextMidnightIST,cleanAsk,planFor,okInstall,okBlock,cleanReport};
