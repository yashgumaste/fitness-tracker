// Runs after `npx cap add android`: permissions, keyboard behaviour, backup, version number,
// and the notification icon. Safe to run more than once.
const fs=require('fs'),path=require('path');
const app=path.join(__dirname,'..','android','app');
const run=parseInt(process.env.RUN||'1',10);
// STORE=play: the Google Play build. Play updates the app itself, so no self-updater (and no permission to install
// apps), and no USE_EXACT_ALARM (Play allows it only for alarm-clock and calendar apps): reminders use
// SCHEDULE_EXACT_ALARM when you allow "Alarms & reminders", and come within a few minutes otherwise.
const PLAY=process.env.STORE==='play';
// Firebase's settings for the app's AI (Play build): google-services.json, pasted whole into the FIREBASE_ANDROID_CONFIG secret
function serverConfig(){
  const raw=(process.env.FIREBASE_ANDROID_CONFIG||'').trim();if(!raw)return null;
  const j=JSON.parse(raw),pkg='com.yashgumaste.fitnesstracker';
  const c=(j.client||[]).find(x=>x&&x.client_info&&x.client_info.android_client_info&&x.client_info.android_client_info.package_name===pkg);
  if(!c)throw new Error('FIREBASE_ANDROID_CONFIG has no Android app for '+pkg+' (add it in Firebase → Project settings)');
  const out={projectId:j.project_info.project_id,sender:String(j.project_info.project_number||''),appId:c.client_info.mobilesdk_app_id,apiKey:((c.api_key||[])[0]||{}).current_key};
  if(!out.projectId||!out.appId||!out.apiKey)throw new Error('FIREBASE_ANDROID_CONFIG is missing the project id, app id or API key');
  return out;
}

// Manifest
const mf=path.join(app,'src/main/AndroidManifest.xml');
let m=fs.readFileSync(mf,'utf8');
for(const perm of ['android.permission.POST_NOTIFICATIONS','android.permission.VIBRATE','android.permission.RECEIVE_BOOT_COMPLETED','android.permission.WAKE_LOCK','android.permission.REQUEST_INSTALL_PACKAGES','android.permission.ACTIVITY_RECOGNITION','com.google.android.gms.permission.ACTIVITY_RECOGNITION',
  'android.permission.ACCESS_FINE_LOCATION','android.permission.ACCESS_COARSE_LOCATION','android.permission.FOREGROUND_SERVICE','android.permission.FOREGROUND_SERVICE_LOCATION','android.permission.FOREGROUND_SERVICE_HEALTH','android.permission.POST_PROMOTED_NOTIFICATIONS']){
  if(PLAY&&perm==='android.permission.REQUEST_INSTALL_PACKAGES')continue;
  if(!m.includes(perm))m=m.replace('</manifest>',`    <uses-permission android:name="${perm}" />\n</manifest>`);
}
// Exact alarms, so reminders come on time (without them Android may hold an alarm back by an hour to save battery):
// USE_EXACT_ALARM is granted on install on Android 13+; SCHEDULE_EXACT_ALARM covers Android 12
if(PLAY){if(!m.includes('android.permission.SCHEDULE_EXACT_ALARM'))m=m.replace('</manifest>','    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />\n</manifest>');}
else{if(!m.includes('android.permission.USE_EXACT_ALARM'))m=m.replace('</manifest>','    <uses-permission android:name="android.permission.USE_EXACT_ALARM" />\n</manifest>');
  if(!m.includes('android.permission.SCHEDULE_EXACT_ALARM'))m=m.replace('</manifest>','    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32" />\n</manifest>');}
if(!m.includes('android.hardware.sensor.stepcounter'))m=m.replace('</manifest>','    <uses-feature android:name="android.hardware.sensor.stepcounter" android:required="false" />\n</manifest>');
if(!/windowSoftInputMode/.test(m))m=m.replace(/<activity\b/,'<activity\n            android:windowSoftInputMode="adjustResize"');
// predictive back (Android 13+): the back gesture previews where it goes (PredictiveBackPlugin)
if(!/enableOnBackInvokedCallback/.test(m))m=m.replace(/<application\b/,'<application\n        android:enableOnBackInvokedCallback="true"');
if(!/android:allowBackup/.test(m))m=m.replace(/<application\b/,'<application\n        android:allowBackup="true"');
else m=m.replace(/android:allowBackup="false"/,'android:allowBackup="true"');
// Accent-coloured launcher icons (activity aliases)
const icons=require('./app-icons.cjs');
m=icons.manifest(m,'com.yashgumaste.fitnesstracker');
if(/<activity[^>]*MainActivity[\s\S]*?category\.LAUNCHER[\s\S]*?<\/activity>/.test(m))throw new Error('MainActivity still has the launcher filter — icon aliases would duplicate the app icon');
// Health Connect: permissions, the screens Health Connect opens to explain them, and package visibility
const HC=['READ_STEPS','READ_FLOORS_CLIMBED','WRITE_FLOORS_CLIMBED','READ_HEALTH_DATA_IN_BACKGROUND','WRITE_NUTRITION','WRITE_HYDRATION','WRITE_EXERCISE','WRITE_WEIGHT','WRITE_SLEEP','WRITE_STEPS','WRITE_DISTANCE','WRITE_EXERCISE_ROUTE'];
for(const h of HC){const perm='android.permission.health.'+h;
  if(!m.includes(perm))m=m.replace('</manifest>',`    <uses-permission android:name="${perm}" />\n</manifest>`);}
// the phone's speech input ("Say what you ate", native/SpeechPlugin.kt): Android 11+ hides other apps unless asked for
if(!m.includes('android.speech.action.RECOGNIZE_SPEECH'))
  m=m.replace('</manifest>','    <queries>\n        <intent><action android:name="android.speech.action.RECOGNIZE_SPEECH" /></intent>\n    </queries>\n</manifest>');
