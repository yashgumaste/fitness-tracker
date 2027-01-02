// The wording rules for What's new (Yash, 2 Jan 2027), used for the app, the release page and Google Play's notes:
// brief, the most interesting first, and a fixed bug is never described, above all one someone could exploit.
// A fix in "unreleased" is only {"fix": true}, or {"fix": "review"} for anything from the Friday review.
const FIXES='Bug fixes',REVIEW='Bug fixes and performance improvements',LONG=200,SHORT=35;
const fixCard=review=>({icon:'bug_report',text:review?REVIEW:FIXES,fix:review?'review':true});
// words that say how the app could be attacked (not "heart attack")
const RISKY=/vulnerab|exploit|secur(e|ity)|(?<!heart )\battack|\bhack|bypass|\bleak|\btokens?\b|inject|malicious|\babuse/i;
const words=i=>[i.title,i.sub,i.short,i.text].filter(Boolean).join(' ');
const risky=i=>!i.fix&&RISKY.test(words(i));

// What people see: key features first ("key": true), then the order they're written in, and one line for all fixes, last.
// Something risky that got this far counts as a fix, so a nightly build never publishes it.
function tidy(items){
  const all=(items||[]).filter(i=>i&&(i.fix||i.text)).map(i=>risky(i)?{fix:true}:i);
  const fixes=all.filter(i=>i.fix),rest=all.filter(i=>!i.fix);
  return [...rest.filter(i=>i.key),...rest.filter(i=>!i.key),...(fixes.length?[fixCard(fixes.some(i=>i.fix==='review'))]:[])];
}

// One sentence for the whole version, for a notification: "short" of the first three changes, or else their titles
function brief(items,max=120){
  const all=tidy(items),fix=all.find(i=>i.fix),rest=all.filter(i=>!i.fix),up=s=>s.charAt(0).toUpperCase()+s.slice(1);
  if(!rest.length)return(fix?fix.text:REVIEW)+'.';
  const end=fix?' Plus '+fix.text.charAt(0).toLowerCase()+fix.text.slice(1)+'.':'';
  for(const tail of end?[end,'']:[''])for(let n=Math.min(3,rest.length);n;n--){
    const top=rest.slice(0,n),sh=top.map(i=>i.short);
    const s=(sh.every(Boolean)?up(n>2?sh.slice(0,-1).join(', ')+', and '+sh[n-1]:sh.join(' and ')):top.map(i=>i.title||i.text).join(' · '))+'.'+tail;
    if(s.length<=max)return s;
  }
  return (rest[0].title||rest[0].text).slice(0,max-1)+'…';
}

// What's wrong with the entries waiting in "unreleased": a local build stops on these, so they're put right before committing
function problems(unreleased){
  const out=[];
  for(const i of unreleased||[]){
    if(i.fix){if(Object.keys(i).length>1)out.push(`a fix is only {"fix": ${JSON.stringify(i.fix)}}, without any details: ${words(i).slice(0,60)}`);continue;}
    const n=`"${i.title||(i.text||'').slice(0,40)}"`;
    for(const k of['icon','title','sub','short','text'])if(!i[k])out.push(`${n} has no "${k}"`);
    if((i.text||'').length>LONG)out.push(`${n}: "text" is ${i.text.length} characters, at most ${LONG}`);
    if((i.short||'').length>SHORT)out.push(`${n}: "short" is ${i.short.length} characters, at most ${SHORT}`);
    if(risky(i))out.push(`${n} says "${words(i).match(RISKY)[0]}": never describe a security problem, write {"fix": true} instead`);
    else if(/\bfixed\b|\bbugs?\b/i.test(words(i)))out.push(`${n} describes a bug: write {"fix": true} instead`);
  }
  return out;
}
module.exports={tidy,brief,problems,fixCard,FIXES,REVIEW};
