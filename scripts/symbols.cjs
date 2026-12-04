// Icons for What's new (and anywhere else in the app): Google's Material Symbols, Rounded, weight 400 (Apache 2.0).
// Only the icons the app uses are kept, in src/symbols.json ({name: path}); the build puts them in the app as
// window.LM_SYMBOLS. Draw one with <svg viewBox="0 -960 960 960"><path d={LM_SYMBOLS[name]}/></svg>.
//
//   node scripts/symbols.cjs add trophy water_drop   add icons (downloads the icon package from npm once)
//   node scripts/symbols.cjs check                   every "icon" in changelog.json is in src/symbols.json
//
// Find names at https://fonts.google.com/icons (Material Symbols, Rounded). Some old Material Icons names changed:
// auto_awesome → wand_stars, emoji_events → trophy, expand_more → keyboard_arrow_down, system_update → system_update_alt.
const fs=require('fs'),path=require('path'),os=require('os'),{execSync}=require('child_process');
const root=path.join(__dirname,'..'),file=path.join(root,'src','symbols.json');
const PKG='@material-symbols/svg-400@0.50.0';
const load=()=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(_){return {};}};
const save=s=>fs.writeFileSync(file,JSON.stringify(Object.fromEntries(Object.keys(s).sort().map(k=>[k,s[k]])),null,1)+'\n');
const used=()=>{const c=JSON.parse(fs.readFileSync(path.join(root,'changelog.json'),'utf8'));
  return [...(c.unreleased||[]),...(c.releases||[]).flatMap(r=>r.items||[])].map(i=>i&&i.icon).filter(Boolean);};

const [cmd,...names]=process.argv.slice(2);
if(cmd==='add'){
  if(!names.length)throw new Error('usage: symbols.cjs add <name> [name…]');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'symbols-'));
  execSync(`npm pack ${PKG} --silent`,{cwd:dir,stdio:['ignore','pipe','inherit']});
  const tgz=fs.readdirSync(dir).find(f=>f.endsWith('.tgz'));
  execSync(`tar xzf "${tgz}"`,{cwd:dir});
  const s=load(),bad=[];
  for(const n of names){
    const f=path.join(dir,'package','rounded',n+'.svg');
    if(!fs.existsSync(f)){bad.push(n);continue;}
    s[n]=fs.readFileSync(f,'utf8').match(/ d="([^"]+)"/)[1];
  }
  save(s);fs.rmSync(dir,{recursive:true,force:true});
  console.log(`symbols: ${Object.keys(s).length} icons`+(bad.length?` · not found: ${bad.join(', ')} (see the renamed ones at the top of this script)`:''));
  if(bad.length)process.exit(1);
}else if(cmd==='check'){
  const s=load(),miss=[...new Set(used().filter(n=>!s[n]))];
  if(miss.length){console.error('changelog.json uses icons that aren’t in src/symbols.json: '+miss.join(', ')+'\nAdd them: node scripts/symbols.cjs add '+miss.join(' '));process.exit(1);}
  console.log('symbols: all '+new Set(used()).size+' What’s new icons are there');
}else throw new Error('usage: symbols.cjs add <name…> | check');
