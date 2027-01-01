#!/usr/bin/env node
// Sends the signed App Bundle to Google Play, straight to a testing track (internal testing by default), with
// the Play Developer API. No extra packages: signs in as the service account with its key (a JWT, RS256).
//
//   BUILD=102 PLAY_SERVICE_ACCOUNT='{…json key…}' node scripts/play-upload.cjs FitnessTracker-1.102.aab [track[,track…]] [notes.txt]
//
// Several tracks (internal,alpha): one upload, released on each. A closed track (alpha) goes to Google's review first.
// production: everyone, after Google's review (play.yml's "public" box); the testing tracks are left as they are.
//
// The service account must be a user in Play Console (Users and permissions) with "Release apps to testing
// tracks" for this app, and the Google Play Android Developer API must be on in its Cloud project.
// Exits 0 without uploading if that version is already on Play.
//
// Never replaces a later version on those tracks (a beta of the next big one) with an earlier one: exit code 3 too.
//
// Once there is a production release, a review under way is never interrupted: Google's default is to cancel it and
// start over with everything, which every night would keep a public release from ever getting through. The version is
// then not sent (exit code 3), and a later build brings its changes. Before the first production release the default
// stays, so testers get each night's version without waiting for the last one's review.
const fs=require('fs'),crypto=require('crypto');
const PKG='com.yashgumaste.fitnesstracker';
const [aab,trackArg='internal',notesFile]=process.argv.slice(2);
const tracks=trackArg.split(',').map(t=>t.trim()).filter(Boolean),track=tracks[0];
if(!aab||!fs.existsSync(aab))throw new Error('usage: play-upload.cjs <app.aab> [track] [notes.txt]');
const sa=JSON.parse(process.env.PLAY_SERVICE_ACCOUNT||'{}');
const build=+process.env.BUILD;   // Android's version code, from scripts/version.cjs
if(!build)throw new Error('BUILD is missing: the build number from node scripts/version.cjs play');
if(!sa.client_email||!sa.private_key)throw new Error('PLAY_SERVICE_ACCOUNT is not a service account key');
const version=(aab.match(/(\d+\.\d+(?:-beta\.\d+)?)\.aab$/)||[])[1]||'';
const notes=(notesFile&&fs.existsSync(notesFile)?fs.readFileSync(notesFile,'utf8'):'Improvements and fixes.').trim().slice(0,500);
const API=`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}`;
const UP=`https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PKG}`;

async function signIn(){
  const now=Math.floor(Date.now()/1000),b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const body=b64({alg:'RS256',typ:'JWT'})+'.'+b64({iss:sa.client_email,scope:'https://www.googleapis.com/auth/androidpublisher',
    aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
  const jwt=body+'.'+crypto.createSign('RSA-SHA256').update(body).sign(sa.private_key,'base64url');
  const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt})});
  const j=await r.json();if(!j.access_token)throw new Error('Google sign-in failed: '+JSON.stringify(j));
  return j.access_token;
}

