// Version numbers (scripts/version.cjs): the names, a build number that only goes up, and that installed apps see 2.0 as newer
const fs=require('fs'),path=require('path'),assert=require('assert');
const {next}=require('../scripts/version.cjs');
const old=['v1.6','v1.9','v1.10','play-v1.158','v1.159','junk','v2x'];
const is=(o,version,build,lastPlay)=>assert.deepStrictEqual(next(o),{version,build,lastPlay});

// 1.x as before: one above both, or the run number + 10
is({tags:old,big:1,store:'github',run:147},'1.160',160,'1.158');
is({tags:old,big:1,store:'github',run:200},'1.210',210,'1.158');
is({tags:old,big:1,store:'play',run:900},'1.160',160,'1.158');
is({tags:['v1.99'],big:1,store:'play'},'1.100',100,'1.99');
// the first 2.0 follows 1.159, and the run number has no say in it
is({tags:old,big:2,store:'play',run:51},'2.0',160,'1.158');
is({tags:old,big:2,store:'github',run:147},'2.0',160,'1.158');
assert.throws(()=>next({tags:[...old,'v2.0'],big:1,store:'github'}),/already out/);

// 60 nights through 2.x and 3.x: no name used twice, each build number one above the last
const tags=[...old],seen=new Set();let last=159;
for(let i=0;i<60;i++)for(const store of['github','play']){
  const v=next({tags,big:i<30?2:3,store,run:147+i});
  assert(!seen.has(v.version),v.version+' twice');seen.add(v.version);
  assert.strictEqual(v.build,last+1);last=v.build;tags.push((store==='play'?'play-v':'v')+v.version);
}
assert(seen.has('2.59')&&seen.has('3.0'));

// the GitHub app's own check, as it is in the code
const src=fs.readFileSync(path.join(__dirname,'../src/native.js'),'utf8'),fn=/const newerThan=([\s\S]*?return false;\});?/.exec(src);
const newerThan=eval('('+fn[1].replace(/;$/,'')+')');
for(const[a,b]of[['2.0','1.159'],['2.0','1.6'],['2.1','2.0'],['2.10','2.9'],['3.0','2.99']]){assert(newerThan(a,b),a+' > '+b);assert(!newerThan(b,a),b+' > '+a);}
assert(!newerThan('2.0','2.0'));
console.log('version numbers: ok');
