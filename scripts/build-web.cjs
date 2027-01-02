// Builds www/ from src/: compiles the app's JSX with esbuild and copies React + fonts locally,
// so the installed app needs no internet except for the AI.
//   node scripts/build-web.cjs            (CI: uses node_modules)
//   VENDOR_DIR=/path node scripts/build-web.cjs   (local test: copy vendor files from a folder instead)
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..'),www=path.join(root,'www'),vendor=path.join(www,'vendor');
const version=process.env.APP_VERSION||'dev';
const esbuild=require(process.env.ESBUILD_PATH||'esbuild');

fs.rmSync(www,{recursive:true,force:true});fs.mkdirSync(vendor,{recursive:true});

// 1. App page: precompile the <script type="text/babel"> block
let html=fs.readFileSync(path.join(root,'src/app.html'),'utf8');
html=html.replace(/<script src="[^"]*babel[^"]*"><\/script>\n?/g,'')
         .replace(/<script>const _cw=console\.warn[^<]*<\/script>\n?/,'');
const tag='<script type="text/babel">';const i=html.indexOf(tag);const j=html.indexOf('</script>',i);
if(i<0||j<0)throw new Error('JSX block not found');
const jsx=html.slice(i+tag.length,j);
const out=esbuild.transformSync(jsx,{loader:'jsx',minify:true,target:'es2019',legalComments:'none'});
html=html.slice(0,i)+'<script>'+out.code+'</script>'+html.slice(j+9);
// What's new: the changelog travels inside the app, so the history works offline
const cl=fs.readFileSync(path.join(root,'changelog.json'),'utf8');
{ // its wording rules (brief, no bug described): a local build stops, CI only warns (changelog.cjs hides what's risky)
  const bad=require('./whats-new.cjs').problems(JSON.parse(cl).unreleased);
  if(bad.length){console.error('changelog.json, "unreleased" (see CLAUDE.md):\n- '+bad.join('\n- '));if(!process.env.CI)process.exit(1);}
}
{const L=require('./app-icons.cjs').LOGO;html=html.replace('__LOGO_BODY__',L.body).replace('__LOGO_LEAF__',L.leaf);}
// Icons: Material Symbols Rounded, cut down by scripts/icons.py into src/icons.woff2 (light) and icons-dark.woff2.
// The emoji in src/icons.json draw as their icons wherever they're in the text ('LM Emo', limited to those characters);
// <Sym n="…"> draws one by name ('LM Sym', window.LM_ICONS = {name: codepoint}).
const iconMap=JSON.parse(fs.readFileSync(path.join(root,'src','icons.map.json'),'utf8'));
{ // every icon the app needs must be in the fonts: a local build stops (so it's fixed before committing); CI only warns
  const cfg=JSON.parse(fs.readFileSync(path.join(root,'src','icons.json'),'utf8')),app=fs.readFileSync(path.join(root,'src','app.html'),'utf8');
  const c=JSON.parse(cl),need=new Set([...(cfg.names||[]),...Object.values(cfg.emoji),...[...app.matchAll(/<Sym\s+n="([a-z0-9_]+)"/g)].map(m=>m[1]),
    ...[...(app.match(/const ICON=\{([^}]*)\}/)||['',''])[1].matchAll(/:'([a-z0-9_]+)'/g)].map(m=>m[1]),
    ...[...(c.unreleased||[]),...(c.releases||[]).flatMap(r=>r.items||[])].map(i=>i&&i.icon).filter(Boolean)]);
  const miss=[...need].filter(n=>!iconMap.names[n]),missE=Object.keys(cfg.emoji).filter(e=>!iconMap.emoji.includes(e));
  if(miss.length||missE.length){console.error('icons: not in the icon fonts yet: '+[...miss,...missE].join(' ')+'\nRun: python3 scripts/icons.py   (names that don\'t exist are listed by it)');if(!process.env.CI)process.exit(1);}
}
for(const f of ['icons.woff2','icons-dark.woff2'])fs.copyFileSync(path.join(root,'src',f),path.join(www,f));
const urange=['U+FE0F','U+200D',...iconMap.emoji.map(e=>'U+'+e.codePointAt(0).toString(16).toUpperCase())].join(',');
const iconCss=[['L','icons.woff2'],['D','icons-dark.woff2']].map(([t,f])=>
  `@font-face{font-family:'LM Sym ${t}';src:url(${f}) format('woff2');font-display:block;}`+
  `@font-face{font-family:'LM Emo ${t}';src:url(${f}) format('woff2');font-display:block;unicode-range:${urange};}`).join('');
