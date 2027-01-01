// calls every plugin through the page, as the app does, and writes the answers; run on the plain and the R8 build
const {execSync}=require('child_process'),fs=require('fs');const name=process.argv[2],P='com.yashgumaste.fitnesstracker';
const sh=c=>{try{return execSync(c,{encoding:'utf8',timeout:40000,stdio:['ignore','pipe','pipe']});}catch(e){return 'ERR '+(e.stdout||'')+(e.stderr||e.message);}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const out=[];const log=(k,v)=>{const s=k+' = '+v;out.push(s);console.log(s.slice(0,300));};
let ws,n=0;const wait={};
async function connect(){for(let i=0;i<40;i++){const pid=sh(`adb shell pidof ${P}`).trim();if(/^\d+$/.test(pid)){sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${pid}`);
  try{const l=await (await fetch('http://127.0.0.1:9222/json')).json();const t=l.find(x=>x.type==='page');if(t){ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
    ws.onmessage=m=>{const d=JSON.parse(m.data);if(wait[d.id]){wait[d.id](d);delete wait[d.id];}};return pid;}}catch(e){}}await sleep(2000);}throw new Error('no page');}
const ev=e=>new Promise(r=>{const id=++n;wait[id]=d=>r(d.result&&d.result.result?d.result.result.value:JSON.stringify(d));ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression:e,awaitPromise:true,returnByValue:true}}));setTimeout(()=>r('TIMEOUT'),30000);});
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
  const C=[['AppIcon','get'],['AppIcon','geometry'],['AppIcon','tick'],['AppIcon','cheer'],['AppIcon','set',{name:'green'}],['AppIcon','get'],['PhoneTheme','get'],['Opening','shown'],['PredictiveBack','setEnabled',{on:true}],
   ['HealthConnect','available'],['HealthConnect','granted'],['HealthConnect','upsert',{records:[{type:'Steps',id:'t1',start:iso(-3600e3),end:iso(-60e3),count:1234},{type:'Weight',id:'w1',time:iso(-60e3),kg:70}]}],
   ['HealthConnect','readSteps',{days:3,others:true}],['HealthConnect','readFloors',{days:2}],['HealthConnect','readStepBuckets',{days:1,minutes:60,others:true}],['HealthConnect','readStepMinutes',{date:day,others:true}],['HealthConnect','stepSources'],['HealthConnect','remove',{type:'Steps',ids:['t1']}],
   ['PhoneSteps','status'],['PhoneSteps','start'],['PhoneSteps','readBuckets',{days:1,minutes:60}],['PhoneSteps','readFloors',{days:1}],['PhoneSteps','readMinutes',{date:day}],['PhoneSteps','stop'],
   ['WaterReminder','schedule',{times:[t+9e5],goal:2500,todayMl:500,date:day,gapMin:45}],['WaterReminder','takeLogged'],['WaterReminder','takePick'],['WaterReminder','test'],
   ['LogReminder','schedule',{items:[{kind:'meal',at:t+9e5,title:'Dinner',body:'Log it',day}]}],['LogReminder','test',{kind:'sleep',title:'Sleep',body:'How long?'}],['LogReminder','takeOpen'],
   ['MoveReminder','configure',{on:true}],['MoveReminder','lines',{lines:['Walk a bit']}],['MoveReminder','test'],
   ['Widgets','status'],['Widgets','motion',{on:true}],['Widgets','live',{on:true}],['Widgets','update',{data:{at:t,accent:'#00FFFF',goal:'lose',stepGoal:10000,lo:1700,hi:1850,kmStep:0.0007,kps:0.035,restDay:1685,days:{},today:{date:day,steps:5000,hours:Array(24).fill(200),walkHours:[],walks:[],eat:900,pro:40,carbs:90,fat:20,meals:[]}}}],
   ['DriveBackup','status'],['DriveBackup','schedule',{freq:'daily',wifiOnly:false}],['DriveBackup','list'],['DriveBackup','backupNow'],
   ['Speech','available'],['Billing','plan'],['Billing','purchases'],['AiServer','info'],['AiServer','token'],['PlayUpdate','check'],['WalkTracker','voices'],
   ['Preferences','set',{key:'zz',value:'1'}],['Preferences','get',{key:'zz'}],['Filesystem','writeFile',{path:'a.txt',data:'hi',directory:'DATA',encoding:'utf8'}],['Filesystem','readFile',{path:'a.txt',directory:'DATA',encoding:'utf8'}],
   ['LocalNotifications','checkPermissions'],['LocalNotifications','schedule',{notifications:[{id:5,title:'T',body:'B',schedule:{at:iso(6e5),allowWhileIdle:true}}]}],['LocalNotifications','getPending'],['App','getInfo'],['StatusBar','getInfo']];
  for(const[p,m,a]of C)log(p+'.'+m,await call(p,m,a));
  // a walk: the permission question (and its callback), GPS, pause, resume, stop
  const w=call('WalkTracker','start',{kind:'walk'},60000);await sleep(3000);log('asked for location',tap('permission_allow_foreground_only_button'));log('WalkTracker.start',await w);
  for(let i=0;i<8;i++){sh(`adb emu geo fix ${73.85+i*0.0003} 18.52`);await sleep(1500);}
  sh('adb shell cmd statusbar expand-notifications');await sleep(1500);sh(`adb exec-out screencap -p > shots/${name}-notifications.png`);sh('adb shell cmd statusbar collapse');
  for(const[m,a]of[['status',{from:0}],['pause'],['resume'],['train',{plan:{}}],['sayTest',{text:'hello'}],['stop']])log('WalkTracker.'+m,await call('WalkTracker',m,a));
  // screens that open over the app and come back through a callback
  for(const[p,m,a]of[['HealthConnect','authorize',{read:['Steps'],write:['Hydration']}],['DriveBackup','signIn'],['Billing','buy'],['Printer','print',{html:'<b>x</b>',name:'x'}],['Speech','start'],['Share','share',{title:'x',text:'x'}]]){
    const r=call(p,m,a,9000);await sleep(5000);const top=(sh('adb shell dumpsys activity activities').match(/topResumedActivity=.*? (\S+\/\S+)/)||[])[1];sh('adb shell input keyevent 4');await sleep(1500);sh('adb shell input keyevent 4');log(p+'.'+m,(await r)+' · over it: '+top);sh(`adb shell am start -n ${P}/.MainActivity`);await sleep(1500);}
  // receivers and background work, as Android starts them
  for(const r of['WaterAlarmReceiver','LogAlarmReceiver','MoveVehicleReceiver','StepsWidget -a android.appwidget.action.APPWIDGET_UPDATE','WaterBootReceiver -a android.intent.action.BOOT_COMPLETED','LogBootReceiver -a android.intent.action.BOOT_COMPLETED','LiveBootReceiver -a android.intent.action.MY_PACKAGE_REPLACED'])log('receiver '+r,sh(`adb shell am broadcast -n ${P}/.${r}`).split('\n')[1]);
  const jobs=[...new Set([...sh(`adb shell dumpsys jobscheduler ${P}`).matchAll(/JOB (?:@\S+:)?#u0a\d+\/(\d+)/g)].map(m=>m[1]))];log('jobs',jobs.length);
  for(const j of jobs)sh(`adb shell cmd jobscheduler run -f -n androidx.work.systemjobscheduler ${P} ${j}`);await sleep(15000);
  sh(`adb shell am start -W -n ${P}/.ShotActivity --ei first 1 --ei last 1`);await sleep(14000);sh(`adb exec-out screencap -p > shots/${name}-widgets.png`);
  log('same process',sh(`adb shell pidof ${P}`).trim()===pid);
  fs.writeFileSync(`shots/${name}.txt`,out.join('\n')+'\n');process.exit(0);
})().catch(e=>{fs.writeFileSync(`shots/${name}.txt`,out.join('\n')+'\nFAILED '+e.stack);console.log(e);process.exit(0);});
