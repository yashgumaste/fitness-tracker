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
  proNeeded:'This is part of Pro. See Settings → Pro (update the app from Google Play if there are no plans there).',
  meals:n=>`Today’s ${n} free meals are read. The AI reads ${n} more tomorrow, or as many as you eat with Pro.`,
  coach:n=>`The coach has done ${n} reviews today. It’s back at midnight.`,
  code:'That code doesn’t work. Check it, or ask Yash for a new link.',
  tries:'That’s a lot of tries today. Try again tomorrow, or ask Yash for a new link.',
  network:'Couldn’t reach the AI — try again.',
  setup:'The app’s AI isn’t working right now — try again later.'
};
const sha=t=>require('crypto').createHash('sha256').update(String(t)).digest('hex');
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
function makeHandler({verify,store,callClaude,now=()=>Date.now(),log=logger,owner=L.isOwner}){
  return async(req,res)=>{
    const send=(st,body)=>{res.status(st).json(body);};
    cors(req,res);
    if(req.method==='OPTIONS'){res.status(204).send('');return;}
    // an invite link opened in a browser (…/ai/pro/CODE): a page with the code and a button that opens the app
    if(req.method==='GET'){
      const c=L.tidyCode((String(req.path||'').match(/\/pro\/([\w-]{1,20})\/?$/)||[])[1]);
      if(L.okCode(c)&&c!==L.TRY_CODE){res.set('Cache-Control','no-store');res.status(200).type('html').send(L.invitePage(c));return;}
      return send(404,err('invalid_request_error','Nothing here'));
    }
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
    // Who has Pro: people Yash gave it to (the testers, the free list), and people who pay: the app sends its Google
    // Play purchase token, which store.isPro checks with Google
    if(body.op==='claim'||body.op==='free'){
      const code=L.tidyCode(body.op==='claim'?body.code:body.owner);
      // guessing codes: ten wrong ones a day for each phone, then no more until tomorrow
      if(!(await store.mayTry(id,day)))return send(429,err('slow_down',MSG.tries));
      const mine=owner(code);
      if(body.op==='claim'){
        if(mine)return send(200,{owner:true});
        const g=code===L.TRY_CODE?await store.tryPaid(id,t0):L.okCode(code)?await store.claim(id,code,t0):null;
        if(!g){await store.badTry(id,day,t0);return send(404,err('bad_code',MSG.code));}
      }else{
        if(!mine){await store.badTry(id,day,t0);return send(403,err('bad_code',MSG.code));}
        const r=await store.people(body.do,{code:L.tidyCode(body.code),name:L.cleanName(body.name)},t0);
        return r?send(200,r):send(400,err('invalid_request_error','That person isn’t on the list'));
      }
    }
    const token=String(req.get('x-pro-token')||'').slice(0,1000);
    const g=await store.gift(id,day,t0),trying=!!g&&g.kind==='try',gift=trying?null:g,paid=!gift&&token?await store.isPro(token,t0):null;
    const plan=L.planFor(cfg,{day,paid:paid&&paid.ok?paid:null,gift,trying});
    const pro=plan.plan==='pro';
    // a purchase Google couldn't be asked about has Pro meanwhile, but it may be made up: it counts like any phone,
    // under the ceiling for everyone, or a script could send a new one each time and spend without an end
    const sure=pro&&!(plan.why==='paid'&&paid.unsure);
    // someone who pays has one allowance on all their phones
    const who=sure&&plan.why==='paid'?paid.key:id;
    const allowance=used=>({plan:plan.plan,why:plan.why,used,limit:plan.perDay,resetsAt,...(cfg.paidFrom&&plan.plan==='early'?{paidFrom:cfg.paidFrom}:{}),
      ...(gift&&gift.kind==='tester'?{tag:gift.tag}:{}),...(paid&&paid.ok?{until:paid.until,renews:paid.renews}:{}),...(gift||!token?{}:{checked:!!(paid&&paid.ok)})});
    if(body.op==='status'||body.op==='claim')return send(200,{enabled:cfg.enabled!==false,allowance:allowance(await store.used(who,day))});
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
    const use=['meal','voice','coach'].includes(body.use)?body.use:null,cost=L.costOf(cfg,plan,c.tier,use);
    if(!cost)return send(402,err('pro_needed',MSG.proNeeded,{allowance:allowance(await store.used(who,day))}));
    // 3. the allowance: counted now, given back if the AI doesn't answer
    const tk=await store.take(who,day,{perDay:plan.perDay,perMinute:cfg.perMinute,globalPerDay:sure?Infinity:cfg.globalPerDay,now:t0,...cost});
    if(!tk.ok){
      const a={allowance:allowance(tk.used)};
      if(tk.reason==='minute')return send(429,err('slow_down',MSG.slow,a));
      if(tk.reason==='global')return send(429,err('busy_today',MSG.global,a));
      if(tk.reason==='use')return send(429,err(cost.field==='voice'?'slow_down':'daily_limit',cost.field==='coach'?MSG.coach(cost.max):MSG.daily(cost.max),{...a,use:cost.field}));
      return send(429,err('daily_limit',plan.plan==='free'?MSG.meals(plan.perDay):MSG.daily(plan.perDay),a));
    }
    // 4. Claude
    let r,text;
    try{r=await callClaude(c.req);text=await r.text();}
    catch(e){await store.giveBack(who,day,cost);log.error('claude unreachable',{why:String(e&&e.message||e).slice(0,160)});return send(502,err('upstream',MSG.network));}
    if(!r.ok){
      await store.giveBack(who,day,cost);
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

// Google Play about one purchase. The function's own Google account asks, and needs access to the app in Play Console
// (docs/PLAY_STORE.md, "Pro: paid"). A purchase nobody has acknowledged is refunded after 3 days: the app does that, and so does this.
let auth=null;
async function playSub(token,now){
  const {GoogleAuth}=require('google-auth-library');
  auth=auth||new GoogleAuth({scopes:['https://www.googleapis.com/auth/androidpublisher']});
  const base=`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${L.PKG}/purchases/`,t=encodeURIComponent(token);
  const headers={authorization:'Bearer '+await auth.getAccessToken(),'content-type':'application/json'};
  const r=await fetch(`${base}subscriptionsv2/tokens/${t}`,{headers,signal:AbortSignal.timeout(10e3)});
  if([400,404,410].includes(r.status))return{ok:false,until:0,renews:false};   // not a real purchase, or long over
  if(!r.ok)throw new Error(`Google Play answered ${r.status}: ${(await r.text()).slice(0,400)}`);
  const s=L.readSub(await r.json(),now);
  if(s.ok&&!s.ack)await fetch(`${base}subscriptions/${L.PRO_ID}/tokens/${t}:acknowledge`,{method:'POST',headers,body:'{}',signal:AbortSignal.timeout(10e3)}).catch(()=>{});
  return s;
}

// Firestore: config/ai (settings, editable in the console) and usage/{day} → {n}, usage/{day}/phones/{id} → {n, min, m};
// the counts expire after 30 days
function firestoreStore(db=getFirestore(),{playApi=playSub}={}){
  let cache=null,cacheAt=0,seeded=false;
  const dayRef=day=>db.collection('usage').doc(day),phoneRef=(day,id)=>dayRef(day).collection('phones').doc(id);
  return{
    async config(){
      if(cache&&Date.now()-cacheAt<60e3)return cache;
      let o={};try{const s=await db.collection('config').doc('ai').get();if(s.exists)o=s.data()||{};}catch(_){}
      cache={...L.DEFAULTS,...o};cacheAt=Date.now();return cache;
    },
    async used(id,day){const s=await phoneRef(day,id).get();return s.exists?(s.data().n||0):0;},
    take(id,day,{perDay,perMinute,globalPerDay,now,count=true,field=null,max=0}){
      const minute=Math.floor(now/60e3);
      return db.runTransaction(async tx=>{
        const [p,g]=await Promise.all([tx.get(phoneRef(day,id)),tx.get(dayRef(day))]);
        const pd=p.exists?p.data():{},n=pd.n||0,m=pd.min===minute?(pd.m||0):0,gn=g.exists?(g.data().n||0):0;
        const f=field?(pd[field]||0):0;
        if(count&&n>=perDay)return{ok:false,reason:'day',used:n};
        if(field&&f>=max)return{ok:false,reason:'use',used:n};
        if(m>=perMinute)return{ok:false,reason:'minute',used:n};
        if(gn>=globalPerDay)return{ok:false,reason:'global',used:n};
        // counts are deleted 30 days on (Firestore TTL on expireAt, see firestore.indexes.json)
        const expireAt=new Date(now+30*864e5);
        tx.set(phoneRef(day,id),{n:n+(count?1:0),...(field?{[field]:f+1}:{}),min:minute,m:m+1,at:now,expireAt},{merge:true});
        tx.set(dayRef(day),{n:gn+1,expireAt},{merge:true});
        return{ok:true,used:n+(count?1:0)};
      });
    },
    async giveBack(id,day,{count=true,field=null}={}){
      try{const b=db.batch();b.set(phoneRef(day,id),{...(count?{n:FieldValue.increment(-1)}:{}),...(field?{[field]:FieldValue.increment(-1)}:{})},{merge:true});b.set(dayRef(day),{n:FieldValue.increment(-1)},{merge:true});await b.commit();}catch(_){}
    },
    // ── Paying for Pro: the purchase token the app sends, checked with Google Play. The answer is kept in
    // pro/{hash of the token} (never the token itself) and asked again after 6 hours, or when the paid time runs out.
    async isPro(token,now){
      const key='pro-'+sha(token).slice(0,32),ref=db.collection('pro').doc(key),s=await ref.get(),had=s.exists?s.data():null;
      if(had&&now-had.at<(had.ok?6*36e5:10*60e3)&&(!had.ok||had.until>now))return{...had,key};
      let r;
      try{r=await playApi(token,now);}
      catch(e){
        // Google Play can't be asked (no access yet, or down): someone who has paid isn't turned away for that
        const why=String(e&&e.message||e).split(token).join('…').replace(/\s+/g,' ').slice(0,300);logger.error('play api',{why});
        // purchases can't be checked until it's fixed, so the server reports it itself (once an hour)
        try{await this.addReport('play-api',new Date(now).toISOString().slice(0,10),{msg:'Purchases can’t be checked with Google Play: '+why,where:'server',code:'play_api',
          store:'play',sig:'server|play_api|'+((/answered (\d+)/.exec(why)||[])[1]||'other')},now,{hourly:true});}catch(_){}
        if(had&&!had.ok)return{...had,key};
        return had?{...had,ok:had.until+3*864e5>now,key}:{ok:true,until:0,renews:true,at:now,key,unsure:true};
      }
      const d={ok:r.ok,until:r.until,renews:r.renews,at:now,expireAt:new Date(Math.max(now,r.until)+60*864e5)};
      await ref.set(d);return{...d,key};
    },
    // ── Free Pro: freePro/{code} → {name, kind: 'tester' or 'gift', phone (install id), at, last, removed}, and
    // proPhones/{install id} → {code}. The phone's own request finds its person; removing one works at the next request.
    async gift(id,day,now=Date.now()){
      if(!seeded){try{await this.seedTesters();seeded=true;}catch(e){logger.error('testers',{why:String(e&&e.message||e).slice(0,200)});}}
      const p=await db.collection('proPhones').doc(id).get();if(!p.exists)return null;
      if(p.data().tryUntil>now)return{kind:'try'};
      if(!p.data().code)return null;
      const ref=db.collection('freePro').doc(p.data().code),s=await ref.get(),g=s.exists?s.data():null;
      if(!g||g.removed||g.phone!==id)return null;
      if(g.last!==day)await ref.set({last:day},{merge:true});
      return{kind:g.kind,tag:ref.id.slice(0,4)};
    },
    // TRY_CODE: this phone sees the paid page for two hours; entered again, it's back to normal. Its own free Pro is kept
    async tryPaid(id,now){
      const ref=db.collection('proPhones').doc(id),s=await ref.get(),on=!(s.exists&&s.data().tryUntil>now);
      await ref.set({tryUntil:on?now+L.TRY_MS:0},{merge:true});return{kind:'try',on};
    },
    claim(id,code,now){
      const ref=db.collection('freePro').doc(code);
      return db.runTransaction(async tx=>{
        const s=await tx.get(ref),g=s.exists?s.data():null;
        if(!g||g.removed||(g.phone&&g.phone!==id&&!g.open))return null;   // a link works for one person
        tx.set(ref,{phone:id,open:false,claimed:now},{merge:true});tx.set(db.collection('proPhones').doc(id),{code});
        return{kind:g.kind};
      });
    },
    // Yash's page: the list, and add, rename, remove, give back, and again (the same person's link works on a new phone)
    async people(what,{code,name},now){
      const all=db.collection('freePro');let out={};
      if(what==='add'){
        if(!name)return null;
        const c=L.newCode();await all.doc(c).create({name,kind:'gift',phone:null,at:now});out={added:c};
      }else if(what!=='list'){
        const ch={rename:name&&{name},remove:{removed:true},restore:{removed:false},again:{open:true}}[what];
        if(!ch||!L.okCode(code)||!(await all.doc(code).get()).exists)return null;
        await all.doc(code).set(ch,{merge:true});
      }
      const s=await all.get();
      return{...out,people:s.docs.map(d=>{const g=d.data();return{code:d.id,name:g.name,kind:g.kind,at:g.at,used:!!g.phone,last:g.last||null,removed:!!g.removed};}).sort((a,b)=>b.at-a.at)};
    },
    // The testers: phones that used the Play version's AI before it was public (30 Dec 2026, 3:47 AM IST), when only the
    // testers' group could install it. The counts that show this are deleted after 30 days, so they're copied once.
    async seedTesters(){
      const done=db.collection('meta').doc('testers');if((await done.get()).exists)return;
      const ids=new Set();
      for(let t=Date.UTC(2026,11,6);t<=Date.UTC(2026,11,29);t+=864e5)
        for(const d of(await dayRef(new Date(t).toISOString().slice(0,10)).collection('phones').get()).docs)if(L.okInstall(d.id))ids.add(d.id);
      await db.runTransaction(async tx=>{
        if((await tx.get(done)).exists)return;
        for(const id of ids){const c=L.newCode();
          tx.set(db.collection('freePro').doc(c),{name:'Tester '+c.slice(0,4),kind:'tester',phone:id,at:Date.UTC(2026,11,29)});tx.set(db.collection('proPhones').doc(id),{code:c});}
        tx.set(done,{n:ids.size,at:Date.now()});
      });
      logger.info('testers kept',{n:ids.size});
    },
    async mayTry(id,day){const s=await db.collection('reportCount').doc('code-'+day+'-'+id).get();return!s.exists||(s.data().n||0)<10;},
    async badTry(id,day,now){await db.collection('reportCount').doc('code-'+day+'-'+id).set({n:FieldValue.increment(1),expireAt:new Date(now+2*864e5)},{merge:true});},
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
