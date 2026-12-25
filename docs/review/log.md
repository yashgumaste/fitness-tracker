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

## 2026-12-25 (381faf1 to 2dc35a3, v1.151)

**Fixed**
- Coach's suggestions: `coachClean` (new this week) took "— no", "... no" and "– wait" for a change of mind, so
  "1 cup black coffee — no sugar" showed as "sugar" and "grilled fish – no salt" as "salt". After a dash or dots, a plain
  "no" now needs a new amount after it ("... no, 1 cup low-fat curd").
- Times in the words (`timeFromWords`): "about 2 and a half chapati" was 2 o'clock and saved as "and a half chapati";
  "a banana 5 minutes before gym" was 5 minutes ago. "before" now counts only at the end of the phrase.
- Caffeine (`cafFind`, `cafRead`): "no sugar tea" and "bina cheeni ki chai" counted as no tea; "tea spoon" as a cup of
  tea; "500 ml coke" as 12 drinks (420 mg); "bina cheeni chai" and "sugar free chai" added sugar.
- Smoke test checks added for all three.

**Left open**
- Needs Yash's go-ahead (changes what's on screen): "chest pain" and the like in "How do you feel?" ask about sharing
  health data with the AI before the "This can be an emergency" card, the first time. The card should come first
  (thoughts of self-harm already skip the question).
- Low: last week's App Check token reuse stays open until `config/ai` has `oneUseTokens: true` (the code shipped in
  PR 9; the switch is in the Firebase console, so whether it's on can't be seen from here).
- Low: `npm audit` lists high and moderate advisories under `@capacitor/assets` 3 (sharp, domutils, css-what, glob).
  It only makes the app's icons during the build, from our own pictures, and isn't in the app. 4.0.0 is out: try it on
  its own, comparing the icons.
- App report #1: nothing new since last week.

**Checked, nothing found**: `npm audit` for what ships in the app and for the server (0 each), the server's tests,
Firestore rules, server limits, workflows (unchanged), no keys in the repo, the walk notification's buttons and the
widgets (not open to other apps), the feelings and coffee prompts (feelings go only with the say-so; coffee sends only
the words typed), AI answers for both (checked against fixed lists and sizes, shown as plain text), the doctor's report.

**Speed** (vs last week's numbers): cold load 989 → 1046 ms (+6%), bundle 1056 → 1148 KB (+9%, 324 → 355 KB gzipped:
caffeine, feelings, times in the words). An earlier run gave 1259 ms, so last week's build was timed again today, taking
turns with this one: 1123 vs 1106 ms over 9 loads each, 916 vs 996 over 20, 963 vs 908 over 5. No real slowdown. No tab
was 15% slower in repeated runs; no long tasks while scrolling Home, Carousel Home on or off.
