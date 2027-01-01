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
- Yash's choice, 25 Dec: keep as it is. "Chest pain" and the like in "How do you feel?" ask about sharing health data
  with the AI before the "This can be an emergency" card, the first time. Don't raise it again.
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

## 2027-01-01 (2dc35a3 to 304186a, v1.151 to 1.163)

**Fixed**
- Medium (security, AI server): while Google Play can't confirm purchases (today: it answers 401, issue #43), any made-up
  purchase counted as Pro with an allowance of its own and outside the ceiling for everyone. With a token from a genuine
  install, the code TEST-PAYS and a new made-up purchase for each request, that was AI use without an end. A purchase Google
  hasn't confirmed once now still has Pro, but counts per phone and under `globalPerDay`. Server test added.
- Low (security): a link with the code TEST-PAYS (`yashfit://pro/TEST-PAYS`, or the invite page) took free Pro away for two
  hours from whoever tapped it. That code now works only typed in.
- Changing a meal to other food while the AI can't be reached kept the old food's calories ("2 boiled eggs" → "1 plate
  chicken biryani": still 140 kcal) and said "Updated ✓". Now it has no calories and says why; a tap works it out. An answer
  for the old words that comes after the edit is dropped, and a meal found to be "skipped" no longer stays marked as
  calculating. Smoke test and Friday part added.
- Body fat, lean weight, the target weight and the coach's weekly review used a waist (94 cm) and neck (35.6 cm) from the
  app's example numbers, because setup never asks for them: every man saw a made-up body fat %. Now they show only after
  neck and waist are measured. Yash's own numbers stay (`tapeOf` in `src/app.html`). Smoke test and Friday part added.
- Pro: if the internet dropped right after paying, the app said the payment had failed. It now takes the payment as done and
  asks the server again. Smoke test extended.
- Layout, with Yash's go-ahead the same evening: Settings → Walk training had no side margins; on a 320 px phone the "Heart
  condition / abnormal stress test (TMT)" chip ran off the card; the title "Body measurements" broke inside the word (now
  "Your body"). The Friday check now looks for all three kinds on every screen.
- The smoke test waited 30 s at each optional button that wasn't there (43 of them); now 3 s.

**Left open**
- App report #43: Google Play answers 401 when the server checks purchases; waits for the Play Console permission. Don't set
  the paid date before it's gone.
- Low: last reviews' App Check token reuse stays open until `config/ai` has `oneUseTokens: true` (can't be seen from here).
- Low: `npm audit` lists 11 advisories under `@capacitor/assets` 3 (1 critical, 5 high, 5 moderate). It only makes the app's
  icons during the build, from our own pictures, and isn't in the app.
- App report #1: nothing new.

**Checked, nothing found**: `npm audit` for what ships in the app and for the server (0 each), Firestore rules (all closed),
no keys in the week's commits, workflows (no untrusted input in `run:`), the free Pro list (owner's code only, ten wrong tries a
day), the invite page (codes checked before they're shown), the consent gate, the new plugins (billing, theme, moving widgets,
speech), the voice fix's answers (shown as plain text).

**User check**: 158 of 158 parts worked with the fixes in (156 of 156 on main before them; 2 parts are new), and 15 of 15 on
the Play version. Smoke test: all 102 steps on both versions. Server tests: 21 of 21. By hand: floors (fast taps, edit, back
halfway), the voice fix and its Undo, the Pro page and wrong, long and offline codes, light, dark and System theme, About.

**Speed** (this week's and last week's build in turns, 3 runs each): cold load 987 vs 967 ms (+2%; 1046 in last week's log), no
tab 15% slower, no long tasks while scrolling Home. Bundle 1148 → 1189 KB (+3%), `native.js` 54.7 → 61.7 KB (+13%: buying
Pro, the allowance, themes).