// live speech in the box (SpeechRecognizer): the microphone, and seeing the phone's speech service on Android 11+
if(!m.includes('android.permission.RECORD_AUDIO'))m=m.replace('</manifest>','    <uses-permission android:name="android.permission.RECORD_AUDIO" />\n</manifest>');
if(!m.includes('android.speech.RecognitionService'))
  m=m.replace('</manifest>','    <queries>\n        <intent><action android:name="android.speech.RecognitionService" /></intent>\n    </queries>\n</manifest>');
// which home screen it is (animated widgets wait for a restart on Niagara, native/WidgetMotion.kt)
if(!m.includes('android.intent.category.HOME'))
  m=m.replace('</manifest>','    <queries>\n        <intent><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.HOME" /></intent>\n    </queries>\n</manifest>');
if(!m.includes('com.google.android.apps.healthdata'))
  m=m.replace('</manifest>','    <queries>\n        <package android:name="com.google.android.apps.healthdata" />\n    </queries>\n</manifest>');
if(!m.includes('ACTION_SHOW_PERMISSIONS_RATIONALE'))
  m=m.replace(/(<activity\b[^>]*MainActivity[\s\S]*?>)/,`$1
            <intent-filter>
                <action android:name="androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE" />
            </intent-filter>`);
// an invite link to free Pro (yashfit://pro/CODE, from the AI server's page; Play build)
if(PLAY&&!m.includes('android:scheme="yashfit"'))
  m=m.replace(/(<activity\b[^>]*MainActivity[\s\S]*?>)/,`$1
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="yashfit" android:host="pro" />
            </intent-filter>`);
if(!m.includes('ViewPermissionUsageActivity'))
  m=m.replace('</application>',`        <activity-alias
            android:name="ViewPermissionUsageActivity"
            android:exported="true"
            android:targetActivity=".MainActivity"
            android:permission="android.permission.START_VIEW_PERMISSION_USAGE">
            <intent-filter>
                <action android:name="android.intent.action.VIEW_PERMISSION_USAGE" />
                <category android:name="android.intent.category.HEALTH_PERMISSIONS" />
            </intent-filter>
        </activity-alias>
    </application>`);
fs.writeFileSync(mf,m);
icons.write(path.join(app,'src/main/res'));
// Android's own launch splash: same background as the icon (white in light mode, black in dark mode), so it flows
// straight into the app's loading screen, which draws the same apple in the same place. Only touches the launch theme
// if it's built on Theme.SplashScreen (Capacitor's template); otherwise leaves it alone. Android 8 to 11 draw the theme's
// android:background instead (a black picture), so that gets the same colour; and the app's own window has it too, so
// nothing of another colour shows before the page does (native/OpeningPlugin.kt).
{const st=path.join(app,'src/main/res/values/styles.xml');
  if(fs.existsSync(st)){let x=fs.readFileSync(st,'utf8');
    const re=/(<style name="AppTheme\.NoActionBarLaunch" parent="Theme\.SplashScreen[^"]*">)([\s\S]*?)(<\/style>)/;
    if(re.test(x)&&!x.includes('windowSplashScreenBackground')){
      x=x.replace(re,(all,o,body,c)=>`${o}${body}    <item name="windowSplashScreenBackground">@color/ic_bg</item>\n    ${c}`);fs.writeFileSync(st,x);}
    else if(!re.test(x))console.warn('patch-android: launch theme is not Theme.SplashScreen; splash background left as is');
    x=x.replace(/(<style name="AppTheme\.NoActionBarLaunch"[\s\S]*?<item name="android:background">)@drawable\/splash</,'$1@color/ic_bg<');
    if(!x.includes('"android:windowBackground"')){
      x=x.replace(/(<style name="AppTheme\.NoActionBar" [^>]*>)/,'$1\n        <item name="android:windowBackground">@color/ic_bg</item>');
      if(!x.includes('"android:windowBackground"'))throw new Error('Could not set the window colour in styles.xml:\n'+x);}
    fs.writeFileSync(st,x);}}

// Kotlin + Health Connect library (needs Android 8.0+, minSdk 26)
const vars=path.join(app,'..','variables.gradle');
if(fs.existsSync(vars)){let v=fs.readFileSync(vars,'utf8');
  v=v.replace(/minSdkVersion\s*=\s*(\d+)/,(s,n)=>`minSdkVersion = ${Math.max(26,+n)}`);fs.writeFileSync(vars,v);}