(async()=>{
  const auth={authorization:'Bearer '+await signIn()};
  // Google's side is down for a moment (503): try again a few times. Never for the commit, which may have gone through
  const call=async(method,url,body,type,left=4)=>{
    const r=await fetch(url,{method,headers:{...auth,...(body?{'content-type':type||'application/json'}:{})},body:body?(type?body:JSON.stringify(body)):undefined});
    const t=await r.text();
    if(r.status>=500&&left&&method!=='POST'){const s=+(process.env.RETRY_SECONDS||15)*(5-left);
      console.log(`Google answered ${r.status}; trying again in ${s} seconds`);await new Promise(ok=>setTimeout(ok,s*1000));return call(method,url,body,type,left-1);}
    if(!r.ok){const e=new Error(`${method} ${url.replace(API,'')}: ${r.status} ${t.slice(0,600)}`);e.status=r.status;e.body=t;throw e;}
    return t?JSON.parse(t):{};
  };
  // the listing's text and screenshots go along when they changed (one review for both), once the app is public. If
  // that part fails, the version is sent without it
  const {putListing,isPublic}=require('./play-listing.cjs');
  const send=async listing=>{
  let edit;
  try{edit=await call('POST',`${API}/edits`,{});}
  catch(e){
    if(/has not been used|is disabled|SERVICE_DISABLED/.test(e.body||''))
      console.log('::error::Turn on the Google Play Android Developer API for this service account’s Cloud project (see docs/PLAY_STORE.md)');
    else if(e.status===401||e.status===403)
      console.log(`::error::${sa.client_email} can't release this app yet: add it in Play Console → Users and permissions, with “Release apps to testing tracks”`);
    throw e;
  }
  const id=edit.id;
  // what the testing tracks have now. A track that can't be read stops the run: this version might replace a newer one
  let codes=[];
  try{for(const t of tracks){const cur=await call('GET',`${API}/edits/${id}/tracks/${t}`).catch(e=>{if(e.status===404)return{};throw e;});
    codes.push(...(cur.releases||[]).flatMap(r=>r.versionCodes||[]).map(Number));}}
  catch(e){await call('DELETE',`${API}/edits/${id}`).catch(()=>{});throw e;}
  // the testers have a later one already (a 2.0 beta, build 2002, while the nights are still 1.x, build 162): leave it
  // there, and send only the listing's changes, which would have gone with this version
  const newest=Math.max(0,...codes);
  if(newest>build){
    let what='';
    try{
      if(listing&&(what=await putListing(call,id)))await call('POST',`${API}/edits/${id}:commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW`);
      else await call('DELETE',`${API}/edits/${id}`).catch(()=>{});
    }catch(e){await call('DELETE',`${API}/edits/${id}`).catch(()=>{});
      if(!/in[ _]review/i.test(e.body||'')){e.listing=true;throw e;}
      what='';console.log('::notice::The listing’s changes wait for another night: Google is reviewing something for the app');}
    console.log(`::notice::${version} (build ${build}) wasn't sent: ${track==='production'?'everyone already has':'the testers already have'} a later one, build ${newest}${what?`. Sent the listing's ${what}`:''}`);
    process.exitCode=3;return;
  }
  let lang='en-US';try{lang=(await call('GET',`${API}/edits/${id}/details`)).defaultLanguage||lang;}catch(_){}
  const buf=fs.readFileSync(aab);
  console.log(`Uploading ${aab} (${(buf.length/1048576).toFixed(1)} MB) to ${tracks.join(' and ')}…`);
  const up=await fetch(`${UP}/edits/${id}/bundles?uploadType=media`,{method:'POST',headers:{...auth,'content-type':'application/octet-stream'},body:buf});
  const ut=await up.text();
  if(!up.ok){
    if(/apkUpgradeVersionConflict|version code .* has already been used|already been used/i.test(ut)||codes.length&&ut.includes('already')){
      console.log(`::notice::Version ${version} is already on Google Play; nothing to send`);await call('DELETE',`${API}/edits/${id}`).catch(()=>{});return;}
    throw new Error('bundle upload: '+up.status+' '+ut.slice(0,600));
  }
  const vc=String(JSON.parse(ut).versionCode);
  for(const t of tracks)await call('PUT',`${API}/edits/${id}/tracks/${t}`,{track:t,releases:[{name:version||vc,versionCodes:[vc],status:'completed',
    releaseNotes:[{language:lang,text:notes}]}]});
  // a production release that isn't only a draft: it may be in review now (the API doesn't say), so don't disturb it.
  // Not knowing (the call failed) counts as yes
  const prod=await call('GET',`${API}/edits/${id}/tracks/production`).catch(e=>e.status===404?{releases:[]}:{releases:[{status:'unknown'}]});
  const guard=(prod.releases||[]).some(r=>r.status!=='draft'),how=guard?'changesInReviewBehavior=ERROR_IF_IN_REVIEW':'';
  let extra='';if(listing)try{extra=await putListing(call,id);}catch(e){e.listing=true;await call('DELETE',`${API}/edits/${id}`).catch(()=>{});throw e;}
  // send it; if Play Console holds other changes that need a review first, this release still goes out on its own
  let byHand=false;
  try{
    try{await call('POST',`${API}/edits/${id}:commit${how&&'?'+how}`);}
    catch(e){if(!/changesNotSentForReview/.test(e.body||''))throw e;await call('POST',`${API}/edits/${id}:commit?changesNotSentForReview=true${how&&'&'+how}`);byHand=true;}
  }catch(e){
    await call('DELETE',`${API}/edits/${id}`).catch(()=>{});
    if(e.status===403&&track==='production')
      console.log(`::error::${sa.client_email} may not be allowed to release to everyone: Play Console → Users and permissions → that account → App permissions → “Release to production, exclude devices, and use Play App Signing”`);
    if(!guard||!/in[ _]review/i.test(e.body||'')){e.listing=!!extra;throw e;}
    console.log(`::warning::${version} wasn't sent: Google is reviewing something for the app, and sending now would start that review over. A later build will bring these changes`);
    process.exitCode=3;return;}
  // on a testing track the release goes out all the same, but a public one waits until someone presses the button
  if(byHand&&track==='production')console.log(`::warning::${version} is saved in Play Console, but Google wants it sent by hand: Publishing overview → Send for review`);
  else console.log(`Sent ${version} (version code ${vc}) to Google Play · ${tracks.join(' and ')}${extra?`, with the listing's ${extra}`:''}`);
  };
  // a beta never touches the public listing: it would show people things their version doesn't have
  try{await send(!version.includes('beta')&&await isPublic().catch(()=>false));}
  catch(e){if(!e.listing)throw e;
    console.log(`::warning::The Play listing couldn't be updated${e.status===403?` (${sa.client_email} needs “Manage store presence” in Play Console → Users and permissions)`:''}: ${e.message}`);
    await send(false);}
})().catch(e=>{console.error(e.message||e);process.exit(1);});
