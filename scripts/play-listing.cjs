#!/usr/bin/env node
// Sends the Google Play listing (docs/play/: the short and full description, and the phone screenshots) with the Play
// Developer API, but only what differs from what's on Play now. Google reviews listing changes before they show.
//
//   PLAY_SERVICE_ACCOUNT='{…json key…}' node scripts/play-listing.cjs [--early] [--dry]
//
// Until the app is public on Play it sends nothing, so the first production review isn't disturbed (a change sent
// during a review can move the app to the back of the queue); --early sends anyway. --dry only says what differs.
// play-upload.cjs sends it together with a new version (one review for both), with putListing() below; run by itself,
// this sends the listing alone.
// The service account needs "Manage store presence" in Play Console (Users and permissions).
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const PKG='com.yashgumaste.fitnesstracker',early=process.argv.includes('--early'),dry=process.argv.includes('--dry');
const dir=path.join(__dirname,'..','docs','play'),text=f=>fs.readFileSync(path.join(dir,f),'utf8').trim();
const sa=JSON.parse(process.env.PLAY_SERVICE_ACCOUNT||'{}');
const PATHNAME=`androidpublisher/v3/applications/${PKG}`,HOST='https://androidpublisher.googleapis.com';

const short=text('short-description.txt'),full=text('full-description.txt');
const shots=fs.readdirSync(dir).filter(f=>/^screenshot-\d+\.png$/.test(f)).sort((a,b)=>parseInt(a.slice(11))-parseInt(b.slice(11))).map(f=>fs.readFileSync(path.join(dir,f)));
// what Play would refuse, and what got the app rejected before (11 Dec 2026): stop here instead of in a review
const bad=[short.length>80&&`the short description has ${short.length} of 80 characters`,full.length>4000&&`the full description has ${full.length} of 4000 characters`,
  (shots.length<2||shots.length>8)&&`${shots.length} screenshots (Play takes 2 to 8)`,
  !full.includes('is not a medical device and does not diagnose, treat, cure, or prevent any medical condition')&&'the medical disclaimer is missing from the full description',
  /blood (pressure|sugar|glucose)|\bBP\b|prescription|diabet|hypertension/i.test(short+'\n'+full)&&'the text names a medical feature, which the Play version doesn’t have'].filter(Boolean);

// is the app public on Play? (before that, the listing goes only when asked for)
const isPublic=async()=>(await fetch(`https://play.google.com/store/apps/details?id=${PKG}`)).status===200;
// puts what differs into an open edit (nothing is sent until it's committed); says what: '', 'text', 'screenshots' or both
async function putListing(call,id,look){
  if(bad.length)throw new Error('Play listing not sent: '+bad.join('; '));
  const API=`${HOST}/${PATHNAME}`,UP=`${HOST}/upload/${PATHNAME}`;
  const lang=(await call('GET',`${API}/edits/${id}/details`)).defaultLanguage||'en-US',at=`/edits/${id}/listings/${lang}`;
  const cur=await call('GET',API+at),norm=t=>String(t||'').replace(/\r\n/g,'\n').trim();
  const texts=norm(cur.shortDescription)!==short||norm(cur.fullDescription)!==full;
  const on=((await call('GET',`${API}${at}/phoneScreenshots`)).images||[]).map(i=>i.sha256).join();
  const pics=on!==shots.map(b=>crypto.createHash('sha256').update(b).digest('hex')).join();
  if(texts&&!look)await call('PATCH',API+at,{language:lang,shortDescription:short,fullDescription:full});
  if(pics&&!look){await call('DELETE',`${API}${at}/phoneScreenshots`);
    for(const b of shots)await call('POST',`${UP}${at}/phoneScreenshots?uploadType=media`,b,'image/png');}
  return[texts&&'text',pics&&'screenshots'].filter(Boolean).join(' and ');
}
module.exports={putListing,isPublic};
if(require.main!==module)return;
if(!sa.client_email||!sa.private_key)throw new Error('PLAY_SERVICE_ACCOUNT is not a service account key');
if(bad.length){console.log('::error::Play listing not sent: '+bad.join('; '));process.exit(1);}

async function signIn(){
  const now=Math.floor(Date.now()/1000),b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const body=b64({alg:'RS256',typ:'JWT'})+'.'+b64({iss:sa.client_email,scope:'https://www.googleapis.com/auth/androidpublisher',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
  const jwt=body+'.'+crypto.createSign('RSA-SHA256').update(body).sign(sa.private_key,'base64url');
  const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt})});
  const j=await r.json();if(!j.access_token)throw new Error('Google sign-in failed: '+JSON.stringify(j));
  return j.access_token;
}

(async()=>{
  if(!early&&!dry&&!await isPublic()){console.log('::notice::Play listing not sent: the app isn’t public on Google Play yet');return;}
  const auth={authorization:'Bearer '+await signIn()};
  const call=async(method,url,body,type)=>{
    const r=await fetch(url,{method,headers:{...auth,...(body?{'content-type':type||'application/json'}:{})},body:body?(type?body:JSON.stringify(body)):undefined});
    const t=await r.text();if(!r.ok)throw Object.assign(new Error(`${method} ${url.replace(HOST,'')}: ${r.status} ${t.slice(0,600)}`),{status:r.status,body:t});
    return t?JSON.parse(t):{};
  };
  const API=`${HOST}/${PATHNAME}`;
  const {id}=await call('POST',`${API}/edits`,{});
  const drop=()=>call('DELETE',`${API}/edits/${id}`).catch(()=>{});
  try{
    const what=await putListing(call,id,dry);
    if(!what||dry){console.log(what?`Different on Play: ${what}`:'The Play listing is up to date');await drop();return;}
    // Google's default would cancel a review that's under way and start over; this waits for another night instead
    try{await call('POST',`${API}/edits/${id}:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW`);console.log(`Sent to Google's review: the listing's ${what}`);}
    catch(e){
      if(/in[ _]review/i.test(e.body||'')&&!/changesNotSentForReview/.test(e.body||'')){await drop();console.log(`::notice::Another change is in Google's review; the listing's ${what} will be sent another night`);return;}
      if(!/changesNotSentForReview/.test(e.body||''))throw e;
      await call('POST',`${API}/edits/${id}:commit?changesNotSentForReview=true&changesInReviewBehavior=ERROR_IF_IN_REVIEW`);
      console.log(`::warning::The listing's ${what}: saved in Play Console, but Google wants it sent by hand: Publishing overview → Send for review`);}
  }catch(e){await drop();
    if(e.status===403)console.log(`::error::${sa.client_email} can't change the listing yet: Play Console → Users and permissions → that account → App permissions → “Manage store presence”`);
    throw e;}
})().catch(e=>{console.error(e.message||e);process.exit(1);});