const rootGradle=path.join(app,'..','build.gradle');
let rg=fs.readFileSync(rootGradle,'utf8');
if(!rg.includes('kotlin-gradle-plugin')){
  rg=rg.replace(/(classpath ['"]com\.android\.tools\.build:gradle:[^'"]+['"])/,`$1\n        classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.20'`);
  if(!rg.includes('kotlin-gradle-plugin'))throw new Error('Could not add the Kotlin plugin to android/build.gradle');
  fs.writeFileSync(rootGradle,rg);
}
const appGradle=path.join(app,'build.gradle');
let ag=fs.readFileSync(appGradle,'utf8');
if(!ag.includes('kotlin-android')){
  ag=ag.replace(/apply plugin: ['"]com\.android\.application['"]/,m0=>m0+`\napply plugin: 'kotlin-android'`);
  ag+=`
dependencies {
    implementation "androidx.health.connect:connect-client:1.1.0"
    implementation "org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2"
    implementation "androidx.work:work-runtime-ktx:2.10.1"
    implementation "com.google.android.gms:play-services-auth:21.3.0"
    implementation "com.google.android.gms:play-services-location:21.3.0"
    // the phone counts steps itself (Recording API, on-device), see native/PhoneStepsPlugin.kt
    implementation "com.google.android.gms:play-services-fitness:21.3.0"
${PLAY?`    // the app's AI (Google Play build): App Check with Play Integrity, see native/AiServerPlugin.kt
    implementation platform("com.google.firebase:firebase-bom:35.2.0")
    implementation "com.google.firebase:firebase-appcheck-playintegrity"
    // "an update is waiting on Google Play", see native/PlayUpdatePlugin.kt
    implementation "com.google.android.play:app-update:2.1.0"
    // Pro, bought through Google Play, see native/BillingPlugin.kt
    implementation "com.android.billingclient:billing:9.2.1"
`:''}}
tasks.withType(org.jetbrains.kotlin.gradle.tasks.KotlinCompile).configureEach {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.fromTarget(android.compileOptions.targetCompatibility.toString())) }
}
`;
  if(!ag.includes("kotlin-android"))throw new Error('Could not apply Kotlin in app/build.gradle');
  fs.writeFileSync(appGradle,ag);
}

// The numbers of the layouts and views the home-screen widgets use stay the same in every version (as in 1.145). A
// launcher can keep using the app's old files after an update (Niagara does), and there a changed number is another
// layout: the Dashboard's new layout moved lm_widget onto the number of Capacitor's "This app requires a WebView to
// work" page. Never change a number here; a new layout or view for the widgets gets a line with one well past the
// others (0x7f0b0100, 0x7f080200 and up).
const WIDGET_IDS={'layout/lm_tap':'0x7f0b0023','layout/lm_widget':'0x7f0b0024','id/lm_img':'0x7f080078','id/lm_img_l':'0x7f080079',
  'id/lm_root':'0x7f08007a','id/lm_tap':'0x7f08007b','id/lm_tap_pad':'0x7f08007c','id/lm_taps':'0x7f08007d',
  // animated widgets (native/WidgetMotion.kt)
  'layout/lm_live':'0x7f0b0100','layout/lm_flip':'0x7f0b0101','layout/lm_flip_slow':'0x7f0b0102','layout/lm_frame':'0x7f0b0103','layout/lm_crop':'0x7f0b0104','layout/lm_once':'0x7f0b0105','layout/lm_once_slow':'0x7f0b0106',
  'id/lm_anim':'0x7f080200','id/lm_anim_l':'0x7f080201','id/lm_live_img':'0x7f080202','id/lm_live_parts':'0x7f080203','id/lm_box1':'0x7f080204','id/lm_flip':'0x7f080205',
  'id/lm_frame':'0x7f080206','id/lm_box2':'0x7f080207','id/lm_crop':'0x7f080208','id/lm_from':'0x7f080209','id/lm_run':'0x7f08020a',
  'layout/lm_stage':'0x7f0b0107','id/lm_box3':'0x7f08020b','id/lm_box4':'0x7f08020c','id/lm_sizer':'0x7f08020d','id/lm_stage_in':'0x7f08020e'};
fs.writeFileSync(path.join(app,'widget-ids.txt'),Object.entries(WIDGET_IDS).map(([n,id])=>`com.yashgumaste.fitnesstracker:${n} = ${id}\n`).join(''));
if(!ag.includes('--stable-ids')){
  ag+=`
android { androidResources { additionalParameters '--stable-ids', file('widget-ids.txt').absolutePath } }
`;
  fs.writeFileSync(appGradle,ag);
}

// R8 makes the app's code smaller and faster, and renames it (Google Play asks for it from 15 Feb 2027: shrinking,
// optimization and obfuscation of at least 25% each). Capacitor, WorkManager, Firebase and Play's libraries bring the rules
// for what they look up by name. The pictures and sounds stay as they are (no shrinkResources): some are found by name.
// The names for crash reports are in the App Bundle, so Play Console shows them readable.
if(!/minifyEnabled true/.test(ag)){
  ag=ag.replace(/minifyEnabled false/,'minifyEnabled true').replace(/getDefaultProguardFile\('proguard-android\.txt'\)/,"getDefaultProguardFile('proguard-android-optimize.txt')");
  if(!/minifyEnabled true/.test(ag)||!ag.includes('proguard-android-optimize.txt'))throw new Error('Could not turn on R8 in app/build.gradle');
  fs.writeFileSync(appGradle,ag);
  fs.appendFileSync(path.join(app,'proguard-rules.pro'),'\n# line numbers in crash reports\n-keepattributes SourceFile,LineNumberTable\n-renamesourcefileattribute SourceFile\n');
}

// Register the AppIcon plugin in MainActivity
const javaDir=path.join(app,'src/main/java/com/yashgumaste/fitnesstracker');
// AppIcon plugin: its list of icon names comes from app-icons.cjs, so the two always match
fs.writeFileSync(path.join(javaDir,'AppIconPlugin.java'),fs.readFileSync(path.join(__dirname,'..','native','AppIconPlugin.java'),'utf8')
  .replace(/static final String\[\] NAMES = \{[^}]*\};/,`static final String[] NAMES = {${icons.ACCENTS.map(([n])=>JSON.stringify(n)).join(',')}};`));
fs.copyFileSync(path.join(__dirname,'..','native','HealthConnectPlugin.kt'),path.join(javaDir,'HealthConnectPlugin.kt'));
// The Google Play build carries no updater code at all (Play forbids apps updating themselves, and scans for it):
// no download-and-install plugin, and an empty update check
if(!PLAY)fs.copyFileSync(path.join(__dirname,'..','native','AppUpdatePlugin.java'),path.join(javaDir,'AppUpdatePlugin.java'));
else try{fs.unlinkSync(path.join(javaDir,'AppUpdatePlugin.java'));}catch(_){}
fs.copyFileSync(path.join(__dirname,'..','native','MoveReminderPlugin.kt'),path.join(javaDir,'MoveReminderPlugin.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','WaterReminderPlugin.kt'),path.join(javaDir,'WaterReminderPlugin.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','WalkTrackerPlugin.kt'),path.join(javaDir,'WalkTrackerPlugin.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','WalkCard.kt'),path.join(javaDir,'WalkCard.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','DriveBackupPlugin.kt'),path.join(javaDir,'DriveBackupPlugin.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','LogReminderPlugin.kt'),path.join(javaDir,'LogReminderPlugin.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','ThemePlugin.kt'),path.join(javaDir,'ThemePlugin.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','OpeningPlugin.kt'),path.join(javaDir,'OpeningPlugin.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','PrintPlugin.kt'),path.join(javaDir,'PrintPlugin.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','PhoneStepsPlugin.kt'),path.join(javaDir,'PhoneStepsPlugin.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','PredictiveBackPlugin.kt'),path.join(javaDir,'PredictiveBackPlugin.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','SpeechPlugin.kt'),path.join(javaDir,'SpeechPlugin.kt'));
// the "update ready" check: GitHub's latest release in the GitHub build, Play's in-app updates API in the Play build
fs.copyFileSync(path.join(__dirname,'..','native',PLAY?'PlayUpdateCheck.kt':'UpdateCheck.kt'),path.join(javaDir,'UpdateCheck.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','UpdateNote.kt'),path.join(javaDir,'UpdateNote.kt'));
// which store this build is for (the update check stays off in the Play build)
fs.writeFileSync(path.join(javaDir,'StoreKind.kt'),`package com.yashgumaste.fitnesstracker\n\n/** Written by scripts/patch-android.cjs: true in the Google Play build */\nobject StoreKind { const val PLAY = ${PLAY} }\n`);
// The app's AI (Google Play build): the App Check plugin, and Firebase's settings from the FIREBASE_ANDROID_CONFIG secret
// (google-services.json). Without the secret the plugin is still there, and says the AI isn't set up.
if(PLAY){
  fs.copyFileSync(path.join(__dirname,'..','native','AiServerPlugin.kt'),path.join(javaDir,'AiServerPlugin.kt'));
  fs.copyFileSync(path.join(__dirname,'..','native','PlayUpdatePlugin.kt'),path.join(javaDir,'PlayUpdatePlugin.kt'));
  fs.copyFileSync(path.join(__dirname,'..','native','BillingPlugin.kt'),path.join(javaDir,'BillingPlugin.kt'));
  const sc=serverConfig(),q=v=>{if(!/^[\w:./-]*$/.test(v))throw new Error('Unexpected value in FIREBASE_ANDROID_CONFIG: '+v);return JSON.stringify(v);};
  fs.writeFileSync(path.join(javaDir,'ServerConfig.kt'),`package com.yashgumaste.fitnesstracker

/** Written by scripts/patch-android.cjs from the FIREBASE_ANDROID_CONFIG secret: the app's AI server (server/) */
object ServerConfig {
    const val READY = ${!!sc}
    const val PROJECT_ID = ${q(sc?sc.projectId:'')}
    const val APP_ID = ${q(sc?sc.appId:'')}
    const val API_KEY = ${q(sc?sc.apiKey:'')}
    const val SENDER_ID = ${q(sc?sc.sender:'')}
    const val URL = ${q(sc?`https://asia-south1-${sc.projectId}.cloudfunctions.net/ai`:'')}
}
`);
  console.log(sc?'app’s AI server: '+sc.projectId:'app’s AI server: not set up (no FIREBASE_ANDROID_CONFIG)');
}
fs.copyFileSync(path.join(__dirname,'..','native','LiveWidgets.kt'),path.join(javaDir,'LiveWidgets.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','WidgetPlugin.kt'),path.join(javaDir,'WidgetPlugin.kt'));
fs.copyFileSync(path.join(__dirname,'..','native','WidgetMotion.kt'),path.join(javaDir,'WidgetMotion.kt'));
const ma=path.join(javaDir,'MainActivity.java');
let j=fs.readFileSync(ma,'utf8');
if(!j.includes('AppIconPlugin')){
  j=j.replace(/public class MainActivity extends BridgeActivity\s*\{\s*\}/,
`public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(AppIconPlugin.class);
        registerPlugin(HealthConnectPlugin.class);
${PLAY?'':'        registerPlugin(AppUpdatePlugin.class);\n'}        registerPlugin(MoveReminderPlugin.class);
        registerPlugin(WaterReminderPlugin.class);
        registerPlugin(WalkTrackerPlugin.class);
        registerPlugin(DriveBackupPlugin.class);
        registerPlugin(LogReminderPlugin.class);
        registerPlugin(WidgetPlugin.class);
        registerPlugin(ThemePlugin.class);
        registerPlugin(OpeningPlugin.class);
        registerPlugin(PrintPlugin.class);
        registerPlugin(PhoneStepsPlugin.class);
        registerPlugin(PredictiveBackPlugin.class);
        registerPlugin(SpeechPlugin.class);
${PLAY?'        registerPlugin(AiServerPlugin.class);\n        registerPlugin(PlayUpdatePlugin.class);\n        registerPlugin(BillingPlugin.class);\n':''}        super.onCreate(savedInstanceState);
        // Android's font size setting enlarges the app's text too. Up to 15% bigger is kept; more than that
        // pushed cards and the dock past the edge of the screen, so the page slid sideways.
        try {
            // On a narrow screen (a small phone, or Display size set large) only 5%: the app is already shown
            // smaller there to fit (app size, see app.html), and bigger text wrapped and spilled off.
            android.content.res.Configuration cfg = getResources().getConfiguration();
            float scale = cfg.fontScale, most = cfg.screenWidthDp > 0 && cfg.screenWidthDp < 360 ? 1.05f : 1.15f;
            getBridge().getWebView().getSettings().setTextZoom(Math.round(Math.min(Math.max(scale, 1f), most) * 100));
        } catch (Exception e) { }
        // no pinch or double-tap zoom: the page is laid out for the phone's screen (see the viewport in app.html)
        try {
            android.webkit.WebSettings ws = getBridge().getWebView().getSettings();
            ws.setSupportZoom(false); ws.setBuiltInZoomControls(false); ws.setDisplayZoomControls(false);
            // the page's own width is used (app size, Settings → Look & feel); it says width=device-width unless resized
            ws.setUseWideViewPort(true); ws.setLoadWithOverviewMode(false);
        } catch (Exception e) { }
    }
}`);
  if(!j.includes('AppIconPlugin'))throw new Error('Could not register AppIconPlugin in MainActivity:\n'+j);
  fs.writeFileSync(ma,j);
}

// Version: the name people see (APP_VERSION) and Android's build number (RUN), both from scripts/version.cjs
for(const f of ['build.gradle','build.gradle.kts']){
  const p=path.join(app,f);if(!fs.existsSync(p))continue;
  let g=fs.readFileSync(p,'utf8');
  g=g.replace(/versionCode\s*(=\s*)?\d+/,(s,eq)=>`versionCode ${eq||''}${run}`).replace(/versionName\s*(=\s*)?"[^"]*"/,(s,eq)=>`versionName ${eq||''}"${process.env.APP_VERSION||'1.'+run}"`);
  fs.writeFileSync(p,g);
}

// Notification icon (white water drop)
// the celebration sound (step goal, records): made by scripts/cheer-sound.cjs, used by the notification and the app
{const raw=path.join(app,'src/main/res/raw');fs.mkdirSync(raw,{recursive:true});fs.writeFileSync(path.join(raw,'lm_cheer.wav'),require('./cheer-sound.cjs').wav(22050));}
const dr=path.join(app,'src/main/res/drawable');fs.mkdirSync(dr,{recursive:true});
fs.writeFileSync(path.join(dr,'ic_stat_water.xml'),`<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
  <path android:fillColor="#FFFFFFFF" android:pathData="M12,2.2C12,2.2 5.5,9.6 5.5,14.4C5.5,18.1 8.4,21 12,21C15.6,21 18.5,18.1 18.5,14.4C18.5,9.6 12,2.2 12,2.2Z"/>
