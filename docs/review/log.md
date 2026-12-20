# Weekly review log

Security, bugs and speed, every Friday before the nightly build. Speed numbers are in [perf.json](perf.json)
(measured with `tests/perf.cjs`).

## 2026-12-20 (first review: main from 13 Dec to 381faf1, v1.139)

**Fixed**
- Medium (security, health data): the ↻ on Rest of today (Food, In & out) asked the coach without the health-data
  say-so (`aiOK`), so conditions, the doctor's food advice, the fluid limit and today's symptoms went to the AI with
  "Not allowed" set. The automatic refresh already checked it. Now ↻ asks first and `fetchRod` refuses without it;
  smoke test added.
- Low (security): the race look-up kept the AI's `url` as it came (from pages the web search read), so a
  `javascript:` or `intent:` link could sit behind "Race website". Now only http(s) links are kept or opened.
- Speed: `fmtN` (every number on screen) made a new Intl formatter on each call, and tomorrow's wake-up plan (run on
  every render) made one for the weekday's name. Now one formatter, made once; about 9 ms less script per tab
  switch with the CPU slowed 4×. Same text on screen.

**Left open**
- Medium (AI server): App Check tokens can be reused for about an hour and the install id is the app's own, so
  someone who takes a token from a genuine Play install can send requests with a new install id each time and use
  the whole day's ceiling for everyone (800 a day), or file many app-report issues. Fix: limited-use App Check
  tokens (`getLimitedUseAppCheckToken` in `AiServerPlugin.kt`, `verifyToken(t, {consume: true})` in the server);
  needs a phone to test and an AI server deploy.
- App report #1 ("No internet connection" in meal reading, v1.123, one phone, three times in a minute): the app's
  own internet check failed then, so most likely a real drop; no cause in the code.

**Checked, nothing found**: npm audit (app and server/functions: 0), Firestore rules (all closed), server input
limits and allowance, GitHub workflows (no untrusted input in `run:`, no `pull_request_target`), no keys in the
repo, native intents (voice commands and shortcuts only fill in Log food or start a walk), the doctor report's HTML
(everything escaped), AI replies and backups (React text only, no raw HTML).

**Speed** (vs main on 13 Dec, same machine): cold load 906 → 989 ms (+9%), bundle 930 → 1056 KB (+14%,
284 → 324 KB gzipped: the week's features). Tab switches swing ±40% between runs here, and no tab was slower in
repeated runs. Home scroll: no long tasks, Carousel Home on or off.

**Note for running it**: locally the smoke test needs `GEMINI_FREE_KEY` set to anything and `APP_VERSION` to a
number when building `www/` (CI sets both), or the AI and update-check steps fail.
