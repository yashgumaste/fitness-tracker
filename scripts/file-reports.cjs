// Files the app's problem reports as GitHub issues. The app's Report button (Google Play version) sends them to the
// app's AI server, which keeps them in Firestore (reports/, filed: false; see server/functions/handler.js). Here: one
// issue per fault (its sig), a comment each time it comes back, then the reports are marked filed. Run by
// .github/workflows/reports.yml. Reports hold no food, health data or keys (the app and the server take them out);
// the log says only how many were filed.
const path=require('path');
const mod=require('module').createRequire(path.resolve(__dirname,'..','server','functions','package.json'));   // its firebase-admin
const {initializeApp,cert}=mod('firebase-admin/app'),{getFirestore}=mod('firebase-admin/firestore');
const sa=JSON.parse(process.env.FIREBASE_DEPLOY_KEY||'{}');
const repo=process.env.GITHUB_REPOSITORY,token=process.env.GITHUB_TOKEN;
const gh=async(method,url,body)=>{
  const r=await fetch('https://api.github.com'+url,{method,body:body&&JSON.stringify(body),
    headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','content-type':'application/json','x-github-api-version':'2022-11-28'}});
  if(!r.ok)throw new Error(`GitHub ${method} ${url.split('?')[0]}: ${r.status}`);return r.json();};
// no one gets pinged, nothing becomes a link or markup
const plain=t=>String(t||'').replace(/@/g,'@​').replace(/[<>`]/g,'').replace(/\]\(/g,'] (');
const marker=sig=>'<!-- sig: '+Buffer.from(sig).toString('base64')+' -->';
(async()=>{
  if(!sa.project_id)throw new Error('the FIREBASE_DEPLOY_KEY secret is missing');
  initializeApp({credential:cert(sa),projectId:sa.project_id});
  const db=getFirestore();
  // the early testers keep Pro free: the server copies them once from counts it deletes after 30 days (server/README.md, Pro)
  const t=await db.collection('meta').doc('testers').get();console.log(t.exists?(t.data().n?'Early testers: saved.':'Early testers: NONE found.'):'Early testers: not saved yet.');
  // the day Pro becomes paid, as the server sees it: its own default, unless config/ai says otherwise
  const c=await db.collection('config').doc('ai').get(),cfg={...require('../server/functions/lib.js').DEFAULTS,...(c.exists?c.data():{})};
  console.log(`Pro: ${cfg.freeForAll?(cfg.paidFrom?'paid from '+cfg.paidFrom:'free for everyone'):'paid'}.`);
  // an answer from Google Play about a purchase is kept in pro/: none after someone bought means the server has no access yet
  const w=await db.collection('pro').orderBy('at','desc').limit(1).get();
  console.log(w.empty?'Purchases: Google Play has not answered about any yet.':`Purchases: Google Play answers (the last one ${w.docs[0].data().ok?'is active':'is not active'}).`);
  const snap=await db.collection('reports').where('filed','==',false).limit(300).get();
  if(snap.empty){console.log('No new reports.');return;}
  const groups=new Map();
  snap.forEach(d=>{const r=d.data(),k=r.sig||r.msg||'?';if(!groups.has(k))groups.set(k,[]);groups.get(k).push({ref:d.ref,...r});});
  try{await gh('POST',`/repos/${repo}/labels`,{name:'app-report',color:'d93f0b',description:'Sent from the app’s Report button'});}catch(_){}
  const open=[];
  for(let page=1;page<=5;page++){const l=await gh('GET',`/repos/${repo}/issues?labels=app-report&state=open&per_page=100&page=${page}`);open.push(...l);if(l.length<100)break;}
  for(const [sig,list] of groups){
    list.sort((a,b)=>(a.at||0)-(b.at||0));
    const r=list[list.length-1],phones=new Set(list.map(x=>x.phone)).size;
    const rows=list.slice(-10).map(x=>`- ${new Date(x.at||0).toISOString().slice(0,16).replace('T',' ')} UTC · ${plain(x.ver?'v'+x.ver:'v?')} ${plain(x.store)} · AI ${plain(x.ai||'default')}${x.models?' ('+plain(x.models)+')':''} · Android ${plain(x.android||'?')} · WebView ${plain(x.webview||'?')} · screen ${plain(x.screen||'?')}`).join('\n');
    const text=`**${list.length} report${list.length>1?'s':''}** from ${phones} phone${phones>1?'s':''}\n\n> ${plain(r.msg)}\n\n**Where**: ${plain(r.where||'—')}${r.code?' · **Code**: '+plain(r.code):''}\n\n${rows}`;
    const found=open.find(i=>(i.body||'').includes(marker(sig)));
    if(found)await gh('POST',`/repos/${repo}/issues/${found.number}/comments`,{body:text});
    else await gh('POST',`/repos/${repo}/issues`,{title:plain('App report: '+r.msg).slice(0,110),labels:['app-report'],body:text+'\n\n'+marker(sig)});
    const b=db.batch();list.forEach(x=>b.update(x.ref,{filed:true}));await b.commit();
  }
  console.log(`Filed ${snap.size} report(s) as ${groups.size} issue update(s).`);
})().catch(e=>{console.error('Couldn’t file the reports:',e.message);process.exit(1);});
