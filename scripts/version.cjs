// The next version's name and Android's hidden build number (versionCode), from the release tags.
//   node scripts/version.cjs github|play     prints BUILD=, APP_VERSION= and LAST_PLAY= (CI adds them to GITHUB_ENV)
// Names are <big>.<small>. The big number is the one package.json's "version" starts with, and only Yash changes it
// (docs/PLAY_STORE.md, "Version numbers"); the small one counts up by itself, from 0 for each big one, over the GitHub
// (v2.3) and Google Play (play-v2.4) versions together, so no name is ever used for two builds.
// The build number only ever goes up, or phones and Google Play refuse the update: in 1.x it's the small number, and
// each later big version carries on from the last build before it (1.159 is 159, so 2.0 is 160 and 2.1 is 161).
const parse=t=>{const m=/^(play-)?v(\d+)\.(\d+)$/.exec(String(t).trim());return m&&{play:!!m[1],big:+m[2],small:+m[3]};};
const compare=(a,b)=>{const x=String(a).split('.').map(Number),y=String(b).split('.').map(Number);return (x[0]||0)-(y[0]||0)||(x[1]||0)-(y[1]||0);};

function next({tags,big,store,run=0}){
  const out=tags.map(parse).filter(Boolean),top=b=>Math.max(-1,...out.filter(v=>v.big===b).map(v=>v.small));
  if(!(big>=1))throw new Error('package.json needs a version like 2.0.0');
  const highest=Math.max(0,...out.map(v=>v.big));
  if(big<highest)throw new Error(`${highest}.x is already out, so the next version can't be ${big}.x (package.json)`);
  let small=top(big)+1,before=0;
  if(big===1&&store!=='play')small=Math.max(small,run+10);   // 1.x continues from the old private repo
  for(let b=1;b<big;b++)before+=top(b)+1;
  // the last version Google Play has (1.99, the first one, was uploaded by hand on 7 Dec 2026 and has no tag)
  const lastPlay=out.filter(v=>v.play).map(v=>v.big+'.'+v.small).sort(compare).pop()||'1.99';
  return{version:big+'.'+small,build:before+small,lastPlay};
}
module.exports={next,compare};

if(require.main===module){
  const store=process.argv[2];if(!['github','play'].includes(store))throw new Error('usage: version.cjs github|play');
  const path=require('path'),root=path.join(__dirname,'..');
  const tags=require('child_process').execSync('git tag -l',{cwd:root}).toString().split('\n');
  const v=next({tags,store,big:parseInt(require(path.join(root,'package.json')).version,10),run:+process.env.GITHUB_RUN_NUMBER||0});
  console.log(`BUILD=${v.build}\nAPP_VERSION=${v.version}\nLAST_PLAY=${v.lastPlay}`);
}
