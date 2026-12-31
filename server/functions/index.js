// The app's AI: one Cloud Function (Firebase, Mumbai) that passes the Google Play app's AI requests to Claude.
// - Only the genuine app from Google Play gets through: every request carries an App Check token (Play Integrity),
//   checked here.
// - The Claude key lives in Secret Manager (CLAUDE_KEY); it never reaches the app, GitHub or anyone's phone.
// - Each phone has a daily allowance, all phones together have a daily ceiling, and the Claude workspace has its own
//   spend limit. Nothing the person sends to the AI is stored here: only counts, and the problem reports from the
//   app's Report button (no food, health data or keys).
// - Pro: free for everyone until the day in config/ai paidFrom. After it, for people who pay (checked with Google Play)
//   and people Yash gave it to; everyone else gets a few meals a day.
// See server/README.md.
const {onRequest}=require('firebase-functions/https');
const {setGlobalOptions}=require('firebase-functions');
const {defineSecret}=require('firebase-functions/params');
const {initializeApp}=require('firebase-admin/app');
const {getAppCheck}=require('firebase-admin/app-check');
const {makeHandler,firestoreStore}=require('./handler');

initializeApp();
setGlobalOptions({region:'asia-south1',maxInstances:3});
const CLAUDE_KEY=defineSecret('CLAUDE_KEY');

const callClaude=req=>fetch('https://api.anthropic.com/v1/messages',{method:'POST',
  headers:{'content-type':'application/json','x-api-key':CLAUDE_KEY.value().trim(),'anthropic-version':'2023-06-01'},
  body:JSON.stringify(req),signal:AbortSignal.timeout(280e3)});

let handler=null;
exports.ai=onRequest({secrets:[CLAUDE_KEY],timeoutSeconds:300,memory:'256MiB',concurrency:40,invoker:'public'},
  (req,res)=>{handler=handler||makeHandler({verify:(t,o)=>getAppCheck().verifyToken(t,o&&o.consume?{consume:true}:undefined),store:firestoreStore(),callClaude});return handler(req,res);});

