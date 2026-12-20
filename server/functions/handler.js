// The request handler and the Firestore store of the app's AI server (index.js wires them to Google and Claude)
const {logger}=require('firebase-functions');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const L=require('./lib');

const MSG={
  appCheck:'This copy of the app couldn’t be checked with Google Play. Install or update it from Google Play, or use your own Claude key in Settings → AI.',
  daily:n=>`You’ve used today’s ${n} AI requests. They come back at midnight.`,
  slow:'That’s a lot of AI requests in a minute — wait a moment and try again.',
  global:'The app’s AI has reached today’s limit for everyone. It comes back at midnight, or use your own Claude key in Settings → AI.',
  paused:'The app’s AI is paused for now. You can use your own Claude key in Settings → AI meanwhile.',
  proNeeded:'This needs Pro.',
  network:'Couldn’t reach the AI — try again.',
  setup:'The app’s AI isn’t working right now — try again later.'
};
const err=(type,message,extra)=>({type:'error',error:{type,message},...(extra||{})});

// The app runs at https://localhost inside the phone's WebView (Capacitor)
const ORIGINS=['https://localhost','http://localhost'];
function cors(req,res){
  const o=req.get('origin');
  if(o&&ORIGINS.includes(o)){res.set('Access-Control-Allow-Origin',o);res.set('Vary','Origin');}
  res.set('Access-Control-Allow-Methods','POST, OPTIONS');
  res.set('Access-Control-Allow-Headers','content-type, x-firebase-appcheck, x-install-id, x-pro-token');
  res.set('Access-Control-Max-Age','3600');
}

// The request handler, with its outside world passed in (so the tests can run it without Google or Claude)
function makeHandler({verify,store,callClaude,now=()=>Date.now(),log=logger}){
  return async(req,res)=>{
    const send=(st,body)=>{res.status(st).json(body);};
    cors(req,res);
    if(req.method==='OPTIONS'){res.status(204).send('');return;}
    if(req.method!=='POST')return send(405,err('invalid_request_error','Use POST'));
    const cfg=await store.config();
    // 1. the genuine app from Google Play. With oneUseTokens on, each token works once (App Check replay
    //    protection): a token copied out of a real install can't be sent again with a made-up install id
    const tok=req.get('x-firebase-appcheck');
    try{if(!tok)throw new Error('no token');
      const v=await verify(tok,{consume:cfg.oneUseTokens===true});
      if(cfg.oneUseTokens===true&&v&&v.alreadyConsumed)throw new Error('token already used');}
    catch(e){log.warn('app check failed',{why:String(e&&e.message||e).slice(0,120)});return send(401,err('app_check',MSG.appCheck));}
    // 2. which phone (a random id the app made), and what it asks
    const id=req.get('x-install-id');
    if(!L.okInstall(id))return send(400,err('invalid_request_error','Missing install id'));
    if(req.rawBody&&req.rawBody.length>cfg.maxBytes)return send(413,err('invalid_request_error','That file is too big to send'));
    const body=req.body||{};
    const t0=now(),day=L.dayIST(t0),resetsAt=L.nextMidnightIST(t0);
    // Pro (later): the app sends its Google Play purchase token in x-pro-token, checked by store.isPro
    const plan=L.planFor(cfg,cfg.freeForAll?false:await store.isPro(req.get('x-pro-token')||''));
    const allowance=used=>({plan:plan.plan,used,limit:plan.perDay,resetsAt});
    if(body.op==='status')return send(200,{enabled:cfg.enabled!==false,allowance:allowance(await store.used(id,day))});
    // a problem report (the app's Report button): kept for the "App reports" workflow, which files it on GitHub
    if(body.op==='report'){
      const r=L.cleanReport(body.report);if(!r)return send(400,err('invalid_request_error','Nothing to report'));
      const n=await store.addReport(id,day,r,t0);
      return n===false?send(429,err('slow_down','That’s a lot of reports today — thank you, the developer has them.')):send(200,{ok:true});
    }
    if(body.op!=='ask')return send(400,err('invalid_request_error','Unknown op'));
    if(cfg.enabled===false)return send(503,err('paused',MSG.paused));
    const c=L.cleanAsk(body,cfg);
    if(!c.ok)return send(c.status,err('invalid_request_error',c.message));
    if(!(plan.perDay>0))return send(402,err('pro_needed',MSG.proNeeded,{allowance:allowance(0)}));
    // 3. the allowance: counted now, given back if the AI doesn't answer
    const tk=await store.take(id,day,{perDay:plan.perDay,perMinute:cfg.perMinute,globalPerDay:cfg.globalPerDay,now:t0});
    if(!tk.ok){
      const a={allowance:allowance(tk.used)};
      if(tk.reason==='minute')return send(429,err('slow_down',MSG.slow,a));
      if(tk.reason==='global')return send(429,err('busy_today',MSG.global,a));
      return send(429,err('daily_limit',MSG.daily(plan.perDay),a));
    }
    // 4. Claude
    let r,text;
    try{r=await callClaude(c.req);text=await r.text();}
    catch(e){await store.giveBack(id,day);log.error('claude unreachable',{why:String(e&&e.message||e).slice(0,160)});return send(502,err('upstream',MSG.network));}
    if(!r.ok){
      await store.giveBack(id,day);
      log.warn('claude error',{status:r.status,tier:c.tier,body:text.slice(0,300)});
      // the server's own key or credit: not something the person can fix, so not Claude's wording
      if(r.status===401||r.status===403||/credit balance/i.test(text)){
        // nobody can fix this from a phone: the server reports it itself (once an hour), so the developer hears of it
        try{await store.addReport('server',day,{msg:`The app's AI server: Claude answered ${r.status}: ${text.slice(0,200)}`,where:'server',code:'server_key',
          store:'play',sig:'server|server_key|'+r.status},t0,{hourly:true});}catch(_){}
        return send(503,err('setup',MSG.setup));}
      if(r.status===429)return send(503,err('overloaded_error','Claude is very busy right now — try again in a few minutes'));
      res.status(r.status).type('application/json').send(text);return;   // the app handles the rest (retries)
    }
    let d;try{d=JSON.parse(text);}catch(_){return send(502,err('upstream',MSG.network));}
    d.allowance=allowance(tk.used);
    log.info('ai',{tier:c.tier,in:d.usage&&d.usage.input_tokens,out:d.usage&&d.usage.output_tokens,used:tk.used,day});
    return send(200,d);
  };
}

