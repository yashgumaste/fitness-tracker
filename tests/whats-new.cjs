// What's new (scripts/whats-new.cjs, changelog.cjs): the most interesting first, fixes never described, one sentence for
// the update notification, and short notes for Google Play. Runs the script on a copy, so changelog.json isn't touched.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert'),{execFileSync}=require('child_process');
const {tidy,brief,problems}=require('../scripts/whats-new.cjs');
const it=(title,short,more)=>({icon:'map',title,sub:'A line',short,text:title+' is here.',...more});
const a=it('Route','your route draws itself'),b=it('Cups','coffees count'),k=it('Scan a packet','you can scan a packet',{key:true}),d=it('Dust','meals turn to dust');
const leak=it('Safer AI','requests can’t be copied',{text:'An exploit in the AI server is closed.'});

// order: key features, then as written, then one line for every fix; anything about security becomes a fix
assert.deepStrictEqual(tidy([{fix:true},a,leak,b,k,{fix:true}]).map(i=>i.title||i.text),['Scan a packet','Route','Cups','Bug fixes']);
assert.deepStrictEqual(tidy([{fix:true},{fix:'review'}]).map(i=>i.text),['Bug fixes and performance improvements']);
assert.deepStrictEqual(tidy(tidy([a,{fix:'review'}])),tidy([a,{fix:'review'}]));

// the sentence
assert.strictEqual(brief([a,b,d,k,{fix:true}]),'You can scan a packet, your route draws itself, and coffees count. Plus bug fixes.');
assert.strictEqual(brief([a,b]),'Your route draws itself and coffees count.');
assert.strictEqual(brief([{fix:true}]),'Bug fixes.');
assert.strictEqual(brief([]),'Bug fixes and performance improvements.');
assert.strictEqual(brief([{...a,short:undefined},b]),'Route · Cups.');   // an older entry without "short"
assert(brief([a,b,d].map(i=>({...i,short:i.short.repeat(3)}))).length<=120);

// what stops a local build
assert.deepStrictEqual(problems([a,{fix:true},{fix:'review'},it('Heart attack help','help is one tap away')]),[]);
for(const[x,re]of[[{fix:true,text:'The maps piled up'},/without any details/],[leak,/never describe/],[it('Fixed maps','maps are fixed'),/describes a bug/],
  [{...a,text:'x'.repeat(201)},/at most 200/],[{...a,short:''},/no "short"/],[{...a,short:'x'.repeat(36)},/at most 35/]])assert(problems([x]).some(p=>re.test(p)),re+' not in '+problems([x]));

// the script itself, on a copy
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'whats-new-'));fs.mkdirSync(path.join(dir,'scripts'));
for(const f of['changelog.cjs','whats-new.cjs','version.cjs'])fs.copyFileSync(path.join(__dirname,'../scripts',f),path.join(dir,'scripts',f));
const put=c=>fs.writeFileSync(path.join(dir,'changelog.json'),JSON.stringify(c)),read=f=>fs.readFileSync(path.join(dir,f),'utf8');
const run=(...x)=>execFileSync('node',[path.join(dir,'scripts/changelog.cjs'),...x],{cwd:dir}).toString();
const old={version:'1.5',date:'2027-01-01',items:[d,{fix:'review',text:'Bug fixes and performance improvements',icon:'bug_report'}]};
put({unreleased:[{fix:true},a,leak,b],releases:[old]});run('stamp','1.6');
let notes=read('release-notes.md'),c=JSON.parse(read('changelog.json'));
assert.strictEqual(notes.split('\n')[0],'Your route draws itself and coffees count. Plus bug fixes.');
assert(/\n- Bug fixes\n/.test(notes)&&!/exploit|Safer/i.test(notes+read('changelog.json')));
assert.deepStrictEqual(c.unreleased,[]);assert.strictEqual(c.releases[0].items.length,3);
put({unreleased:[],releases:[old]});run('stamp','1.6');
assert.strictEqual(read('release-notes.md').split('\n')[0],'Bug fixes and performance improvements.');
// Google Play: everything since the last Play version in one go, five changes and the fixes, 500 characters at most
put({unreleased:[{fix:true},a,b,...[1,2,3,4].map(n=>it('Change '+n,'x'))],releases:[old]});run('play','1.7','1.5');
notes=read('play-notes.txt');c=JSON.parse(read('changelog.json'));
assert(notes.startsWith('• Route: A line\n• Cups: A line\n'));assert(notes.endsWith('• …and 2 more in the app’s What’s new\n• Bug fixes and performance improvements\n'),notes);
assert.strictEqual(read('play-what.txt').trim(),'Your route draws itself, coffees count, and x. Plus bug fixes and performance improvements.');
assert.strictEqual(c.releases.length,1);assert.strictEqual(c.releases[0].items.filter(i=>i.fix).length,1);
fs.rmSync(dir,{recursive:true});
// the sentences the Play version's update notification reads: by build number, the newest 10 of each big version
const {add}=require('../scripts/play-note.cjs');let list={};for(let n=2001;n<2012;n++)list=add(list,String(n),'2.0-beta.'+(n-2000),'x');
list=add(list,'168','1.168','Bug fixes.');assert.strictEqual(Object.keys(list).length,11);assert(!list[2001]&&list[2011].version==='2.0-beta.11'&&list[168].what==='Bug fixes.');

// and what's waiting right now
const now=problems(JSON.parse(fs.readFileSync(path.join(__dirname,'../changelog.json'),'utf8')).unreleased);
if(now.length)console.log('changelog.json: '+now.join('\n'));
console.log('what’s new: ok');