</vector>
`);
// Notification icon for move reminders (white walking figure)
fs.writeFileSync(path.join(dr,'ic_stat_walk.xml'),`<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
  <path android:fillColor="#FFFFFFFF" android:pathData="M13.5,5.5C14.6,5.5 15.5,4.6 15.5,3.5S14.6,1.5 13.5,1.5 11.5,2.4 11.5,3.5 12.4,5.5 13.5,5.5ZM9.8,8.9L7,23H9.1L10.9,15L13,17V23H15V15.5L12.9,13.5L13.5,10.5C14.8,12 16.8,13 19,13V11C17.1,11 15.5,10 14.7,8.6L13.7,7C13.3,6.4 12.7,6 12,6C11.7,6 11.5,6.1 11.2,6.1L6,8.3V13H8V9.6L9.8,8.9Z"/>
</vector>
`);
// Pictures shown inside notifications (the round image on the right): water and walking
const DROP='M12,2.2C12,2.2 5.5,9.6 5.5,14.4C5.5,18.1 8.4,21 12,21C15.6,21 18.5,18.1 18.5,14.4C18.5,9.6 12,2.2 12,2.2Z';
const WALKER='M13.5,5.5C14.6,5.5 15.5,4.6 15.5,3.5S14.6,1.5 13.5,1.5 11.5,2.4 11.5,3.5 12.4,5.5 13.5,5.5ZM9.8,8.9L7,23H9.1L10.9,15L13,17V23H15V15.5L12.9,13.5L13.5,10.5C14.8,12 16.8,13 19,13V11C17.1,11 15.5,10 14.7,8.6L13.7,7C13.3,6.4 12.7,6 12,6C11.7,6 11.5,6.1 11.2,6.1L6,8.3V13H8V9.6L9.8,8.9Z';
const big=(bg,fg,d)=>`<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="96dp" android:height="96dp" android:viewportWidth="96" android:viewportHeight="96">
  <path android:fillColor="${bg}" android:pathData="M48,0A48,48 0,1 1,48,96A48,48 0,1 1,48,0Z"/>
  <group android:translateX="19.2" android:translateY="19.2" android:scaleX="2.4" android:scaleY="2.4">
    <path android:fillColor="${fg}" android:pathData="${d}"/>
  </group>