html=html.replace('</head>',()=>`<style>${iconCss}</style><script>window.LM_CHANGELOG=${cl.replace(/</g,'\\u003c')};window.LM_ICONS=${JSON.stringify(iconMap.names)};</script>\n</head>`);
fs.writeFileSync(path.join(www,'index.html'),html);
fs.writeFileSync(path.join(www,'native.js'),fs.readFileSync(path.join(root,'src/native.js'),'utf8').replace(/__APP_VERSION__/g,version).replace('__COMMIT__',process.env.GITHUB_SHA||'main').replace('__ICON_COLORS__',JSON.stringify(require('./app-icons.cjs').ACCENTS)).replace('__LOGO__',JSON.stringify(require('./app-icons.cjs').LOGO)).replace('__GEMINI_FREE_KEY__',process.env.GEMINI_FREE_KEY||'__GEMINI_FREE_KEY__').replace(/__STORE__/g,process.env.STORE==='play'?'play':'github').replace('__CHEER_FN__',()=>require('./cheer-sound.cjs').cheerSound.toString()));

// the day Pro becomes paid: the same one the AI server uses (null there: no day, everything stays as it was)
const pf=fs.readFileSync(path.join(root,'server/functions/lib.js'),'utf8').match(/paidFrom:\s*(?:null|'(\d{4}-\d\d-\d\d)')/);
if(!pf)throw new Error('No paidFrom in server/functions/lib.js');
const proFrom=pf[1]||'';
{const f=path.join(www,'native.js');fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace('__PRO_FROM__',proFrom));}

// 2. Vendor: React UMD builds
const nm=p=>path.join(root,'node_modules',p);
if(process.env.VENDOR_DIR){
  for(const f of fs.readdirSync(process.env.VENDOR_DIR))fs.copyFileSync(path.join(process.env.VENDOR_DIR,f),path.join(vendor,f));
}else{
  fs.copyFileSync(nm('react/umd/react.production.min.js'),path.join(vendor,'react.production.min.js'));
  fs.copyFileSync(nm('react-dom/umd/react-dom.production.min.js'),path.join(vendor,'react-dom.production.min.js'));
  // 3. Fonts: Roboto Flex + Roboto Serif variable fonts (renamed to the family names the CSS uses)
  let css='';
  for(const [pkg,from,to] of [['@fontsource-variable/roboto-flex','Roboto Flex Variable','Roboto Flex'],['@fontsource-variable/roboto-serif','Roboto Serif Variable','Roboto Serif']]){
    const dir=nm(pkg);if(!fs.existsSync(dir)){console.warn('missing',pkg);continue;}
    const cssFile=['full.css','index.css'].map(f=>path.join(dir,f)).find(f=>fs.existsSync(f));
    const slug=pkg.split('/')[1];const dest=path.join(vendor,slug);fs.mkdirSync(dest,{recursive:true});
    // only latin + latin-ext + greek faces (keeps the app small)
    let c=fs.readFileSync(cssFile,'utf8');
    const blocks=c.split('}').filter(b=>b.includes('@font-face')).map(b=>b+'}').filter(b=>/latin|greek/.test(b)&&!/cyrillic|vietnamese/.test(b));
    for(const b of blocks){
      const m=b.match(/url\(\.\/files\/([^)]+)\)/g)||[];
      for(const u of m){const f=u.slice(12,-1);const srcF=path.join(dir,'files',f);if(fs.existsSync(srcF))fs.copyFileSync(srcF,path.join(dest,f));}
      css+=b.replace(/url\(\.\/files\//g,`url(./${slug}/`).replace(new RegExp(`'${from}'|"${from}"`,'g'),`'${to}'`)+'\n';
    }
  }
  fs.writeFileSync(path.join(vendor,'fonts.css'),css);
}
if(!fs.existsSync(path.join(vendor,'fonts.css')))fs.writeFileSync(path.join(vendor,'fonts.css'),'');
console.log('www built · version',version,'·',Math.round(html.length/1024),'KB');
