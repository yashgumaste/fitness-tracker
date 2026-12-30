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

// betas: their own names and build numbers, whatever 1.x does meanwhile, and 2.0 above the last of them
const b1=[...old,'v1.160'];
is({tags:b1,big:2,store:'github',beta:true},'2.0-beta.1',2001,'1.158');
is({tags:[...b1,'2.0-beta.1'],big:2,store:'play',beta:true},'2.0-beta.2',2002,'1.158');
const b2=[...b1,'2.0-beta.1','play-2.0-beta.2','v1.161','play-v1.162'];
is({tags:b2,big:1,store:'github'},'1.163',163,'1.162');   // 1.x nights carry on as if there were no betas
is({tags:b2,big:2,store:'github'},'2.0',2003,'1.162');
is({tags:[...b2,'v2.0'],big:2,store:'play'},'2.1',2004,'1.162');
is({tags:[...b2,'v2.0','play-v2.1'],big:3,store:'github'},'3.0',2005,'2.1');
is({tags:[...b2,'v2.0','play-v2.1'],big:3,store:'github',beta:true},'3.0-beta.1',3001,'2.1');
assert.throws(()=>next({tags:[...b2,'v2.0'],big:2,store:'github',beta:true}),/already out/);
assert.throws(()=>next({tags:b1,big:1,store:'github',beta:true}),/already out/);

// the GitHub app's own check, as it is in the code
const src=fs.readFileSync(path.join(__dirname,'../src/native.js'),'utf8'),fn=/const newerThan=([\s\S]*?return false;\};)/.exec(src);
const newerThan=eval('('+fn[1].replace(/;$/,'')+')');
for(const[a,b]of[['2.0','1.159'],['2.0','1.6'],['2.1','2.0'],['2.10','2.9'],['3.0','2.99'],['2.0','2.0-beta.1'],['2.0-beta.10','2.0-beta.9'],['2.0-beta.1','1.999'],['2.1-beta.1','2.0']]){assert(newerThan(a,b),a+' > '+b);assert(!newerThan(b,a),b+' > '+a);}
assert(!newerThan('2.0','2.0'));assert(!newerThan('2.0-beta.1','2.0-beta.1'));
console.log('version numbers: ok');