</vector>
`;
fs.writeFileSync(path.join(dr,'ic_large_water.xml'),big('#FF4FC3F7','#FFFFFFFF',DROP));
fs.writeFileSync(path.join(dr,'ic_large_walk.xml'),big('#FF5CF2A6','#FF00391F',WALKER));
// the walk notification's own pictures, white on its coloured card (Material Symbols Rounded, filled; see native/WalkCard.kt)
const CARD={
  walk:'M419-378 345-63q-2 11-10.33 17t-19.19 6Q301-40 291.5-51T285-76l109-550-101 43v103q0 12.75-8.68 21.37-8.67 8.63-21.5 8.63-12.82 0-21.82-8.91-9-8.92-9-22.09v-122q0-9.33 4.88-16.72 4.87-7.39 13.12-11.28l174.29-73.22Q438-710 453.5-711.5T484-710q17 3 29.5 10.87Q526-691.25 534-679l42 66q16 24 35.5 43t42.5 33q17 10 34.5 16t36.5 9q12.11 2.25 20.05 10.87 7.95 8.63 7.95 21.38 0 12.75-8.78 21.25T723-452q-59-7-105.5-35.5T533-568l-38 152 82 74q5 4.55 7.5 10.24T587-320v250q0 12.75-8.68 21.37-8.67 8.63-21.5 8.63-12.82 0-21.32-8.63Q527-57.25 527-70v-210l-108-98Zm69.5-397.42q-21.5-21.42-21.5-51.5t21.42-51.58q21.42-21.5 51.5-21.5t51.58 21.42q21.5 21.42 21.5 51.5t-21.42 51.58q-21.42 21.5-51.5 21.5t-51.58-21.42Z',
  jog:'M535-70v-209l-108-99-36 159q-3 12-13 18.5t-22 4.5l-208-43q-11-2-18-12t-5-22q2-12 12.5-18t21.5-4l171 34 73-369-100 47v104q0 13-8.5 21.5T273-449q-13 0-21.5-8.5T243-479v-125q0-9 5-16.5t13-11.5l146-61q32-14 45.5-17.5T480-714q20 0 35.5 8.5T542-680l42 67q23 37 60 65.5t86 36.5q13 2 21.5 10.5T760-479q0 12-8.5 21t-20.5 7q-57-6-102.5-36.5T543-573l-39 158 81 75q5 5 7.5 10.5T595-318v248q0 13-8.5 21.5T565-40q-13 0-21.5-8.5T535-70Zm-46.5-705.5Q467-797 467-827t21.5-51.5Q510-900 540-900t51.5 21.5Q613-857 613-827t-21.5 51.5Q570-754 540-754t-51.5-21.5Z',
  push:'M418-340q25 25 63 23.5t55-27.5l180-271q7-11-1.5-19.5T695-636L424-456q-26 18-28.5 54.5T418-340ZM192-160q-18 0-34-8.5T134-193q-26-48-40-100T80-399q0-83 31.5-156T197-682.5q54-54.5 126.5-86T478-800q83 0 156.5 31.5t128 86Q817-628 848.5-555T880-399q0 54-13 106.5T827-193q-9 16-25 24.5t-34 8.5H192Z',
  pause:'M615-200q-24.75 0-42.37-17.63Q555-235.25 555-260v-440q0-24.75 17.63-42.38Q590.25-760 615-760h55q24.75 0 42.38 17.62Q730-724.75 730-700v440q0 24.75-17.62 42.37Q694.75-200 670-200h-55Zm-325 0q-24.75 0-42.37-17.63Q230-235.25 230-260v-440q0-24.75 17.63-42.38Q265.25-760 290-760h55q24.75 0 42.38 17.62Q405-724.75 405-700v440q0 24.75-17.62 42.37Q369.75-200 345-200h-55Z',
};
for(const[k,d]of Object.entries(CARD))fs.writeFileSync(path.join(dr,`ic_card_${k}.xml`),`<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="96dp" android:height="96dp" android:viewportWidth="960" android:viewportHeight="960">
  <group android:translateY="960">
    <path android:fillColor="#FFFFFFFF" android:pathData="${d}"/>
  </group>
