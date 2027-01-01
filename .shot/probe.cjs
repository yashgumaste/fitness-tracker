// calls every plugin through the page, as the app does, and writes the answers; run on the plain and the R8 build
const {execSync}=require('child_process'),fs=require('fs');const name=process.argv[2],P='com.yashgumaste.fitnesstracker';
const sh=c=>{try{return execSync(c,{encoding:'utf8',timeout:40000,stdio:['ignore','pipe','pipe']});}catch(e){return 'ERR '+(e.stdout||'')+(e.stderr||e.message);}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const out=[];const log=(k,v)=>{const s=k+' = '+v;out.push(s);fs.writeFileSync(`shots/${name}.txt`,out.join('\n')+'\n');console.log(s.slice(0,300));};
let ws,n=0;const wait={};
async function connect(){for(let i=0;i<40;i++){const pid=sh(`adb shell pidof ${P}`).trim();if(/^\d+$/.test(pid)){sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${pid}`);
  try{const l=await (await fetch('http://127.0.0.1:9222/json')).json();const t=l.find(x=>x.type==='page');if(t){ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
    ws.onmessage=m=>{const d=JSON.parse(m.data);if(wait[d.id]){wait[d.id](d);delete wait[d.id];}};return pid;}}catch(e){}}await sleep(2000);}throw new Error('no page');}
const ev=e=>new Promise(r=>{const id=++n;wait[id]=d=>r(d.result&&d.result.result?d.result.result.value:JSON.stringify(d));if(ws.readyState!==1){r('page gone');return;}ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression:e,awaitPromise:true,returnByValue:true}}));setTimeout(()=>r('TIMEOUT'),30000);});
const call=(p,m,a,ms=12000)=>ev(`Promise.race([window.Capacitor.nativePromise(${JSON.stringify(p)},${JSON.stringify(m)},${JSON.stringify(a||{})}).then(r=>'ok '+JSON.stringify(r)),new Promise(r=>setTimeout(()=>r('no answer'),${ms}))]).catch(e=>'rejected '+(e.code||'')+' '+(e.message||e))`);
const ui=()=>{sh('adb shell uiautomator dump /sdcard/u.xml');return sh('adb shell cat /sdcard/u.xml');};
const tap=re=>{const m=ui().match(new RegExp(`<node[^>]*(?:${re})[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`));if(!m)return false;sh(`adb shell input tap ${(+m[1]+ +m[3])/2|0} ${(+m[2]+ +m[4])/2|0}`);return true;};
(async()=>{
  sh(`adb shell am start -W -n ${P}/.MainActivity`);const pid=await connect();await sleep(12000);
  sh(`adb exec-out screencap -p > shots/${name}-open.png`);
  const heads=await ev(`JSON.stringify((window.Capacitor.PluginHeaders||[]).map(h=>h.name+': '+h.methods.map(m=>m.name).sort().join(' ')).sort())`);
  try{JSON.parse(heads).forEach(h=>log('plugin',h));}catch(e){log('plugins',heads);}
  log('page',await ev(`document.body.innerText.slice(0,200).replace(/\\s+/g,' ')`));
  const t=Date.now(),day=new Date().toISOString().slice(0,10),iso=x=>new Date(t+x).toISOString();
  // a walk: the permission question (and its callback), GPS, pause, resume, stop
  const w=call('WalkTracker','start',{kind:'walk'},60000);await sleep(4000);const onTop=()=>(sh('adb shell dumpsys activity activities').match(/topResumedActivity=.*? (\S+\/\S+)/)||[])[1]||'';log('over the app',onTop());let how='';
  for(let i=0;i<4&&/Grant/.test(onTop());i++){if(tap('permission_allow_foreground_only_button'))how='tapped';await sleep(1500);}
  if(/Grant/.test(onTop())){how='granted by adb, then back';sh(`adb shell pm grant ${P} android.permission.ACCESS_FINE_LOCATION`);sh(`adb shell pm grant ${P} android.permission.ACCESS_COARSE_LOCATION`);sh('adb shell input keyevent 4');}
  log('location',how);log('WalkTracker.start',await w);
  for(let i=0;i<8;i++){sh(`adb emu geo fix ${73.85+i*0.0003} 18.52`);await sleep(1500);}
  sh('adb shell cmd statusbar expand-notifications');await sleep(1500);sh(`adb exec-out screencap -p > shots/${name}-notifications.png`);sh('adb shell cmd statusbar collapse');
  for(const[m,a]of[['status',{from:0}],['pause'],['resume'],['train',{plan:{}}],['sayTest',{text:'hello'}],['stop']])log('WalkTracker.'+m,await call('WalkTracker',m,a));
  log('same process',sh(`adb shell pidof ${P}`).trim()===pid);
  fs.writeFileSync(`shots/${name}.txt`,out.join('\n')+'\n');process.exit(0);
})().catch(e=>{fs.writeFileSync(`shots/${name}.txt`,out.join('\n')+'\nFAILED '+e.stack);console.log(e);process.exit(0);});