// Firestore: config/ai (settings, editable in the console) and usage/{day} → {n}, usage/{day}/phones/{id} → {n, min, m};
// the counts expire after 30 days
function firestoreStore(db=getFirestore()){
  let cache=null,cacheAt=0;
  const dayRef=day=>db.collection('usage').doc(day),phoneRef=(day,id)=>dayRef(day).collection('phones').doc(id);
  return{
    async config(){
      if(cache&&Date.now()-cacheAt<60e3)return cache;
      let o={};try{const s=await db.collection('config').doc('ai').get();if(s.exists)o=s.data()||{};}catch(_){}
      cache={...L.DEFAULTS,...o};cacheAt=Date.now();return cache;
    },
    async used(id,day){const s=await phoneRef(day,id).get();return s.exists?(s.data().n||0):0;},
    take(id,day,{perDay,perMinute,globalPerDay,now}){
      const minute=Math.floor(now/60e3);
      return db.runTransaction(async tx=>{
        const [p,g]=await Promise.all([tx.get(phoneRef(day,id)),tx.get(dayRef(day))]);
        const pd=p.exists?p.data():{},n=pd.n||0,m=pd.min===minute?(pd.m||0):0,gn=g.exists?(g.data().n||0):0;
        if(n>=perDay)return{ok:false,reason:'day',used:n};
        if(m>=perMinute)return{ok:false,reason:'minute',used:n};
        if(gn>=globalPerDay)return{ok:false,reason:'global',used:n};
        // counts are deleted 30 days on (Firestore TTL on expireAt, see firestore.indexes.json)
        const expireAt=new Date(now+30*864e5);
        tx.set(phoneRef(day,id),{n:n+1,min:minute,m:m+1,at:now,expireAt},{merge:true});
        tx.set(dayRef(day),{n:gn+1,expireAt},{merge:true});
        return{ok:true,used:n+1};
      });
    },
    async giveBack(id,day){
      try{const b=db.batch();b.set(phoneRef(day,id),{n:FieldValue.increment(-1)},{merge:true});b.set(dayRef(day),{n:FieldValue.increment(-1)},{merge:true});await b.commit();}catch(_){}
    },
    // Pro (later): check the Google Play purchase token with the Play Developer API
    // (purchases.subscriptionsv2.get), keep the answer in pro/{sha256(token)} until it expires, and listen to Play's
    // real-time notifications (Pub/Sub) for renewals and cancellations. Until then nobody is Pro: everyone is early access.
    async isPro(token){return false;},
    // reports/{auto}: one per report (at most 10 a phone a day; the server's own, one an hour), deleted 30 days on;
    // the "App reports" workflow files the new ones (filed: false) on GitHub and marks them filed
    async addReport(id,day,r,now,{hourly}={}){
      const expireAt=new Date(now+30*864e5),hour=Math.floor(now/36e5);
      const lim=db.collection('reportCount').doc(day+'-'+String(id).slice(0,64));
      const ok=await db.runTransaction(async tx=>{const s=await tx.get(lim),d=s.exists?s.data():{};
        if(hourly?d.hour===hour:(d.n||0)>=10)return false;
        tx.set(lim,{n:(d.n||0)+1,hour,expireAt},{merge:true});return true;});
      if(!ok)return false;
      await db.collection('reports').add({...r,phone:require('crypto').createHash('sha256').update(String(id)).digest('hex').slice(0,10),day,at:now,filed:false,expireAt});
      return true;
    }
  };
}

module.exports={makeHandler,firestoreStore,cors,MSG};