</vector>
`);
// ...and for logging reminders: a moon (sleep) and a fork and knife (meals)
const MOON='M12.34,2.02C6.59,1.82 2,6.42 2,12c0,5.52 4.48,10 10,10c3.71,0 6.93,-2.02 8.66,-5.02C13.15,16.73 8.57,8.55 12.34,2.02z';
const MEAL='M11,9H9V2H7v7H5V2H3v7c0,2.12 1.66,3.84 3.75,3.97V22h2.5v-9.03C11.34,12.84 13,11.12 13,9V2h-2V9zM16,6v8h2.5v8H21V2C18.24,2 16,4.24 16,6z';
fs.writeFileSync(path.join(dr,'ic_large_sleep.xml'),big('#FFB39DDB','#FF21005D',MOON));
fs.writeFileSync(path.join(dr,'ic_large_meal.xml'),big('#FFFFB74D','#FF3E2400',MEAL));
// ...and for the coach's nudges: a star (keep a good habit going) and a light bulb (get the coach's plan)
const STAR='M12,17.27L18.18,21l-1.64,-7.03L22,9.24l-7.19,-0.61L12,2 9.19,8.63 2,9.24l5.46,4.73L5.82,21z';
const BULB='M9,21c0,0.55 0.45,1 1,1h4c0.55,0 1,-0.45 1,-1v-1H9v1zM12,2C8.14,2 5,5.14 5,9c0,2.38 1.19,4.47 3,5.74V17c0,0.55 0.45,1 1,1h6c0.55,0 1,-0.45 1,-1v-2.26c1.81,-1.27 3,-3.36 3,-5.74c0,-3.86 -3.14,-7 -7,-7z';
fs.writeFileSync(path.join(dr,'ic_large_star.xml'),big('#FFFFD54F','#FF3E2E00',STAR));
fs.writeFileSync(path.join(dr,'ic_large_coach.xml'),big('#FF90CAF9','#FF002F55',BULB));

// Water reminders are posted by WaterReminderPlugin: alarm, notification-button and restart receivers
m=fs.readFileSync(mf,'utf8');
if(!m.includes('WaterAlarmReceiver')){
  m=m.replace('</application>',`        <service android:name=".WalkService" android:exported="false" android:foregroundServiceType="location" />
        <receiver android:name=".WaterAlarmReceiver" android:exported="false" />
        <receiver android:name=".WaterActionReceiver" android:exported="false" />
        <receiver android:name=".WaterBootReceiver" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
    </application>`);
  fs.writeFileSync(mf,m);
}
// Move reminders: told when a bus/car ride starts and ends (no reminder while travelling)
m=fs.readFileSync(mf,'utf8');
if(!m.includes('MoveVehicleReceiver')){
  m=m.replace('</application>',`        <receiver android:name=".MoveVehicleReceiver" android:exported="false" />
    </application>`);
  fs.writeFileSync(mf,m);
}
// Live widgets: the always-there steps notification's service (health type: it reads steps), and restarting it after a reboot
m=fs.readFileSync(mf,'utf8');
if(!m.includes('LiveService')){
  m=m.replace('</application>',`        <service android:name=".LiveService" android:exported="false" android:foregroundServiceType="health" />
        <receiver android:name=".LiveBootReceiver" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
    </application>`);
  fs.writeFileSync(mf,m);
}
// Logging reminders (sleep, meals): alarm, "Later" button and restart receivers
m=fs.readFileSync(mf,'utf8');
if(!m.includes('LogAlarmReceiver')){
  m=m.replace('</application>',`        <receiver android:name=".LogAlarmReceiver" android:exported="false" />
        <receiver android:name=".LogActionReceiver" android:exported="false" />
        <receiver android:name=".LogBootReceiver" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
    </application>`);
  fs.writeFileSync(mf,m);
}
// The "is available" notification: its Update (an activity that's never seen) and Not now
m=fs.readFileSync(mf,'utf8');
if(!m.includes('UpdateGoActivity')){
  m=m.replace('</application>',`        <activity android:name=".UpdateGoActivity" android:exported="false" android:theme="@android:style/Theme.NoDisplay" android:taskAffinity="" android:noHistory="true" android:excludeFromRecents="true" />
        <receiver android:name=".UpdateLaterReceiver" android:exported="false" />
    </application>`);
  fs.writeFileSync(mf,m);
}
// Home-screen widgets (native/WidgetPlugin.kt): one picture per widget, drawn at its size, so the layout is one ImageView.
// Each kind: [class, name in the widget list, default cells w×h, smallest it can be resized to (dp), preview]
const WIDGETS=[['StepsWidget','Steps',2,2,40,40,'steps'],['BurnWidget','Calories burned',2,2,40,40,'burn'],
  ['FoodWidget','Calories eaten',2,2,40,40,'food'],['InOutWidget','In & out',4,2,110,110,'io'],
  ['InTodayWidget','In & out today',2,2,40,40,'today'],['EatWidget','What to eat',4,2,40,40,'eat'],
  ['TummyWidget','Tummy',2,2,40,40,'tummy'],['DashWidget','Dashboard',4,2,110,110,'dash']];
{const res=path.join(app,'src/main/res');
  for(const d of ['layout','layout-night','xml','drawable-nodpi'])fs.mkdirSync(path.join(res,d),{recursive:true});
  // two pictures, dark (lm_img) and light (lm_img_l): the phone's dark/light mode picks the layout, so widgets switch by themselves
  const wl=night=>`<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android" android:id="@+id/lm_root"
    android:layout_width="match_parent" android:layout_height="match_parent">
    <ImageView android:id="@+id/lm_img" android:layout_width="match_parent" android:layout_height="match_parent"
        android:scaleType="fitCenter" android:importantForAccessibility="yes" android:visibility="${night?'visible':'gone'}" />
    <ImageView android:id="@+id/lm_img_l" android:layout_width="match_parent" android:layout_height="match_parent"
        android:scaleType="fitCenter" android:importantForAccessibility="yes" android:visibility="${night?'gone':'visible'}" />
    <FrameLayout android:id="@+id/lm_anim" android:layout_width="match_parent" android:layout_height="match_parent"
        android:importantForAccessibility="noHideDescendants" android:visibility="${night?'visible':'gone'}" />
    <FrameLayout android:id="@+id/lm_anim_l" android:layout_width="match_parent" android:layout_height="match_parent"
        android:importantForAccessibility="noHideDescendants" android:visibility="${night?'gone':'visible'}" />
    <FrameLayout android:id="@+id/lm_taps" android:layout_width="match_parent" android:layout_height="match_parent" />
