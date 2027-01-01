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
  const N=day+'T';const C=[['HealthConnect','upsert',{records:[{type:'Steps',id:'t1',version:1,start:t-3600e3,end:t-60e3,count:1234},{type:'Weight',id:'w1',version:1,time:t-60e3,kg:70},
    {type:'Nutrition',id:'n1',version:1,time:t-60e3,name:'Dal',mealType:'Dinner',kcal:300,protein:12,carbs:40,fat:6},{type:'Hydration',id:'h1',version:1,time:t-60e3,ml:250},{type:'SleepSession',id:'s1',version:1,start:t-9*3600e3,end:t-2*3600e3,title:'Sleep'},
    {type:'ExerciseSession',id:'e1',version:1,start:t-3600e3,end:t-60e3,exercise:'walking',title:'Walk'},{type:'FloorsClimbed',id:'f1',version:1,start:t-3600e3,end:t-60e3,floors:4,auto:true}]}],
   ['HealthConnect','readSteps',{days:1,others:true}],['HealthConnect','readFloors',{days:1}],['HealthConnect','readStepBuckets',{days:1,minutes:60,others:true}],['HealthConnect','stepSources'],['HealthConnect','remove',{type:'Steps',ids:['t1']}],['HealthConnect','readSteps',{days:1,others:true}],
   ['LocalNotifications','schedule',{notifications:[{id:5,title:'T',body:'B',schedule:{at:iso(6e5),allowWhileIdle:true}}]}],['LocalNotifications','getPending'],['DriveBackup','schedule',{freq:'daily',wifiOnly:false}],['MoveReminder','configure',{on:true}]];
  for(const[p,m,a]of C)log(p+'.'+m,await call(p,m,a));
  // a walk: the permission question (and its callback), GPS, pause, resume, stop
  const w=call('WalkTracker','start',{kind:'walk'},60000);await sleep(3000);log('asked for location',tap('permission_allow_foreground_only_button'));log('WalkTracker.start',await w);
  for(let i=0;i<8;i++){sh(`adb emu geo fix ${73.85+i*0.0003} 18.52`);await sleep(1500);}
  sh('adb shell cmd statusbar expand-notifications');await sleep(1500);sh(`adb exec-out screencap -p > shots/${name}-notifications.png`);sh('adb shell cmd statusbar collapse');
  for(const[m,a]of[['status',{from:0}],['pause'],['resume'],['train',{plan:{}}],['sayTest',{text:'hello'}],['stop']])log('WalkTracker.'+m,await call('WalkTracker',m,a));
  // screens that open over the app and come back through a callback
  for(const[p,m,a]of[['HealthConnect','authorize',{read:['Steps'],write:['Hydration']}],['DriveBackup','signIn'],['Billing','buy'],['Printer','print',{html:'<b>x</b>',name:'x'}],['Speech','start'],['Share','share',{title:'x',text:'x'}]]){
    const r=call(p,m,a,9000);await sleep(5000);const top=(sh('adb shell dumpsys activity activities').match(/topResumedActivity=.*? (\S+\/\S+)/)||[])[1];for(let i=0;i<3&&!/fitnesstracker\/\.Main/.test((sh('adb shell dumpsys activity activities').match(/topResumedActivity=.*? (\S+\/\S+)/)||[])[1]||'');i++){sh('adb shell input keyevent 4');await sleep(1500);}log(p+'.'+m,(await r)+' · over it: '+top);sh(`adb shell am start -n ${P}/.MainActivity`);await sleep(1500);}
  // receivers and background work, as Android starts them
  for(const r of['WaterAlarmReceiver','LogAlarmReceiver','MoveVehicleReceiver','StepsWidget -a android.appwidget.action.APPWIDGET_UPDATE','WaterBootReceiver -a android.intent.action.BOOT_COMPLETED','LogBootReceiver -a android.intent.action.BOOT_COMPLETED','LiveBootReceiver -a android.intent.action.MY_PACKAGE_REPLACED'])log('receiver '+r,sh(`adb shell am broadcast -n ${P}/.${r}`).split('\n')[1]);
  const jobs=[...new Set([...sh(`adb shell dumpsys jobscheduler ${P}`).matchAll(/JOB (?:@\S+:)?#u0a\d+\/(\d+)/g)].map(m=>m[1]))];log('jobs',jobs.length);log('work names',sh(`adb shell 'sqlite3 /data/data/${P}/no_backup/androidx.work.workdb "select worker_class_name,state from workspec order by 1"'`).replace(/\n/g,' ')); 
  for(const j of jobs)sh(`adb shell cmd jobscheduler run -f -n androidx.work.systemjobscheduler ${P} ${j}`);await sleep(15000);
  sh(`adb shell am start -W -n ${P}/.ShotActivity --ei first 1 --ei last 1`);await sleep(14000);sh(`adb exec-out screencap -p > shots/${name}-widgets.png`);sh('adb shell input tap 925 625');
  sh(`adb shell am start -n ${P}/.MainActivity`);await sleep(2000);log('AppIcon.set',await call('AppIcon','set',{name:'teal'}));await sleep(3000);log('icon now',sh(`adb shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${P}`).split('\n')[1]);
  log('same process',sh(`adb shell pidof ${P}`).trim()===pid);
  fs.writeFileSync(`shots/${name}.txt`,out.join('\n')+'\n');process.exit(0);
})().catch(e=>{fs.writeFileSync(`shots/${name}.txt`,out.join('\n')+'\nFAILED '+e.stack);console.log(e);process.exit(0);});
