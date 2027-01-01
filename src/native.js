/* ════════════════════════════════════════════════════════════════════
   Native bridge for the Android app (Capacitor).
   Gives the app the same storage API it had as a Claude artifact
   (window.claude.use('db') / 'user'), plus AI with your own API key,
   water reminders, backup sharing, the back button and system bars.
   Everything falls back to plain browser behaviour when Capacitor is absent,
   so the page still runs in a desktop browser for testing.
════════════════════════════════════════════════════════════════════ */
(function(){
  const Cap=window.Capacitor;
  const isNative=!!(Cap&&Cap.isNativePlatform&&Cap.isNativePlatform());
  const plug=n=>{if(!isNative)return null;try{return (Cap.Plugins&&Cap.Plugins[n])||Cap.registerPlugin(n);}catch(_){return null;}};
  const FS=plug('Filesystem'),Prefs=plug('Preferences'),LN=plug('LocalNotifications'),Share=plug('Share'),
        AppP=plug('App'),Browser=plug('Browser'),StatusBar=plug('StatusBar');

  /* ── Storage: one JSON file per document in the app's private data folder ── */
  const fileOf=p=>'store/'+String(p).replace(/[^a-zA-Z0-9._-]/g,'_')+'.json';
  const db={doc(path){return{
    async get(){
      if(!FS){const s=localStorage.getItem('fs:'+path);return{exists:s!=null,data:()=>s!=null?JSON.parse(s):null};}
      try{const r=await FS.readFile({path:fileOf(path),directory:'DATA',encoding:'utf8'});
        return{exists:true,data:()=>JSON.parse(r.data)};}
      catch(e){
        // A missing file is normal on first launch; anything else is a real read failure
        if(/not exist|no such|not found|ENOENT/i.test(String(e&&e.message||e)))return{exists:false,data:()=>null};
        throw e;}
    },
    async set(obj){
      const data=JSON.stringify(obj);
      if(!FS){localStorage.setItem('fs:'+path,data);return;}
      await FS.writeFile({path:fileOf(path),directory:'DATA',encoding:'utf8',data,recursive:true});
    }
  };}};
  window.claude={use:async name=>{
    if(name==='db')return db;
    if(name==='user')return{id:async()=>'me'};
    throw new Error('Not available in the app: '+name);
  }};

  /* ── Delete everything the app keeps on this phone (Settings → Data & backup) ── */
  async function eraseAll(){
    if(FS){try{await FS.rmdir({path:'store',directory:'DATA',recursive:true});}catch(_){}}
    for(const k of ['anthropic_key','gemini_key','install_id','pro_token','pro_owner'])try{await kv.set(k,null);}catch(_){}
    instCache=undefined;
    try{localStorage.clear();}catch(_){}
  }
  /* ── Small key/value settings (API key etc.) ── */
  const kv={
    async get(k){if(Prefs){const r=await Prefs.get({key:k});return r.value;}try{return localStorage.getItem('kv:'+k);}catch(_){return null;}},
    async set(k,v){if(Prefs){if(v==null)await Prefs.remove({key:k});else await Prefs.set({key:k,value:v});return;}
      try{v==null?localStorage.removeItem('kv:'+k):localStorage.setItem('kv:'+k,v);}catch(_){}}
  };

  /* ── AI: Claude API with your own key ── */
  const MODELS={
    fast:{id:'claude-haiku-5-5',name:'Haiku 5.5',in:0.10,out:0.50,extra:{thinking:{type:'disabled'},output_config:{effort:'low'}}},
    smart:{id:'claude-sonnet-5-5',name:'Sonnet 5.5',in:2,out:10,extra:{thinking:{type:'between_tools'},output_config:{effort:'medium'}}},
    best:{id:'claude-opus-5-5',name:'Opus 5.5',in:4,out:20,extra:{output_config:{effort:'low'}}}
  };
  let keyCache;
  async function apiKey(){if(keyCache===undefined)keyCache=await kv.get('anthropic_key');return keyCache;}
  function recordUsage(model,u){
    try{const m=new Date().toISOString().slice(0,7);const all=JSON.parse(localStorage.getItem('lm-ai-usage')||'{}');
      const mm=all[m]=all[m]||{};const r=mm[model]=mm[model]||{in:0,out:0,n:0};
      r.in+=u.input_tokens||0;r.out+=u.output_tokens||0;r.n++;
      localStorage.setItem('lm-ai-usage',JSON.stringify(all));}catch(_){}
  }
  // Which AI to use. Google Play version: 'app' (the app's own AI, default) or 'claude' (your own key, which wins if
  // you choose it). GitHub version: 'gemini' (free, default) or 'claude'.
  const IS_PLAY='__STORE__'==='play';
  const FREE_GEMINI_KEY='__GEMINI_FREE_KEY__';
  // the day Pro becomes paid (from server/functions/lib.js, put in by build-web.cjs). From then on, midnight in India, this
  // version has no built-in free AI either: your own Gemini key (free from Google) or Claude key
  const PRO_FROM='__PRO_FROM__';
  const proStarted=()=>/^\d{4}-/.test(PRO_FROM)&&Date.now()>=Date.parse(PRO_FROM+'T00:00:00+05:30');
  const hasFreeKey=()=>!IS_PLAY&&!!FREE_GEMINI_KEY&&!FREE_GEMINI_KEY.startsWith('__')&&!proStarted();
  function provider(){let p=null;try{p=localStorage.getItem('lm-ai-provider');}catch(_){}
    return p==='claude'?'claude':IS_PLAY?'app':'gemini';}

  /* ── The app's own AI (Google Play version): the AI server (server/ in the repo) asks Claude for us. Each request
        carries an App Check token from Google Play (native AiServer plugin), so only the genuine app is answered,
        and this phone's random install id, for its daily allowance. Pro: free during early access. ── */
  const AIS=plug('AiServer');
  const lmErr=(msg,code,extra)=>Object.assign(new Error(msg),{lm:true,code},extra||{});
  const CHECK_MSG='This copy of the app couldn’t be checked with Google Play. Install or update it from Google Play, or use your own Claude key in Settings → AI.';
  let instCache;
  async function installId(){
    if(instCache)return instCache;let v=null;try{v=await kv.get('install_id');}catch(_){}
    if(!v){v=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);try{await kv.set('install_id',v);}catch(_){}}
    return instCache=v;
  }
  async function aiServer(){
    if(window.__lmAiServerStub)return window.__lmAiServerStub;   // the tests' stand-in
    if(!AIS)throw lmErr('The app’s AI works in the Android app from Google Play','not_ready');
    const i=await AIS.info().catch(()=>({}));
    if(!i.ready||!i.url)throw lmErr('The app’s AI isn’t set up in this build yet — use your own Claude key in Settings → AI','not_ready');
    // a one-time token for every request (the server can mark it used; see server/README.md, oneUseTokens)
    return{url:i.url,token:async force=>(await AIS.token({force:!!force,limited:true})).token};
  }
  async function appPost(payload){
    const s=await aiServer();let tok;
    try{tok=await s.token(false);}catch(e){throw lmErr(CHECK_MSG,'app_check');}
    const id=await installId();
    const pro=await proToken();
    const post=t=>fetch(s.url,{method:'POST',headers:{'content-type':'application/json','x-firebase-appcheck':t,'x-install-id':id,...(pro?{'x-pro-token':pro}:{})},body:JSON.stringify(payload)});
    let r;try{r=await post(tok);}catch(e){throw lmErr('No internet connection — try again','offline');}
    // a token that just went stale: once more with a fresh one
    if(r.status===401){try{tok=await s.token(true);r=await post(tok);}catch(_){}}
    return r;
  }
  // today's allowance as the server last said it: {plan: 'early' (free for everyone), 'pro' or 'free', why it's Pro:
  // 'paid', 'tester' or 'gift', used, limit, resetsAt, paidFrom (the day Pro becomes paid), until/renews (paid), tag (testers)}
  function saveAllowance(a){
    if(!a||typeof a!=='object')return;
    try{localStorage.setItem('lm-ai-allowance',JSON.stringify({plan:a.plan,used:+a.used||0,limit:+a.limit||0,resetsAt:+a.resetsAt||0,
      why:a.why||null,paidFrom:/^\d{4}-\d\d-\d\d$/.test(a.paidFrom||'')?a.paidFrom:null,until:+a.until||0,renews:a.renews!==false,tag:a.tag||null,at:Date.now()}));}catch(_){}
    try{window.dispatchEvent(new Event('lm-allowance'));}catch(_){}
  }
  // the next check at the start or on coming back asks the server again, however fresh the last answer is
  function staleAllowance(){try{const a=JSON.parse(localStorage.getItem('lm-ai-allowance')||'null');if(a)localStorage.setItem('lm-ai-allowance',JSON.stringify({...a,at:0}));}catch(_){}}
  function allowance(){
    let a=null;try{a=JSON.parse(localStorage.getItem('lm-ai-allowance')||'null');}catch(_){}
    if(!a)return null;if(a.resetsAt&&Date.now()>=a.resetsAt)a={...a,used:0};return a;
  }
  async function appStatus(){
    const r=await appPost({op:'status'});
    let j=null;try{j=await r.json();}catch(_){}
    if(!r.ok){if(r.status===401)throw lmErr(CHECK_MSG,'app_check');throw lmErr(((j||{}).error||{}).message||'The app’s AI isn’t answering — try again later','status');}
    saveAllowance(j.allowance);return j;
  }

  /* ── Pro, bought through Google Play (native Billing plugin, Play version only). The phone only holds the purchase
        token; the server asks Google whether it's Pro, and says so in the allowance. ── */
  const BL=IS_PLAY?plug('Billing'):null;
  let proTok;
  async function proToken(){
    if(!IS_PLAY)return null;
    if(proTok===undefined){let v=null;try{v=await kv.get('pro_token');}catch(_){}if(proTok===undefined)proTok=v||null;}
    return proTok;}
  const setProToken=async t=>{proTok=t||null;try{await kv.set('pro_token',proTok);}catch(_){}};
  const bill=()=>{const b=window.__lmBillingStub||BL;if(!b)throw lmErr('Pro is bought in the Android app from Google Play','not_ready');return b;};
  const isoDays=p=>{const m=/^P(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/.exec(p||'');return m?(+m[1]||0)*30+(+m[2]||0)*7+(+m[3]||0):0;};
  const billing={
    // what Google Play sells: {price: '₹99', trialDays: 7 or 0}
    async plan(){const r=await bill().plan();return{price:String(r.price||'').replace(/[.,]00$/,''),trialDays:isoDays(r.trial)};},
    // Google Play's payment sheet; {pending:true} while a payment (cash, some UPI) is on its way
    async buy(){const r=await bill().buy();if(r.pending||!r.token)return{pending:true};await setProToken(r.token);
      // paid, whatever the server says now: if it can't be reached this minute, that's not a failed payment, so ask again soon
      try{await appStatus();}catch(e){console.warn('pro',e&&e.message);staleAllowance();setTimeout(()=>proCheck(),15e3);}
      return{ok:true};},
    // what this Google account has: at each start, and for Restore Pro. Nothing there: any old token goes
    async sync(){const r=await bill().purchases(),p=(r.purchases||[]).find(x=>x.token),old=await proToken(),t=p?p.token:null;
      if(t!==old)await setProToken(t);return{has:!!t,changed:t!==old};},
    async restore(){await billing.sync();const j=await appStatus();return j.allowance.plan==='pro';},
    manage:()=>bill().manage()
  };
  // at each start and when coming back after a while: what's bought, and what the server says (Pro given, removed, paid soon)
  async function proCheck(force){
    if(!IS_PLAY||provider()!=='app'||(!isNative&&!force))return;
    let changed=false;try{changed=(await billing.sync()).changed;}catch(e){console.warn('billing',e&&e.message);}
    const a=allowance();if(force||changed||!a||Date.now()-(a.at||0)>4*3600e3)try{await appStatus();}catch(e){console.warn('pro',e&&e.message);}
  }
  if(IS_PLAY&&isNative){setTimeout(proCheck,5000);window.addEventListener('lm-resume',()=>setTimeout(proCheck,1500));
    // a payment that finished later, or outside the app
    if(BL)try{BL.addListener('purchase',r=>{if(r&&r.token)setProToken(r.token).then(appStatus).catch(()=>{});});}catch(_){}}
  /* ── Free Pro: a code from Yash (typed, or in an invite link: yashfit://pro/CODE), and Yash's own list of people ── */
  async function appOp(payload,bad){const r=await appPost(payload);let j=null;try{j=await r.json();}catch(_){}
    if(!r.ok)throw lmErr(r.status===401?CHECK_MSG:((j||{}).error||{}).message||bad,((j||{}).error||{}).type||'status');return j;}
  async function claim(code){const j=await appOp({op:'claim',code:String(code).slice(0,40)},'Couldn’t check the code. Try again');
    if(j.owner){await kv.set('pro_owner',String(code).trim());return{owner:true};}
    saveAllowance(j.allowance);return j;}
  const isOwner=async()=>IS_PLAY&&!!(await kv.get('pro_owner'));
  async function people(what,x){
    try{return await appOp({op:'free',do:what,...(x||{}),owner:await kv.get('pro_owner')},'Couldn’t reach the server. Try again');}
    catch(e){if(e.code==='bad_code')await kv.set('pro_owner',null);throw e;}}
  async function shareInvite(name,code){
    let url='';try{url=(await aiServer()).url.replace(/\/$/,'')+'/pro/'+code;}catch(_){}
    return shareText(`Hi ${name}, here is Yash Fit Pro, free for you.\n1. Install the app: ${APP_LINK}\n2. Then tap this: ${url}\nIf it doesn’t open the app, type this code in Settings → Pro → I have a code: ${code.slice(0,4)}-${code.slice(4)}`,'Send the link');
  }
  let linkCode=null;
  // (a link that opened the app is told twice, and again after a reload: each code is used once per start)
  const gotLink=u=>{const m=/^yashfit:\/\/pro\/([A-Za-z0-9-]{8,12})\/?$/.exec(u||'');if(!m)return;
    if(m[1].replace(/-/g,'').toUpperCase()==='TESTPAYS')return;   // takes free Pro away for 2 hours (server/README.md): only typed in, never from someone's link
    try{if(sessionStorage.getItem('lm-pro-link')===m[1])return;sessionStorage.setItem('lm-pro-link',m[1]);}catch(_){}
    if(window.__lmProCode)window.__lmProCode(m[1]);else linkCode=m[1];};
  const takeCode=()=>{const c=linkCode;linkCode=null;return c;};
  if(IS_PLAY&&AppP)try{AppP.addListener('appUrlOpen',e=>gotLink(e&&e.url));AppP.getLaunchUrl().then(r=>gotLink(r&&r.url)).catch(()=>{});}catch(_){}
  let gemKeyCache;
  async function geminiKey(){if(gemKeyCache===undefined)gemKeyCache=await kv.get('gemini_key');return gemKeyCache||(hasFreeKey()?FREE_GEMINI_KEY:null);}
  const GEMINI={fast:'gemini-flash-lite-latest',smart:'gemini-flash-latest'};

  async function askGemini(prompt,maxTokens,kind,json,search,files){
    const key=await geminiKey();
    if(!key)throw new Error('To use the AI, add your own Gemini key (it’s free from Google) or a Claude key in Settings → AI');
    // Google's free models are sometimes overloaded (503 "high demand"): wait a moment and try again, then use the
    // other model (lite ↔ full) before giving up. A short test (Settings → AI) can pass while the bigger one is busy.
    const order=kind==='fast'?[GEMINI.fast,GEMINI.smart]:[GEMINI.smart,GEMINI.fast];
    const busy=st=>st===503||st===500||st===502||st===504;
    const wait=ms=>new Promise(res=>setTimeout(res,ms));
    let model=order[0];
    const send=(thinking,room)=>fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{method:'POST',
      headers:{'content-type':'application/json','x-goog-api-key':key},
      body:JSON.stringify({contents:[{role:'user',parts:[...(files||[]).map(f=>({inline_data:{mime_type:f.mime,data:f.data}})),{text:prompt}]}],
        // search: let the model look things up on Google (a race's date, distance, route); JSON mode can't be
        // combined with it on every model, so the reply's JSON is picked out of the text instead
        ...(search?{tools:[{google_search:{}}]}:{}),
        // room for the model's own reasoning plus the answer (its thinking counts against the same budget)
        generationConfig:{maxOutputTokens:room||maxTokens*3+1024,...(json&&!search?{responseMimeType:'application/json'}:{}),...(thinking?{thinkingConfig:thinking}:{})}})});
    // ask with as little thinking as this model allows (models differ in which setting they accept)
    const sendLeast=async room=>{let x=await send({thinkingBudget:0},room);if(x.status===400)x=await send({thinkingLevel:'minimal'},room);if(x.status===400)x=await send(null,room);return x;};
    let r;
    const once=async()=>{let x;try{x=await send({thinkingLevel:'low'});}catch(e){throw new Error('No internet connection — try again');}
      if(x.status===400)x=await sendLeast();return x;};
    // busy: wait and try again, then the other model; used up for the day (429): straight to the other model, which
    // has its own allowance (the free coach model allows only about 20 a day for everyone together)
    outer:for(const m of order){model=m;
      for(const pause of [0,1500,4000]){if(pause)await wait(pause);r=await once();if(r.status===429)continue outer;if(!busy(r.status))break outer;}}
    if(!r.ok){
      if(busy(r.status))throw new Error('Google’s free AI is very busy right now — try again in a few minutes, or switch to Claude in Settings → AI');
      const t=await r.text();let msg=t.slice(0,160);try{msg=JSON.parse(t).error.message;}catch(_){}
      if(r.status===429)throw new Error((gemKeyCache?'Your Gemini key':'The free AI')+' has used up its allowance for now — try again later, or add your own key in Settings → AI');
      if(r.status===400&&/API key/i.test(msg)||r.status===403)throw new Error(gemKeyCache?(/expired/i.test(msg)?'Your Gemini key has expired':'Google doesn’t accept your Gemini key')+' — make a new one at aistudio.google.com and paste it in Settings → AI':'The free AI isn’t working right now — add your own key in Settings → AI, or try later');
      throw new Error('AI error '+r.status+': '+msg);
    }
    let d=await r.json();
    const use=x=>{const u=x.usageMetadata||{};recordUsage(model,{input_tokens:u.promptTokenCount||0,output_tokens:(u.candidatesTokenCount||0)+(u.thoughtsTokenCount||0)});};use(d);
    // the answer was cut off because thinking used up the room: ask again with twice the room and no thinking
    if(((d.candidates||[])[0]||{}).finishReason==='MAX_TOKENS'){
      try{const r2=await sendLeast(Math.min(16384,(maxTokens*3+1024)*2));if(r2.ok){d=await r2.json();use(d);}}catch(_){}
    }
    const parts=(((d.candidates||[])[0]||{}).content||{}).parts||[];
    const text=parts.filter(x=>!x.thought).map(x=>x.text||'').join('').trim();
    if(!text)throw new Error('The free AI returned nothing — try again');
    return text;
  }

  /* ── Is the phone online? navigator.onLine says when it's plainly off (no data, no Wi-Fi); a quick look at a tiny
     Google page also catches "connected but no internet". Any AI error is checked against this first, so a dropped
     connection says so instead of some other error. ── */
  const OFFLINE_MSG='No internet connection. Check your mobile data or Wi-Fi, then try again.';
  async function online(){
    if(typeof navigator!=='undefined'&&navigator.onLine===false)return false;
    if(window.__lmNetStub!=null)return !!window.__lmNetStub;
    try{const c=new AbortController(),t=setTimeout(()=>c.abort(),4000);
      await fetch('https://www.gstatic.com/generate_204',{mode:'no-cors',cache:'no-store',signal:c.signal});clearTimeout(t);return true;}
    catch(_){return false;}
  }
  async function askChecked(prompt,maxTokens,kind,json,opts={}){
    if(typeof navigator!=='undefined'&&navigator.onLine===false||window.__lmNetStub===false){try{window.__lmNetDown&&window.__lmNetDown();}catch(_){}throw lmErr(OFFLINE_MSG,'offline');}
    try{return await ask(prompt,maxTokens,kind,json,opts);}
    catch(e){
      // the AI's own answers (allowance, Pro…) stand as they are; anything else may really be a dropped connection
      if(e&&e.lm&&e.code&&e.code!=='offline')throw e;
      if(!(await online())){try{window.__lmNetDown&&window.__lmNetDown();}catch(_){}throw lmErr(OFFLINE_MSG,'offline');}
      if(e&&e.code==='offline')throw lmErr('Couldn’t reach the AI just now — try again in a moment','unreachable');
      throw e;
    }
  }

  // opts.search: allow a web search first (finding a race's details); opts.files: [{mime, data (base64)}], photos or
  // PDFs for the AI to read (a prescription, a lab report)
  async function ask(prompt,maxTokens,kind,json,opts={}){
    const search=!!opts.search,files=opts.files||null,prov=provider();
    if(prov==='gemini')return askGemini(prompt,maxTokens,kind,json,search,files);
    const viaApp=prov==='app';
    // without Pro, only meals (and the words of spoken ones) go to the app's AI; the rest isn't even sent
    const limitSheet=i=>{if(!opts.quiet)try{window.__lmAiLimit&&window.__lmAiLimit({...i,use:opts.use});}catch(_){}};
    if(viaApp&&(allowance()||{}).plan==='free'&&!(kind==='fast'&&['meal','voice'].includes(opts.use))){
      limitSheet({type:'pro_needed',allowance:allowance()});throw lmErr('This is part of Pro. See Settings → Pro','pro_needed');}
    const key=viaApp?null:await apiKey();
    if(!viaApp&&!key)throw new Error(IS_PLAY?'Add your Claude API key in Settings → AI, or switch to the app’s AI':'Add your Claude API key in Settings → AI, or switch to the free AI');
    // the app's AI: meals on Haiku, everything else on Sonnet (the server decides); your own key: your choice per kind
    const tier=viaApp?(kind==='fast'?'fast':'smart'):((JSON.parse(localStorage.getItem('lm-ai-models')||'{}'))[kind]||(kind==='fast'?'fast':'smart'));
    const M=MODELS[tier]||MODELS.smart;
    const send=async(withExtra,room)=>{
      const content=files&&files.length?[...files.map(f=>f.mime==='application/pdf'?{type:'document',source:{type:'base64',media_type:f.mime,data:f.data}}
        :{type:'image',source:{type:'base64',media_type:f.mime,data:f.data}}),{type:'text',text:prompt}]:prompt;
      const body={model:M.id,max_tokens:room||maxTokens,messages:[{role:'user',content}],
        ...(json?{system:`You are a ${search||files?'':'nutrition '}data API. Reply with only the JSON the user asks for: no words, notes or markdown before or after it.`}:{}),
        ...(search?{tools:[{type:'web_search_20250305',name:'web_search',max_uses:5}]}:{}),...(withExtra?M.extra:{})};
      if(viaApp){const {model,...rest}=body;return appPost({op:'ask',tier,...(opts.use?{use:opts.use}:{}),body:rest});}
      return fetch('https://api.anthropic.com/v1/messages',{method:'POST',
        headers:{'content-type':'application/json','x-api-key':key,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'},
        body:JSON.stringify(body)});
    };
    let r;
    try{r=await send(true);}catch(e){if(e&&e.lm)throw e;throw new Error('No internet connection — try again');}
    // If a model rejects the thinking/effort options, retry once without them
    if(r.status===400){const t=await r.clone().text();if(/thinking|effort|output_config/i.test(t))r=await send(false);}
    // overloaded (529) or a passing server error: wait a moment and try again, twice
    for(const pause of [2000,5000]){if(![529,503,500,502,504].includes(r.status))break;await new Promise(res=>setTimeout(res,pause));
      try{r=await send(true);if(r.status===400)r=await send(false);}catch(e){break;}}
    if(!r.ok){
      const t=await r.text();let msg=t.slice(0,160),j=null;try{j=JSON.parse(t);msg=j.error.message;}catch(_){}
      if(viaApp){
        // the app's AI: its own answers (allowance used up, paused, not the genuine app…) come with a plain message
        const type=j&&j.error&&j.error.type;
        if(j&&j.allowance)saveAllowance(j.allowance);
        if(r.status===401||type==='app_check')throw lmErr(CHECK_MSG,'app_check');
        if(r.status===413)throw lmErr('That file is too big to send — try a photo of it instead','too_big');
        if(['daily_limit','pro_needed','slow_down','busy_today','paused','setup','upstream'].includes(type)){
          if(type==='daily_limit'||type==='pro_needed')limitSheet({type,allowance:j.allowance});
          throw lmErr(msg,type,{allowance:j.allowance});}
      }
      if(r.status===529||r.status===503)throw new Error('Claude is very busy right now — try again in a few minutes');
      // your own key: what Anthropic said, in plain words, and what to do
      if(r.status===401)throw lmErr((/expired/i.test(msg)?'Your Claude key has expired':'Anthropic doesn’t accept your Claude key')+' — make a new one at platform.claude.com and paste it in Settings → AI, or switch to the app’s AI there','key_invalid');
      if(r.status===402||/credit balance/i.test(msg))throw lmErr('Your Claude account is out of credits — top up at platform.claude.com, or switch to the app’s AI in Settings → AI','key_credits');
      if(r.status===403)throw lmErr('Your Claude key isn’t allowed to do this ('+msg+') — check its workspace at platform.claude.com, or switch to the app’s AI in Settings → AI','key_forbidden');
      if(r.status===404||r.status===400&&/model/i.test(msg)&&/not.*(found|exist|available)/i.test(msg))throw lmErr(`${M.name} isn’t available with your Claude key — pick another model in Settings → AI`,'key_model');
      if(r.status===429)throw new Error('Too many requests — wait a moment and try again');
      throw new Error('AI error '+r.status+': '+msg);
    }
    let d=await r.json();
    const uid=viaApp?'app':M.id;   // the app's AI costs you nothing, so it's counted apart from your own key's spend
    if(viaApp&&d.allowance)saveAllowance(d.allowance);
    if(d.usage)recordUsage(uid,d.usage);
    // the answer hit the length limit (a long weekly review, say): ask again with twice the room
    if(d.stop_reason==='max_tokens'){
      try{let r2=await send(true,Math.min(8192,maxTokens*2));
        if(r2.status===400){const t=await r2.clone().text();if(/thinking|effort|output_config/i.test(t))r2=await send(false,Math.min(8192,maxTokens*2));}
        if(r2.ok){d=await r2.json();if(viaApp&&d.allowance)saveAllowance(d.allowance);if(d.usage)recordUsage(uid,d.usage);}}catch(_){}
    }
    if(search){const tx=(d.content||[]).filter(c=>c.type==='text').map(c=>c.text||'');const last=tx.filter(t=>/[\[{]/.test(t)).pop();if(last)return last.trim();}
    return(d.content||[]).map(c=>c.text||'').join('').trim();
  }
  function usage(){
    const m=new Date().toISOString().slice(0,7);let all={};try{all=JSON.parse(localStorage.getItem('lm-ai-usage')||'{}');}catch(_){}
    const mm=all[m]||{};let cost=0,n=0;const rows=[];
    for(const [id,r] of Object.entries(mm)){const M=Object.values(MODELS).find(x=>x.id===id)||(/gemini/.test(id)?{in:0,out:0,name:'Gemini (free)'}:id==='app'?{in:0,out:0,name:'The app’s AI'}:{in:2,out:10,name:id});
      const c=r.in/1e6*M.in+r.out/1e6*M.out;cost+=c;n+=r.n;rows.push({name:M.name,n:r.n,cost:c});}
    return{cost,n,rows};
  }

  /* ── Water reminders: one-off notifications for the next 3 days, re-planned whenever you drink ── */
  const WATER_BASE=7000,WATER_MAX=60;
  const LINES=['Time for a glass of water 💧','Sip break — log it with one tap','Your body will thank you — have some water','Stay topped up: a glass now?'];
  let lnReady=false;
  async function lnSetup(){
    if(!LN||lnReady)return!!LN;
    try{
      await LN.createChannel({id:'water',name:'Water reminders',description:'Reminders to drink water',importance:4,visibility:1,vibration:true});
      await LN.registerActionTypes({types:[{id:'WATER',actions:[{id:'add250',title:'Log 250 ml'},{id:'add500',title:'Log 500 ml'}]}]});
      LN.addListener('localNotificationActionPerformed',ev=>{
        const a=ev&&ev.actionId,ml=a==='add250'?250:a==='add500'?500:0;
        if(ml){if(window.__lmWater)window.__lmWater(ml);else(window.__lmWaterQueue=window.__lmWaterQueue||[]).push(ml);}
      });
      lnReady=true;
    }catch(e){console.warn('notifications setup',e);}
    return lnReady;
  }
  // Newer builds post water reminders natively (buttons log without opening the app)
  const WR=plug('WaterReminder');
  if(WR){
    WR.addListener('pick',()=>{if(window.__lmWaterPick)window.__lmWaterPick();else window.__lmWaterPickQueued=true;});
    WR.takePick().then(r=>{if(r&&r.pick){if(window.__lmWaterPick)window.__lmWaterPick();else window.__lmWaterPickQueued=true;}}).catch(()=>{});
  }
  // Logging reminders (good-morning sleep check-in, meals): the app writes the messages, the phone posts them
  const LR=plug('LogReminder');
  // e: {kind, text, meal} (text and meal from Google's "log that I had … on Yash Fit"). The same open can come twice
  // (the event and takeOpen on a cold start), so a repeat within 3 s is dropped
  let lastOpen={k:null,t:0};
  const logOpen=e=>{const k=e&&e.kind;if(!k)return;const now=Date.now();if(lastOpen.k===k&&now-lastOpen.t<3000)return;lastOpen={k,t:now};
    if(window.__lmLogOpen)window.__lmLogOpen(k,e);else window.__lmLogOpenQueued=e;};
  if(LR){LR.addListener('open',logOpen);LR.takeOpen().then(logOpen).catch(()=>{});}
  // Before Android asks for a permission, the app shows what it's for and exactly what to tap there
  // (window.__lmBeforePerm, set by the app; false = "Not now"). Not when Android won't ask (already allowed,
  // or turned down for good), so nothing nags.
  async function tellFirst(kinds){const f=window.__lmBeforePerm;if(!f||!kinds.length)return true;try{return await f(kinds);}catch(_){return true;}}
  const askable=st=>st&&st!=='granted'&&st!=='denied';
  // quiet: only check. Used when the app comes back on screen: Android's own question also takes the app off screen
  // and back, so asking then could ask again and again
  async function notifOk(quiet){
    if(!LN)return true;
    const c=await LN.checkPermissions().catch(()=>({display:'granted'}));
    if(c.display==='granted')return true;
    if(quiet)return false;
    if(askable(c.display)&&!(await tellFirst(['notif'])))return false;
    const q=await LN.requestPermissions().catch(()=>({display:'denied'}));return q.display==='granted';
  }
  async function planLogs(items,quiet){
    if(!LR)return{ok:false,reason:'web'};
    if(items.length&&!(await notifOk(quiet))){await LR.schedule({items:[]});return{ok:false,reason:'notifications'};}
    await LR.schedule({items});return{ok:true,count:items.length,next:items[0]||null};
  }
  async function testLog(item){if(!LR)return false;if(!(await notifOk()))return false;
    try{return (await LR.test(item)).ok;}catch(_){return false;}}
  const clearLog=kind=>{if(LR)LR.clear({kind}).catch(()=>{});};
  async function takeLoggedWater(){if(!WR)return[];try{return (await WR.takeLogged()).drinks||[];}catch(_){return[];}}
  async function planWater(cfg,lastDrinkTs,todayMl,goal,quiet){
    if(!LN&&!WR)return{ok:false,reason:'browser'};
    if(LN){
      await lnSetup();
      // clear reminders scheduled the old way
      const pend=await LN.getPending().catch(()=>({notifications:[]}));
      const mine=(pend.notifications||[]).filter(n=>n.id>=WATER_BASE&&n.id<WATER_BASE+1000).map(n=>({id:n.id}));
      if(mine.length)await LN.cancel({notifications:mine}).catch(()=>{});
    }
    if(!cfg||!cfg.on){if(WR)await WR.cancelAll().catch(()=>{});return{ok:true,count:0};}
    if(!(await notifOk(quiet)))return{ok:false,reason:'denied'};
    const [sh,sm]=cfg.start.split(':').map(Number),[eh,em]=cfg.end.split(':').map(Number),every=Math.max(30,+cfg.every||90);
    const now=Date.now(),gap=every*60000*0.75,out=[];
    for(let d=0;d<3&&out.length<WATER_MAX;d++){
      const base=new Date();base.setHours(0,0,0,0);base.setDate(base.getDate()+d);
      for(let t=sh*60+sm;t<=eh*60+em&&out.length<WATER_MAX;t+=every){
        const at=base.getTime()+t*60000;
        if(at<now+60000)continue;
        if(lastDrinkTs&&at-lastDrinkTs<gap)continue;  // you just drank — skip this one
        out.push(at);
      }
    }
    if(WR){
      const d=new Date(),date=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      await WR.schedule({times:out,goal:+goal||3000,todayMl:+todayMl||0,date,gapMin:Math.round(every*0.75),lastDrink:lastDrinkTs||0});
      return{ok:true,count:out.length,next:out[0]||null};
    }
    await LN.schedule({notifications:out.map((at,i)=>({id:WATER_BASE+i,title:'💧 Drink water',body:LINES[i%LINES.length],
      channelId:'water',actionTypeId:'WATER',smallIcon:'ic_stat_water',iconColor:'#4FC3F7',schedule:{at:new Date(at),allowWhileIdle:true}}))});
    return{ok:true,count:out.length,next:out[0]||null};
  }
  async function testNotification(){
    if(!LN)return false;await lnSetup();
    if(!(await notifOk()))return false;
    if(WR){try{return (await WR.test()).ok;}catch(_){}}
    await LN.schedule({notifications:[{id:WATER_BASE+999,title:'💧 Drink water',body:'This is how your reminders will look',channelId:'water',
      actionTypeId:'WATER',smallIcon:'ic_stat_water',iconColor:'#4FC3F7',schedule:{at:new Date(Date.now()+3000),allowWhileIdle:true}}]});
    return true;
  }

  /* ── Backup: save as a file and open the share sheet (pick Drive) ── */
  async function shareBackup(json){
    const name='fitness-backup-'+new Date().toISOString().slice(0,10)+'.json';
    if(!FS||!Share){
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}));a.download=name;a.click();return true;}
    const w=await FS.writeFile({path:name,data:json,directory:'CACHE',encoding:'utf8'});
    await Share.share({title:'Yash Fit backup',text:'Yash Fit backup '+name.slice(15,25),files:[w.uri],dialogTitle:'Save backup to…'});
    return true;
  }

  /* ── Open a web page (updates, API console) ── */
  // The celebration sound and buzz: the phone plays its copy (quiet on silent); in a browser, Web Audio plays the same recipe
  const CHEER_FN=__CHEER_FN__;let cheerBuf=null,cheerCtx=null;
  async function cheer(sound){
    const AI=plug('AppIcon');if(AI&&AI.cheer){try{await AI.cheer({sound:!!sound});return 'native';}catch(_){}}
    try{navigator.vibrate&&navigator.vibrate([40,70,40,70,160]);}catch(_){}
    if(!sound)return 'buzz';
    try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return 'none';cheerCtx=cheerCtx||new C();
      if(!cheerBuf){const sr=22050,d=CHEER_FN(sr);cheerBuf=cheerCtx.createBuffer(1,d.length,sr);cheerBuf.copyToChannel?cheerBuf.copyToChannel(d,0):cheerBuf.getChannelData(0).set(d);}
      if(cheerCtx.state==='suspended')await cheerCtx.resume();const s=cheerCtx.createBufferSource();s.buffer=cheerBuf;s.connect(cheerCtx.destination);s.start();return 'web';}
    catch(_){return 'none';}
  }
  // Share the app: the phone's share sheet with a short line and the Play Store link (from both versions: Play is
  // where new people get it). *…* is bold in WhatsApp.
  const APP_LINK='https://play.google.com/store/apps/details?id=com.yashgumaste.fitnesstracker';
  async function shareText(text,dialogTitle){
    if(Share){try{await Share.share({title:'Yash Fit',text,dialogTitle});return 'shared';}catch(e){return /cancel/i.test(String(e&&e.message))?'cancel':'failed';}}
    if(navigator.share){try{await navigator.share({title:'Yash Fit',text});return 'shared';}catch(_){return 'cancel';}}
    try{await navigator.clipboard.writeText(text);return 'copied';}catch(_){return 'failed';}
  }
  const shareApp=()=>shareText('*Yash Fit*: food, steps, walks, water and an AI coach, in one app. Made with ♥ in India by Yash Gumaste\nInstall from Play Store: '+APP_LINK,'Share Yash Fit');
  // Report a problem to the developer (an error's Report button, Settings → About). Only what helps find the fault:
  // the message (anything in quotes, like a food's name, and anything like a key left out), where it happened, the
  // version, the build, the AI in use, and the phone's Android and WebView versions. Google Play: one tap, sent to the
  // app's server (App Check) and filed on GitHub by the "App reports" workflow. GitHub build: opens a GitHub issue
  // with it filled in.
  const cleanReport=t=>String(t||'').replace(/[“"‘][^”"’]*[”"’]/g,'“…”').replace(/sk-ant-[\w-]+/g,'sk-ant-…').replace(/AIza[\w-]+/g,'AIza…').slice(0,300);
  function reportInfo(r){
    const ua=navigator.userAgent||'',tier=(()=>{try{return JSON.parse(localStorage.getItem('lm-ai-models')||'{}');}catch(_){return {};}})();
    return {msg:cleanReport(r&&r.msg),where:cleanReport(r&&r.where).slice(0,60),code:String(r&&r.code||'').slice(0,40),
      ver:'__APP_VERSION__',store:IS_PLAY?'play':'github',ai:provider()||'',models:[tier.fast,tier.smart].filter(Boolean).join('/'),
      android:(/Android ([\d.]+)/.exec(ua)||[])[1]||'',webview:(/Chrome\/(\d+)/.exec(ua)||[])[1]||'',
      screen:Math.round(Math.min(screen.width,screen.height))+'/'+(localStorage.getItem('lm-uiscale')||'1'),at:new Date().toISOString().slice(0,16)};
  }
  async function report(r){
    const info=reportInfo(r);
    if(IS_PLAY&&isNative){
      try{const x=await appPost({op:'report',report:info});if(x.ok)return 'sent';}catch(_){}
      throw lmErr('Couldn’t send the report — check the internet and try again','report');
    }
    const body=['**What happened**',info.msg,'','**Where**: '+(info.where||'—'),'**Version**: '+info.ver+' ('+info.store+')',
      '**AI**: '+(info.ai||'default')+(info.models?' · '+info.models:''),'**Phone**: Android '+info.android+' · WebView '+info.webview+' · screen '+info.screen,
      '','_Add anything else that helps (what you tapped before it)._'].join('\n');
    openUrl('https://github.com/yashgumaste/fitness-tracker/issues/new?labels=app-report&title='+encodeURIComponent('App report: '+info.msg.slice(0,70))+'&body='+encodeURIComponent(body));
    return 'opened';
  }
  function openUrl(url){if(Browser)Browser.open({url});else window.open(url,'_blank');}

  /* ── Google Drive backup (hidden app folder in your own Drive) ── */
  const DB=plug('DriveBackup');
  const drive={
    available:()=>!!DB,
    signIn:()=>DB.signIn(),signOut:()=>DB.signOut(),status:()=>DB?DB.status():Promise.resolve({}),
    backupNow:()=>DB.backupNow(),schedule:(freq,wifiOnly)=>DB.schedule({freq,wifiOnly}),
    list:()=>DB.list().then(r=>r.files||[]),restore:id=>DB.restore({id})
  };

  /* ── Recording a walk (GPS + steps, foreground service) ── */
  const WT=plug('WalkTracker');
  if(WT)WT.addListener('open',e=>{const fin=!!(e&&e.finish);   // finish: the notification's Finish button
    if(window.__lmWalkOpen)window.__lmWalkOpen(fin);else window.__lmWalkOpenQueued={finish:fin};});
  const walk={
    available:()=>!!WT,
    // before the countdown: everything Android will ask for a walk (notifications, location, physical activity),
    // said up front on one page with what to tap, then Android's own questions. false = "Not now".
    async prepare(){
      if(!WT)return true;
      const need=[];
      try{if(LN){const c=await LN.checkPermissions();if(askable(c.display))need.push('notif');}
        const w=WT.checkPermissions?await WT.checkPermissions().catch(()=>null):null;
        if(w&&askable(w.location))need.push('location');
        if(w&&askable(w.activity))need.push('activity');}catch(_){}
      if(!need.length)return true;
      if(!(await tellFirst(need)))return false;
      if(need.includes('notif'))await LN.requestPermissions().catch(()=>{});
      const rest=need.filter(k=>k!=='notif');
      if(rest.length&&WT.requestPermissions)await WT.requestPermissions({permissions:rest}).catch(()=>{});
      return true;
    },
    async start(kind){
      if(LN){try{const p=await LN.checkPermissions();if(p.display!=='granted')await LN.requestPermissions();}catch(_){}}
      return WT.start({kind:kind||'walk'});
    },
    pause:()=>WT.pause(),resume:()=>WT.resume(),
    // walks on your watch (Settings → Reminders): on/off, kept by the walk recorder
    watch:on=>WT&&WT.watch?WT.watch({on:!!on}).catch(()=>null):Promise.resolve(null),
    allowSteps:()=>WT?WT.allowSteps().catch(()=>({granted:false})):Promise.resolve({granted:false}),
    // walk training: the plan of blocks (null to stop), and a test buzz
    train:plan=>WT?WT.train({plan:plan||null}):Promise.resolve(),
    buzz:kind=>WT?WT.buzz({kind}).catch(()=>{}):Promise.resolve(),
    // the phone's English text-to-speech voices (accents), and saying a line in one
    voices:()=>WT&&WT.voices?WT.voices():Promise.reject(new Error('Voices work in the Android app')),
    sayTest:(voice,text)=>WT&&WT.sayTest?WT.sayTest({voice:voice||'',text:text||''}).catch(()=>{}):Promise.resolve(),
    status:from=>WT?WT.status({from:from||0}):Promise.resolve({state:'idle'}),
    // where you are now, roughly, for "you're near the race start" (race morning, Find races near me). Only when
    // location is already allowed, so it never asks; it stays on the phone. null if it can't tell within 5 s.
    async here(){
      if(!WT||!WT.checkPermissions||!navigator.geolocation)return null;
      try{const w=await WT.checkPermissions();if(!w||w.location!=='granted')return null;}catch(_){return null;}
      return new Promise(res=>{const t=setTimeout(()=>res(null),5500);
        navigator.geolocation.getCurrentPosition(p=>{clearTimeout(t);res({lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy});},
          ()=>{clearTimeout(t);res(null);},{enableHighAccuracy:false,maximumAge:15*60000,timeout:5000});});
    },
    stop:()=>WT.stop(),discard:()=>WT.discard()
  };

  /* ── Move reminders: a background check of the phone's step counter (native plugin) ── */
  const Move=plug('MoveReminder');
  const hm=t=>{const [h,m]=String(t||'0:0').split(':').map(Number);return (h||0)*60+(m||0);};
  // fun, context-based reminder texts (and the water buttons) written by the app from your day
  function reminderExtras(x){
    if(WR&&WR.extras)WR.extras({lines:x.water||[],btns:x.btns||[]}).catch(()=>{});
    const MR=plug('MoveReminder');if(MR&&MR.lines)MR.lines({lines:x.move||[],phoneLines:x.movePhone||[]}).catch(()=>{});
  }
  async function planMove(cfg){
    if(!Move)return{ok:false,reason:'web'};
    try{
      if(cfg.on&&!(await notifOk()))return{ok:false,reason:'notifications'};
      if(cfg.on&&Move.checkPermissions){const m=await Move.checkPermissions().catch(()=>null);if(m&&askable(m.activity)&&!(await tellFirst(['activity'])))return{ok:false,reason:'denied'};}
      const r=await Move.configure({on:!!cfg.on,mins:+cfg.mins||60,from:hm(cfg.start),to:hm(cfg.end)});
      return r.on||!cfg.on?{ok:true}:{ok:false,reason:r.reason||'denied'};
    }catch(e){return{ok:false,reason:'error'};}
  }
  async function testMove(){if(!Move)return false;try{return (await Move.test()).ok;}catch(_){return false;}}

  /* ── Updates: ask GitHub for the latest release (public repo, no login needed) ── */
  const REPO='yashgumaste/fitness-tracker';
  // 2.0-beta.3 comes after 2.0-beta.2 and before 2.0
  const newerThan=(a,b)=>{const n=v=>{const [m,p]=String(v).split('-beta.');return[...m.split('.').map(Number),p?+p:Infinity];},x=n(a),y=n(b);
    while(x.length<y.length)x.splice(-1,0,0);while(y.length<x.length)y.splice(-1,0,0);
    for(let i=0;i<x.length;i++)if((x[i]||0)!==(y[i]||0))return(x[i]||0)>(y[i]||0);return false;};
  const STORE='__STORE__';   // 'play' in the Google Play build: Play updates the app, so no update checks here
  // Google Play build: Play's own in-app updates check (PlayUpdatePlugin) says whether a newer version is waiting
  const PU=plug('PlayUpdate');
  async function checkPlayUpdate(){
    if(window.__lmPlayUpdStub)return window.__lmPlayUpdStub;   // the tests
    if(!PU)return null;
    try{const r=await PU.check();return r&&r.available?{newer:true,play:true,latest:r.version||String(r.versionCode),items:[]}:{newer:false,play:true};}catch(_){return null;}
  }
  // the app's page in the Play Store app (Update is one tap there)
  function openStore(){if(window.__lmOpenStoreStub)return window.__lmOpenStoreStub();if(PU&&PU.openListing)return PU.openListing().catch(()=>openUrl(APP_LINK));openUrl(APP_LINK);return Promise.resolve();}
  async function checkUpdate(force){
    const cur='__APP_VERSION__';if(!/^\d/.test(cur))return null;
    if(STORE==='play'){const u=await checkPlayUpdate();return u&&(force||u.newer)?u:null;}
    try{
      if(!force){const c=JSON.parse(localStorage.getItem('lm-update')||'null');if(c&&Date.now()-c.at<6*3600e3)return newerThan(c.latest,cur)?c:null;}
      const r=await fetch(`https://api.github.com/repos/${REPO}/releases/latest`,{headers:{Accept:'application/vnd.github+json'}});
      if(!r.ok)return null;const j=await r.json();const latest=String(j.tag_name||'').replace(/^v/,'');if(!latest)return null;
      const apk=(j.assets||[]).find(a=>/\.apk$/i.test(a.name));
      const newer=newerThan(latest,cur);
      const info={at:Date.now(),latest,url:apk?apk.browser_download_url:j.html_url,page:j.html_url,newer,items:newer?await notesFor(latest,j.body):[]};
      try{localStorage.setItem('lm-update',JSON.stringify(info));}catch(_){}
      return force||info.newer?info:null;
    }catch(_){return null;}
  }

  // Download with Android's downloader and open the installer (falls back to the browser)
  const AppUpdate=plug('AppUpdate');
  if(AppUpdate)AppUpdate.addListener('update',e=>{const t=window.__lmToast;if(!t)return;
    if(e.status==='installing')t('Tap Update on the next screen to install');
    else if(e.status==='failed')t('Download failed — try again, or get it from the Releases page');});
  async function downloadUpdate(u){
    if(AppUpdate){try{await AppUpdate.download({url:u.url,name:'FitnessTracker-'+u.latest+'.apk'});return 'native';}catch(e){console.warn('update',e);}}
    openUrl(u.page||u.url);return 'browser';
  }
  async function updateStatus(){if(!AppUpdate)return{state:'idle'};try{return await AppUpdate.status();}catch(_){return{state:'failed'};}}
  async function installUpdate(){if(AppUpdate)await AppUpdate.install();}
  // which app installed / last updated this one, and when
  async function installSource(){if(!AppUpdate||!AppUpdate.source)return null;try{return await AppUpdate.source();}catch(_){return null;}}

  /* What's new for a version: from the changelog on GitHub (icon, title, line, text, picture), else from the release
     notes: their collapsible sections (<details><summary><b>Title</b> · line</summary> text </details>) or bullet lines */
  const RAW='https://raw.githubusercontent.com/'+REPO+'/main/';
  async function notesFor(version,body){
    try{const r=await fetch(RAW+'changelog.json',{cache:'no-store'});if(r.ok){const c=await r.json();
      const rel=(c.releases||[]).find(x=>x.version===version);
      if(rel)return rel.items.filter(i=>!i.store||i.store===STORE).map(i=>({...i,img:i.img?RAW+i.img:null}));}}catch(_){}
    const b=String(body||''),out=[];
    b.replace(/<summary><b>([\s\S]*?)<\/b>(?:\s*·\s*([\s\S]*?))?<\/summary>([\s\S]*?)<\/details>/g,(_,title,sub,text)=>{
      const un=t=>String(t||'').replace(/&lt;/g,'<').replace(/&amp;/g,'&').trim();
      out.push({title:un(title),sub:un(sub),text:text.replace(/<img[^>]*>/g,'').trim()});return '';});
    if(out.length)return out;
    return b.split('\n').filter(l=>/^\s*- /.test(l)).map(l=>({text:l.replace(/^\s*- /,'').trim()}));
  }

  /* ── Back: with predictive back (PredictiveBack plugin), the app takes the gesture only while it has somewhere to
     go back to, and follows the swipe (window.__lmBackGesture); otherwise Android previews the home screen. Older
     builds without the plugin: the App plugin's back button. ── */
  const PB=plug('PredictiveBack');
  if(PB){
    const commit=()=>{const handled=window.__lmBack?window.__lmBack():false;if(!handled)PB.systemBack().catch(()=>{});return handled;};
    window.__lmBackCommit=commit;   // the app calls it itself when it finishes the swipe ('later')
    PB.addListener('back',ev=>{
      let r;try{r=window.__lmBackGesture&&window.__lmBackGesture(ev);}catch(_){}
      if(ev&&ev.phase==='done'&&r!=='later')commit();
    });
  }
  const backGesture={available:()=>!!PB,setEnabled:on=>PB?PB.setEnabled({on:!!on}).catch(()=>{}):Promise.resolve()};
  if(AppP&&!PB){
    let lastBack=0;
    AppP.addListener('backButton',()=>{
      const handled=window.__lmBack?window.__lmBack():false;
      if(handled)return;
      // on Home: first press warns, a second press within 2 s leaves
      const now=Date.now();
      if(now-lastBack<2000){AppP.exitApp();return;}
      lastBack=now;
      window.__lmToast&&window.__lmToast('Press back again to exit');
    });
  }
  // The app is back on screen: water logged from a notification, Health Connect steps and reminders catch up.
  // (Whichever way back is handled: this once sat in the block above and never ran on builds with predictive back)
  if(AppP)AppP.addListener('resume',()=>{window.dispatchEvent(new Event('lm-resume'));});

  /* ── Launcher icon follows the accent colour. Switched when you leave the app,
        because some launchers restart an app whose icon changes while it is open. ── */
  const AppIcon=plug('AppIcon');let wantIcon=null;
  // a scrolling wheel passed a number: the phone's clock-tick haptic and click (as Android's time pickers do)
  function tick(){if(AppIcon&&AppIcon.tick)AppIcon.tick().catch(()=>{});}
  async function applyIcon(){
    if(!AppIcon||!wantIcon)return;
    try{const cur=await AppIcon.get();if(cur.name!==wantIcon)await AppIcon.set({name:wantIcon});}catch(e){console.warn('icon',e);}
  }
  if(AppP)AppP.addListener('pause',applyIcon);
  // the launcher icon closest to the accent, compared the way eyes see colour (OKLab)
  const ICONS=(()=>{try{return JSON.parse('__ICON_COLORS__');}catch(_){return[['cyan','#00FFFF']];}})();
  const LOGO=(()=>{try{return JSON.parse('__LOGO__');}catch(_){return null;}})();   // the app's logo paths (24×24), from scripts/app-icons.cjs
  const oklab=hex=>{const c=[1,3,5].map(i=>{const v=parseInt(hex.slice(i,i+2),16)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
    const l=Math.cbrt(.4122214708*c[0]+.5363325363*c[1]+.0514459929*c[2]),m=Math.cbrt(.2119034982*c[0]+.6806995451*c[1]+.1073969566*c[2]),s=Math.cbrt(.0883024619*c[0]+.2817188376*c[1]+.6299787005*c[2]);
    return[.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s];};
  function iconFor(hex){if(!/^#[0-9a-f]{6}$/i.test(hex||''))return 'cyan';const a=oklab(hex);let best='cyan',bd=1e9;
    for(const [n,h] of ICONS){const b=oklab(h);const d=(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;if(d<bd){bd=d;best=n;}}return best;}
  // the icon colour on white (phone in light mode): deepened to ≥ 3:1, same as scripts/app-icons.cjs
  function onWhite(hex){const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));const L=x=>{x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4);};
    const lum=a=>0.2126*L(a[0])+0.7152*L(a[1])+0.0722*L(a[2]);let k=1;while(k>0.2&&lum(c.map(x=>x*k))>0.3)k-=0.01;
    return '#'+c.map(x=>Math.round(x*k).toString(16).padStart(2,'0')).join('').toUpperCase();}
  function setIcon(v){wantIcon=/^#/.test(v||'')?iconFor(v):v;
    // remember the icon's colours so the next launch's loading screen matches Android's splash
    const h=(ICONS.find(x=>x[0]===wantIcon)||['cyan','#00FFFF'])[1];
    bootSave({d:h,l:onWhite(h)});}
  // lm-boot: what the next launch's loading screen needs before the app has loaded (colours, where the logo goes)
  function bootSave(f){try{const b=JSON.parse(localStorage.getItem('lm-boot')||'{}')||{};localStorage.setItem('lm-boot',JSON.stringify({...b,...f}));}catch(_){}}
  // where the page sits on screen, so the loading screen's logo lands exactly where Android's splash logo was
  async function bootGeometry(){
    if(!AppIcon||!AppIcon.geometry)return;
    try{const g=await AppIcon.geometry();if(g&&g.screenH>0)bootSave({top:+g.top.toFixed(1),sh:+g.screenH.toFixed(1)});}catch(_){}}
  setTimeout(bootGeometry,1500);

  /* ── Light or dark: what the phone itself says (native/ThemePlugin.kt). The page's prefers-color-scheme can miss a
     change made while the app is open. watchTheme(f) calls f(true for light) now and on every change ── */
  const ThemeP=plug('PhoneTheme');
  const watchTheme=!ThemeP?null:f=>{
    let off=false,h=null;const tell=r=>{if(!off&&r&&typeof r.light==='boolean')f(r.light);};
    Promise.resolve(ThemeP.addListener('change',tell)).then(x=>{h=x;if(off&&h&&h.remove)h.remove();}).catch(()=>{});
    Promise.resolve(ThemeP.get()).then(tell).catch(()=>{});
    return()=>{off=true;if(h&&h.remove)h.remove();};};
  /* ── System bars follow the app theme, and so does what shows where the page hasn't drawn yet (native/OpeningPlugin.kt) ── */
  const OpeningP=plug('Opening');
  async function bars(light){
    if(OpeningP)Promise.resolve(OpeningP.background({color:light?'#F6FAFA':'#000000'})).catch(()=>{});
    if(!StatusBar)return;
    try{await StatusBar.setStyle({style:light?'LIGHT':'DARK'});}catch(_){}
    try{await StatusBar.setBackgroundColor({color:light?'#F6FAFA':'#000000'});}catch(_){}
  }

  /* ── Printing (the report for your doctor): Android's print screen, with "Save as PDF" ── */
  const PR=plug('Printer');
  const printer={
    available:()=>!!PR,
    async print(html,name){
      if(PR)return PR.print({html,name:name||'Yash Fit report'});
      // in a browser: a hidden frame with the page, and the browser's own print
      const f=document.createElement('iframe');f.style.cssText='position:fixed;width:0;height:0;border:0;right:0;bottom:0';document.body.appendChild(f);
      f.srcdoc=html;await new Promise(r=>{f.onload=r;});f.contentWindow.focus();f.contentWindow.print();setTimeout(()=>f.remove(),60000);
    }
  };

  /* ── Health Connect ── */
  const HCP=plug('HealthConnect');
  const hc={
    async available(){if(!HCP)return{available:false};try{return await HCP.available();}catch(_){return{available:false};}},
    async granted(){if(!HCP)return{read:[],write:[]};try{return await HCP.granted();}catch(_){return{read:[],write:[]};}},
    async authorize(read,write){if(!HCP)return{read:[],write:[]};return HCP.authorize({read,write});},
    // others: leave this app's own step records out (while the phone counts steps itself, its count has them)
    async readSteps(days,others){if(!HCP)return{days:[]};return HCP.readSteps({days,others:!!others});},
    async readFloors(days){if(!HCP||!HCP.readFloors)return{days:[]};return HCP.readFloors({days});},
    async readStepBuckets(end,days,others){if(!HCP)return{days:[]};return HCP.readStepBuckets({end,days,minutes:10,others:!!others});},
    async readStepMinutes(date,others){if(!HCP||!HCP.readStepMinutes)return null;return HCP.readStepMinutes({date,others:!!others});},
    async upsert(records){if(!HCP||!records.length)return{written:0};return HCP.upsert({records});},
    async remove(type,ids){if(!HCP||!ids.length)return;return HCP.remove({type,ids});},
    async sources(){if(!HCP||!HCP.stepSources)return null;try{return (await HCP.stepSources()).sources||[];}catch(_){return null;}},
    openSettings(){return HCP&&HCP.openSettings?HCP.openSettings():Promise.reject(new Error('Health Connect works in the Android app'));}
  };

  /* ── The phone counts steps itself (Google Play services' Recording API: on-device, all day, no notification) ── */
  const PS=plug('PhoneSteps');
  const phoneSteps={
    available:()=>!!PS,
    async status(){if(!PS)return{available:false};try{return await PS.status();}catch(_){return{available:false};}},
    // the person turns it on: say what Android will ask (physical activity), ask, then start counting
    async enable(){if(!PS)return{active:false,reason:'unavailable'};
      let st=await this.status();if(!st.available)return{...st,reason:'play-services'};
      if(!st.permission){const pm=await PS.checkPermissions().catch(()=>null);
        if(pm&&askable(pm.activity)&&!(await tellFirst(['activity'])))return{...st,reason:'not-now'};
        const r=await PS.requestPermissions({permissions:['activity']}).catch(()=>null);
        if(!r||r.activity!=='granted')return{...st,reason:'permission'};}
      try{return await PS.start();}catch(e){return{...(await this.status()),reason:e&&e.message||'failed'};}},
    // already allowed (for recording walks, or move reminders): start without asking again
    async startIfAllowed(){if(!PS)return{active:false};const st=await this.status();if(!st.available||!st.permission)return st;
      if(st.active)return st;try{return await PS.start();}catch(_){return this.status();}},
    async stop(){if(!PS)return{active:false};try{return await PS.stop();}catch(_){return this.status();}},
    async readBuckets(end,days){if(!PS)return{days:[]};return PS.readBuckets({end,days,minutes:10});},
    async readMinutes(date){if(!PS)return null;return PS.readMinutes({date});},
    // floors the phone counted (barometer + steps, while Live steps runs): {days:[{date, n, h:[24]}]}
    async readFloors(days){if(!PS||!PS.readFloors)return{days:[]};return PS.readFloors({days});}
  };

  /* ── Home-screen widgets (Steps, Calories burned, Calories eaten, In & out): native, fed by snapshots ── */
  const WG=plug('Widgets');
  const widgets={
    available:()=>!!WG,
    update:data=>WG?WG.update({data}).catch(e=>console.warn('widgets',e)):Promise.resolve(),
    status:()=>WG?WG.status():Promise.resolve({count:{}}),
    requestBackground:()=>WG.requestBackground(),
    live:on=>WG&&WG.live?WG.live(on==null?{}:{on}).catch(()=>({on:false})):Promise.resolve({on:false}),
    // animated widgets on or off (native/WidgetMotion.kt)
    motion:on=>WG&&WG.motion?WG.motion({on}).catch(()=>({on})):Promise.resolve({on}),
    // the person turns the live steps notification on: notifications must be allowed first, or nobody would see it
    enableLive:async()=>{if(!WG||!WG.live)return{on:false};if(!(await notifOk()))return{on:false,reason:'notifications'};
      return WG.live({on:true}).catch(()=>({on:false}));}
  };

  /* ── Scan a packet: Google's barcode scanner, and the open database Open Food Facts (native/ScanPlugin.kt) ── */
  const SC=plug('Scan');
  const SCAN_FIELDS='code,product_name,product_name_en,generic_name,generic_name_en,brands,quantity,product_quantity,product_quantity_unit,serving_size,serving_quantity,nutriments,ingredients_text,ingredients_text_en,additives_tags,allergens_tags,traces_tags,nova_group,ingredients_analysis_tags,categories_tags,lang';
  const scan={
    // the number under the barcode, '' if the scanner was closed. Rejects: code 'downloading' or 'unavailable'
    start:()=>SC?SC.start().then(r=>(r&&r.code)||''):Promise.reject(lmErr('No scanner here','unavailable')),
    // the product as Open Food Facts gives it, null if it isn't there. Rejects: code 'offline' or 'busy'
    lookup:async code=>{let status,body;
      if(SC){const r=await SC.lookup({code,fields:SCAN_FIELDS});status=+r.status;body=r.body;}
      else{let r;try{r=await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?lc=en&fields=${SCAN_FIELDS}`);}catch(_){throw lmErr('Couldn’t reach Open Food Facts','offline');}status=r.status;body=await r.text();}
      if(status===404)return null;
      if(status!==200)throw lmErr('Open Food Facts is busy','busy');
      let j;try{j=JSON.parse(body);}catch(_){throw lmErr('Open Food Facts is busy','busy');}
      return j&&j.status!==0&&j.product?j.product:null;}
  };

  /* ── Say what you ate: the phone's speech input turns it into text (native/SpeechPlugin.kt) ── */
  const SP=plug('Speech');
  let speechOk=null;
  const speech={
    // true once we know the phone has speech input (checked once)
    available:async()=>{if(!SP)return false;if(speechOk===null)speechOk=await SP.available().then(r=>!!(r&&r.ok)).catch(()=>false);return speechOk;},
    // what was said, '' if nothing (Google's "Speak now" popup; no microphone permission)
    listen:prompt=>SP?SP.listen({prompt}).then(r=>(r&&r.text)||'').catch(()=>''):Promise.resolve(''),
    // listening right in the box, through pauses until stop: on.ready() once the
    // microphone is really on, on.partial(all the words so far), on.level(0..1, how loud), on.end({text, others (its other
    // guesses), error, cancelled}). hints: words to expect (Android 13+).
    // Resolves to {stop, cancel} once listening; rejects with code 'denied' (no microphone) or 'unavailable' (no live
    // recognizer): then the popup is used instead
    live:async(on,lang,alt,hints)=>{if(!SP||!SP.start)throw Object.assign(new Error('No live speech'),{code:'unavailable'});
      const subs=[],off=()=>{subs.splice(0).forEach(h=>{try{h.remove();}catch(_){}});};
      const add=(n,f)=>Promise.resolve(SP.addListener(n,f)).then(h=>subs.push(h));
      let done=false;
      await Promise.all([
        add('ready',()=>{if(!done&&on.ready)on.ready();}),
        add('partial',e=>{if(!done&&on.partial)on.partial((e&&e.text)||'');}),
        // the phone gives the loudness in dB, about -2 (quiet) to 10 (loud)
        add('level',e=>{if(!done&&on.level)on.level(Math.max(0,Math.min(1,((+(e&&e.rms)||0)+2)/12)));}),
        add('end',e=>{if(done)return;done=true;off();if(on.end)on.end(e||{});})]);
      try{await SP.start({...(lang?{lang}:{}),...(alt&&alt.length?{alt}:{}),...(hints&&hints.length?{hints}:{})});}catch(e){done=true;off();throw e;}
      return{stop:()=>SP.stop().catch(()=>{}),cancel:()=>SP.cancel().catch(()=>{})};}
  };

  window.LMNative={hc,speech,scan,phoneSteps,backGesture,widgets,printer,provider,setProvider:p=>{try{localStorage.setItem('lm-ai-provider',p);}catch(_){}},hasFreeKey,
    proStarted,appAI:{on:IS_PLAY,status:appStatus,allowance,claim,isOwner,people,shareInvite,takeCode,check:proCheck},billing,
    setGeminiKey:async k=>{gemKeyCache=k||null;await kv.set('gemini_key',k||null);},hasGeminiKey:async()=>!!(await kv.get('gemini_key')),
isNative,kv,ask:askChecked,online,usage,MODELS,setKey:async k=>{keyCache=k||null;await kv.set('anthropic_key',k||null);},hasKey:async()=>!!(await apiKey()),
    report,reportInfo,walk,drive,planLogs,testLog,clearLog,planWater,reminderExtras,testNotification,takeLoggedWater,planMove,testMove,shareBackup,openUrl,bars,setIcon,iconFor,logo:LOGO,checkUpdate,openStore,downloadUpdate,updateStatus,installUpdate,installSource,rawBase:/beta/.test('__APP_VERSION__')?RAW.replace('/main/','/__COMMIT__/'):RAW,   // a beta's pictures aren't on main yet
    version:'__APP_VERSION__',
    tick,cheer,shareApp,eraseAll,appLink:APP_LINK,store:'__STORE__',releasesUrl:'https://github.com/'+REPO+'/releases/latest'};
  window.LMNative.watchTheme=watchTheme;
})();