</FrameLayout>
`;
  fs.writeFileSync(path.join(res,'layout','lm_widget.xml'),wl(false));
  // a see-through button over one part of the Dashboard: the padding puts it in place
  fs.writeFileSync(path.join(res,'layout','lm_tap.xml'),`<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android" android:id="@+id/lm_tap_pad"
    android:layout_width="match_parent" android:layout_height="match_parent">
    <FrameLayout android:id="@+id/lm_tap" android:layout_width="match_parent" android:layout_height="match_parent" />
</FrameLayout>
`);
  fs.writeFileSync(path.join(res,'layout-night','lm_widget.xml'),wl(true));
  // Animated widgets (native/WidgetMotion.kt)
  {fs.mkdirSync(path.join(res,'anim'),{recursive:true});
    const X='<?xml version="1.0" encoding="utf-8"?>\n',NS='xmlns:android="http://schemas.android.com/apk/res/android"',FILL='android:layout_width="match_parent" android:layout_height="match_parent"';
    const L=(n,s)=>fs.writeFileSync(path.join(res,'layout',n+'.xml'),X+s+'\n'),A=(n,s)=>fs.writeFileSync(path.join(res,'anim',n+'.xml'),X+s+'\n');
    // exactly over the widget's picture, wherever that lies: a launcher can give a widget a little more or less room than it says
    L('lm_stage',`<RelativeLayout ${NS} ${FILL}>
    <ImageView android:id="@+id/lm_sizer" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_centerInParent="true"
        android:adjustViewBounds="true" android:scaleType="fitCenter" android:visibility="invisible" />
    <FrameLayout android:id="@+id/lm_stage_in" ${FILL} android:layout_alignLeft="@id/lm_sizer" android:layout_alignTop="@id/lm_sizer"
        android:layout_alignRight="@id/lm_sizer" android:layout_alignBottom="@id/lm_sizer" />
</RelativeLayout>`);
    // the finished picture (only after a change of numbers) with the moving parts on top
    L('lm_live',`<FrameLayout ${NS} ${FILL}>
    <ImageView android:id="@+id/lm_live_img" ${FILL} android:scaleType="fitXY" />
    <FrameLayout android:id="@+id/lm_live_parts" ${FILL} />
</FrameLayout>`);
    // a box somewhere in the picture, as a share of it: each step's weightSum (Motion.place) says how much of it the next one takes,
    // first from the right edge, then from the left, the bottom and the top
    const W0='android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1"',H0='android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="1"';
    const box=x=>`<LinearLayout ${NS} android:id="@+id/lm_box1" ${FILL} android:orientation="horizontal" android:gravity="right" android:baselineAligned="false">
    <LinearLayout android:id="@+id/lm_box2" ${W0} android:orientation="horizontal" android:gravity="left" android:baselineAligned="false">
        <LinearLayout android:id="@+id/lm_box3" ${W0} android:orientation="vertical" android:gravity="bottom">
            <LinearLayout android:id="@+id/lm_box4" ${H0} android:orientation="vertical" android:gravity="top">
                ${x}
            </LinearLayout>
        </LinearLayout>
    </LinearLayout>
