// What's new, kept in changelog.json:
//   "unreleased": changes since the last release (add an entry with every change)
//   "releases":   newest first, each {version, date, items:[…]}
// Each item: {icon, title, sub, short, text, key?, img?, where?} (see CLAUDE.md): icon is a Material Symbols name
// (scripts/icons.py), title 2–5 words, sub one short line, short a few words for the one-sentence summary, text one or
// two short sentences; key a feature that goes first; img a phone screenshot;
// where the place it changed (a tab, or settings:<page>) for "Show me" and the marks for a day;
// store "play" or "github" for a change only one version has (the other version doesn't show it).
// A fix is only {fix: true}, or {fix: "review"} from the Friday review: never what was wrong (scripts/whats-new.cjs).
//
//   node scripts/changelog.cjs stamp 1.14
// moves "unreleased" into a new 1.14 entry ("Bug fixes and performance improvements" if nothing was written)
// and writes release-notes.md for the GitHub release page. CI commits changelog.json back afterwards.
const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');
const {compare}=require('./version.cjs');
const {tidy,brief,fixCard}=require('./whats-new.cjs');
const root=path.join(__dirname,'..'),file=path.join(root,'changelog.json');
const [cmd,version]=process.argv.slice(2),beta=/beta/.test(version||'');
// a beta's pictures are on its branch, not on main yet
const RAW=`https://raw.githubusercontent.com/yashgumaste/fitness-tracker/${beta&&process.env.GITHUB_SHA||'main'}/`;
const c=JSON.parse(fs.readFileSync(file,'utf8'));
// A beta's What's new also has the 1.x releases its branch took in since the last beta (testers with that beta never got
// them): cmd 'stamp' looks at GitHub's last beta, 'play' at Google Play's. Without an earlier beta, none.
const sinceBeta=()=>{if(!beta)return[];
  const pre=cmd==='play'?'play-':'',big=version.split('.')[0],n=t=>+t.split('.').pop();
  const git=(...a)=>execFileSync('git',a,{cwd:root,maxBuffer:1e8}).toString();
  const last=git('tag','-l',`${pre}${big}.0-beta.*`).split('\n').filter(Boolean).sort((a,b)=>n(a)-n(b)).pop();if(!last)return[];
  const top=((JSON.parse(git('show',last+':changelog.json')).releases||[])[0]||{}).version;
  return top?(c.releases||[]).filter(r=>compare(r.version,top)>0):[];};
const fold=rs=>{const have=new Set((c.unreleased||[]).map(i=>i.title));return rs.flatMap(r=>r.items||[]).filter(i=>i.fix||i.title&&i.text&&!have.has(i.title));};

if(cmd==='stamp'){
  if(!version)throw new Error('usage: changelog.cjs stamp <version>');
  const more=sinceBeta();let items=tidy([...(c.unreleased||[]),...fold(more)]);
  // commit subjects aren't written for people, and may say what was wrong
  if(!items.length)items=[fixCard(true)];
  const date=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
  c.releases=[{version,date,items},...(c.releases||[]).filter(r=>r.version!==version&&!more.includes(r))];
  c.unreleased=[];
  fs.writeFileSync(file,JSON.stringify(c,null,2)+'\n');
  // like the app: a title and a short line for each change, opened for the whole story (older items: a bullet)
  const esc=t=>String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;');
  const mine=items.filter(i=>i.store!=='play');
  const notes=mine.map(i=>i.title
    ?`<details><summary><b>${esc(i.title)}</b>${i.sub?' · '+esc(i.sub):''}</summary>\n\n${i.text}\n`+(i.img?`\n<img src="${RAW}${i.img}" width="260">\n`:'')+`\n</details>`
    :`- ${i.text}`+(i.img?`\n\n  <img src="${RAW}${i.img}" width="260">\n`:'')).join('\n');
  // the sentence goes first: the app's "update" notification shows the first line of these notes
  fs.writeFileSync(path.join(root,'release-notes.md'),
`${brief(mine)}

**What's new**
${notes||'- '+fixCard(true).text}

Download **FitnessTracker-${version}.apk** below and open it on your phone, ${beta?'and it installs over the version you have.\nThis is a **pre-release**, for trying the next big version early: some things may still change. Your data stays, but going back to 1.x means uninstalling, so make a backup first (Settings → Backup).':'or tap **Update** in the app.\nUpdates install over the old version and keep your data.'}
`);
  console.log(`changelog: ${version} · ${items.length} item(s)`);
}else if(cmd==='play'){
  // The Google Play build (not committed): node scripts/changelog.cjs play <version> [last Play version]
  // Play users get every GitHub release since their last Play update in one go, so its What's new is: what's waiting
  // in "unreleased", plus every release from the last Play version on (all but GitHub-only changes). Those releases
  // fold into this one, so the app's history doesn't list them twice. Also writes play-notes.txt, the short
  // "What's new" for the Play Store (500 characters at most).
  if(!version)throw new Error('usage: changelog.cjs play <version> [last Play version]');
  const lastPlay=process.argv[4]||'',ok=i=>i&&(i.fix||(i.text&&i.title))&&i.store!=='github';   // no title: a commit's subject, not written for people
  const missed=sinceBeta(),since=(c.releases||[]).filter(r=>missed.includes(r)||(lastPlay?compare(r.version,lastPlay)>=0:r===(c.releases||[])[0]));
  const seen=new Set();let items=[];
  for(const i of [...(c.unreleased||[]),...since.flatMap(r=>(r.items||[]))]){
    // without a last Play version, only the latest release's Play-only changes (the first Play build's rule)
    if(!ok(i)||(!lastPlay&&!(c.unreleased||[]).includes(i)&&i.store!=='play'))continue;
    const k=i.fix?JSON.stringify(i.fix):i.title||i.text;if(seen.has(k))continue;seen.add(k);items.push(i);
  }
  items=tidy(items);
  if(items.length){
    const date=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
    c.releases=[{version,date,items},...(c.releases||[]).filter(r=>r.version!==version&&!(lastPlay&&since.includes(r)))];
    c.unreleased=[];
    fs.writeFileSync(file,JSON.stringify(c,null,2)+'\n');
  }
  // the first five, then "Bug fixes"
  const fix=items.find(i=>i.fix),top=items.filter(i=>!i.fix);let txt='',n=0;
  for(const i of top.slice(0,5)){const line=`• ${i.title}${i.sub?': '+i.sub:''}\n`;if((txt+line).length>380)break;txt+=line;n++;}
  if(top.length>n)txt+=`• …and ${top.length-n} more in the app’s What’s new\n`;
  if(fix||!txt)txt+=`• ${(fix||fixCard(true)).text}\n`;
  fs.writeFileSync(path.join(root,'play-notes.txt'),txt);
  console.log(`changelog: Play ${version} · ${items.length} item(s) · since ${lastPlay||'the latest release'}\n${txt}`);
}else throw new Error('unknown command '+cmd);
