// The sentence on what's new for the Play version's update notification (native/PlayUpdateCheck.kt): Google Play tells
// the app only the build number that's waiting, so docs/play/whats-new.json on main says which version that is and what's
// new in it: {"168": {"version": "1.168", "what": "…"}}, the newest 10 builds of each big version (2.0's betas have
// higher build numbers than 1.x).
//   node scripts/play-note.cjs 1.168 168    (play.yml, once the version is sent; the sentence is in play-what.txt)
// Commits only that file, to main, from a copy of main of its own. Without it the notification just has no sentence.
const fs=require('fs'),os=require('os'),path=require('path'),{execFileSync}=require('child_process');
const root=path.join(__dirname,'..'),FILE='docs/play/whats-new.json';
function add(list,build,version,what){
  const all={...list,[build]:{version,what}},big=k=>all[k].version.split('.')[0],ks=Object.keys(all).map(Number).sort((a,b)=>a-b);
  return Object.fromEntries(ks.filter(k=>ks.filter(x=>big(x)===big(k)).slice(-10).includes(k)).map(k=>[k,all[k]]));
}
function save(version,build,what){
  const dir=path.join(os.tmpdir(),'play-note-'+process.pid),git=(cwd,...a)=>execFileSync('git',a,{cwd,stdio:['ignore','pipe','inherit']}).toString().trim();
  for(let i=1;;i++){
    try{
      git(root,'fetch','-q','origin','main');git(root,'worktree','add','-q','--detach',dir,'FETCH_HEAD');
      const f=path.join(dir,FILE),old=fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):{};
      fs.writeFileSync(f,JSON.stringify(add(old,build,version,what),null,2)+'\n');
      git(dir,'add',FILE);if(!git(dir,'status','--porcelain'))return;
      git(dir,'-c','user.name=Yash Gumaste','-c','user.email=51663164+yashgumaste@users.noreply.github.com','commit','-q',
        '-m',`Play update notification: ${version}`,'-m','Co-Authored-By: Claude <noreply@anthropic.com>');
      return git(dir,'push','-q','origin','HEAD:main');
    }catch(e){if(i===3)throw e;}
    finally{try{git(root,'worktree','remove','--force',dir);}catch(_){}}
  }
}
if(require.main===module){
  const [version,build]=process.argv.slice(2);if(!version||!/^\d+$/.test(build||''))throw new Error('usage: play-note.cjs <version> <build>');
  save(version,build,fs.readFileSync(path.join(root,'play-what.txt'),'utf8').trim());
  console.log(`${FILE}: ${version} (build ${build})`);
}
module.exports={add};