</LinearLayout>`;
    // one moving part: a picture every 80 ms, or 160 for the slow ones
    for(const [n,ms] of [['lm_flip',80],['lm_flip_slow',160]])
      L(n,box(`<ViewFlipper android:id="@+id/lm_flip" ${H0} android:autoStart="true" android:flipInterval="${ms}" android:measureAllChildren="false" />`));
    L('lm_frame',`<ImageView ${NS} android:id="@+id/lm_frame" ${FILL} android:scaleType="fitXY" />`);
    L('lm_crop',box(`<ImageView android:id="@+id/lm_crop" ${H0} android:scaleType="fitXY" />`));
    // a change of numbers: the old picture, then each one appears over the one before it, once
    for(const [n,ms] of [['lm_once',50],['lm_once_slow',90]]){
      L(n,`<FrameLayout ${NS} ${FILL}>
    <FrameLayout android:id="@+id/lm_from" ${FILL} />
    <FrameLayout android:id="@+id/lm_run" ${FILL} android:layoutAnimation="@anim/${n}" />
</FrameLayout>`);
      A(n,`<layoutAnimation ${NS} android:delay="100%" android:animationOrder="normal" android:animation="@anim/${n}_in" />`);
      A(n+'_in',`<alpha ${NS} android:fromAlpha="0" android:toAlpha="1" android:duration="${ms}" android:interpolator="@android:anim/linear_interpolator" />`);}}
  for(const [cls,label,cw,ch,rw,rh,key] of WIDGETS){
    const pv=path.join(__dirname,'..','native','widgets',key+'.png'),has=fs.existsSync(pv);
    if(has)fs.copyFileSync(pv,path.join(res,'drawable-nodpi','lm_preview_'+key+'.png'));
    fs.writeFileSync(path.join(res,'xml','lm_widget_'+key+'.xml'),`<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:minWidth="${cw*70-30}dp" android:minHeight="${ch*70-30}dp"
    android:minResizeWidth="${rw}dp" android:minResizeHeight="${rh}dp"
    android:targetCellWidth="${cw}" android:targetCellHeight="${ch}"
    android:resizeMode="horizontal|vertical" android:widgetCategory="home_screen"
    android:updatePeriodMillis="0" android:initialLayout="@layout/lm_widget"${has?`
    android:previewImage="@drawable/lm_preview_${key}"`:''} />
`);}
  m=fs.readFileSync(mf,'utf8');
  {const missing=WIDGETS.filter(([cls])=>!m.includes('.'+cls+'"'));if(missing.length){
    m=m.replace('</application>',missing.map(([cls,label,,,,,key])=>`        <receiver android:name=".${cls}" android:exported="false" android:label="${label.replace('&','&amp;')}">
            <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE" /></intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/lm_widget_${key}" />
        </receiver>
`).join('')+'    </application>');
    fs.writeFileSync(mf,m);}}
}
// App shortcuts: long-press the app icon for Start walk, Log meal (speak it) and Log water; each can be dragged onto
// the home screen. They open the app with lm_log_kind, like a reminder does (LogReminderPlugin → logOpen in app.html).
// The launcher entries are the icon-colour aliases (app-icons.cjs), so each alias carries the list.
{const res=path.join(app,'src/main/res'),pkg='com.yashgumaste.fitnesstracker';
  const SC=[['walk','walk','Start walk','Start recording a walk','ic_large_walk'],
    ['meal','food-voice','Log meal','Say what you ate','ic_large_meal'],
    ['water','water','Log water','Add water you drank','ic_large_water']];
  fs.writeFileSync(path.join(res,'values','lm_shortcuts.xml'),`<?xml version="1.0" encoding="utf-8"?>
<resources>
${SC.map(([id,,short,long])=>`    <string name="lm_sc_${id}">${short}</string>\n    <string name="lm_sc_${id}_long">${long}</string>`).join('\n')}
</resources>
`);
  // ...and Google's voice commands (App Actions, English): "Hey Google, start a walk on Yash Fit" and "log that I had
  // poha for breakfast on Yash Fit". Google reads this list from the Google Play build. Each comes as its own action,
  // with what was said as extras (LogReminderPlugin.check)
  const target=`android:targetPackage="${pkg}" android:targetClass="${pkg}.MainActivity"`;
  fs.writeFileSync(path.join(res,'xml','shortcuts.xml'),`<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
    <capability android:name="actions.intent.START_EXERCISE">
        <intent android:action="${pkg}.VOICE_START_EXERCISE" ${target}>
            <parameter android:name="exercise.name" android:key="lm_exercise" />
        </intent>
    </capability>
    <capability android:name="actions.intent.RECORD_FOOD_OBSERVATION">
        <intent android:action="${pkg}.VOICE_LOG_FOOD" ${target}>
            <parameter android:name="foodObservation.aboutFood.name" android:key="lm_food" />
            <parameter android:name="foodObservation.forMeal" android:key="lm_meal" />
        </intent>
    </capability>
${SC.map(([id,kind,,,icon])=>`    <shortcut android:shortcutId="${id}" android:enabled="true" android:icon="@drawable/${icon}"
        android:shortcutShortLabel="@string/lm_sc_${id}" android:shortcutLongLabel="@string/lm_sc_${id}_long">
        <intent android:action="android.intent.action.VIEW" ${target}>
            <extra android:name="lm_log_kind" android:value="${kind}" />
        </intent>
    </shortcut>`).join('\n')}
</shortcuts>
`);
  m=fs.readFileSync(mf,'utf8');
  if(!m.includes('android.app.shortcuts')){
    m=m.replace(/(<activity-alias\b[^>]*android:name="[^"]*\.Icon_[^"]*"[\s\S]*?)(\s*<\/activity-alias>)/g,
      (all,body,end)=>body+'\n            <meta-data android:name="android.app.shortcuts" android:resource="@xml/shortcuts" />'+end);
    if(!m.includes('android.app.shortcuts'))throw new Error('Could not add the app shortcuts to the launcher icons');
    fs.writeFileSync(mf,m);}
}
console.log('android patched · versionCode',run,PLAY?'· Google Play build':'· GitHub build');
