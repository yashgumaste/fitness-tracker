# Google Play launch guide

Everything needed to put Yash Fit on Google Play, checked against Google's current rules (December 2026).
The app side is done; what's left is in Play Console. Answers to paste are below.

## Already done in the app
- **Target Android 16 (API 36)**, as Play requires for new apps since 31 Aug 2026 (Capacitor 8's default).
- **A Play version of the build**: Actions → *Build for Google Play* → Run workflow. It makes a signed App Bundle
  (`play-bundle` artifact, `.aab`) that:
  - has no updater at all: no update check, no download-and-install code and no permission to install apps (Play
    forbids apps updating themselves from elsewhere, and scans bundles for it);
  - has no `USE_EXACT_ALARM` (Play allows it only for alarm-clock and calendar apps); reminders use
    `SCHEDULE_EXACT_ALARM` when allowed, and otherwise come within a few minutes;
  - has **no built-in AI key** and no Gemini: the AI comes from **the app's own AI server** (`server/`, Claude, see
    below), or from the person's own Claude key if they choose it in Settings → AI.
  - says "Updates come from Google Play" in About; Share the app links to the Play listing.
- **The app's own AI** (Play build only): a Cloud Function on Firebase (Mumbai) passes the app's AI requests to Claude.
  Only the genuine app from Play gets through (App Check with Play Integrity, `native/AiServerPlugin.kt`; a new
  one-time token for each request, which the server marks used once `oneUseTokens` is on; each is a Play Integrity
  call, 10,000 a day free, far above the AI's daily ceiling); each phone
  has a daily allowance (40), there's a ceiling for everyone, and the Claude key sits in Secret Manager in a Claude
  workspace with its own spend limit. Nothing the person sends is stored, only counts (deleted after 30 days).
  See `server/README.md`.
- **Pro** (Play build only): the AI features. Built, and **switched off**: until a date is set it's free for everyone
  (early access). Yash's decisions, 31 Dec 2026:
  - One **monthly** plan, ₹99 for now (the final amount comes later), with 7 days free. The app shows whatever price and
    trial Play Console has.
  - **Without Pro**: the AI reads 3 meals a day. The coach, the weekly review and what to eat next are in Pro (40
    requests a day, up to 3 of them day reviews). Everything that isn't AI stays free.
  - **Free for good: only the Google Group's testers** who helped before the public launch (this replaces 13 Dec's
    "everyone who joined before"). They're found by themselves: phones that used the Play version's AI before 30 Dec 2026,
    when only the group could install it. A tester who has changed phones, or never used the AI then, needs a link.
  - **Yash can give anyone Pro free, and take it back**: Settings → Pro → *I have a code* (the last thing on the page, never advertised), Yash's own code, opens *Free Pro*
    on that phone. (An app can't look into an ordinary Google Group, so the group itself isn't the list.)
  - **The GitHub version loses its free Gemini key the day Pro becomes paid**, not before. It does that by itself: both
    versions get `paidFrom` from `server/functions/lib.js` when they're built (`PRO_FROM` in `src/native.js`).
  - How to switch it on: *Pro: paid*, below. How it works: `server/README.md`, *Pro*.
- **Health data and the AI: asks first.** The coach, meal suggestions and prescription reading send health data
  (including steps from Health Connect) to the AI only after the person taps *Allow* (setup, or the first time).
  Switch in Settings → AI. Meal reading (just the typed text) works either way. Health Connect's policy forbids
  sharing its data without explicit, informed consent.
- **Medical note** ("isn't a medical device… ask your doctor") in Health & doctor, the BP and sugar screens, About,
  and under every coach review, with a *Report it* link for wrong or unsafe AI advice.
- **Privacy policy** rewritten for everything the app does (PRIVACY.md), linked in About, Settings → AI and the
  consent screen.
- **Delete all my data** in Settings → Data & backup.
- **Live step count** is chosen in the setup (on unless turned off), so the step-count service is the person's choice.
- Permissions are asked with an in-app reason first (the app already did this).

## Timeline (starting Sunday late morning)
| When | What | Time |
|---|---|---|
| Sun 11:00 | Create the developer account ($25), verify phone and email, start ID verification | 30 min |
| | **ID verification** (Google checks your ID). Often hours, sometimes a few days: nothing can be published until it's done | wait |
| Sun ~11:30 | Create the app, store listing, App content forms (answers below) | 2 to 3 h |
| Sun ~14:30 | **App signing: use our own key** (below), run *Build for Google Play*, upload the `.aab` to **Closed testing**, add testers | 45 min |
| Sun–Mon | Google reviews the closed test (often a day or two) | wait |
| +14 days | **At least 12 testers opted in for 14 days in a row** (rule for new personal accounts; the 14 days only count while 12 or more are opted in) | 14 days |
| ~20 Dec | Apply for production (questions below) | 20 min |
| ~20–27 Dec | Google's review ("usually 7 days or less") | wait |
| **~late Dec** | **Live on Play** | |

The long poles are ID verification and the 14-day test. Starting the account earlier (even Saturday) only helps.

## Have ready before Sunday
- [ ] 12 or more testers' **Gmail addresses** (the Google accounts they use on Play), not counting you. More than 12 is
      safer: the count must stay at 12+ for the whole 14 days. Closed testing works with fewer (you and 3 can use it
      from day one), but production can't be applied for until 12 have been in for 14 days. Where to find them:
      family, friends, colleagues; tester-swap groups (Reddit r/AndroidClosedTesting, r/TestersCommunity). Avoid paid
      tester services: Google asks how testers used the app, and inactive testers can get the application turned down.
      An organization account has no tester rule, but needs a registered business and a D-U-N-S number.
- [ ] A **support email** for the listing (it's shown publicly).
- [ ] Government ID for verification; a card for the $25.
- [x] Phone screenshots and the feature graphic: `docs/play/` (8 screenshots, 1080×1920, from the Play build with
      sample data: Today, Tummy, Tummy's day picture, saying a meal, caffeine, the coach, Steps, Pro; and `feature-graphic.png`, 1024×500).
- [ ] Testers who use the GitHub version now: when Play is ready they install from Play over it (same key, data kept).
- [x] Decided: **all AI features in the Play version**, from the app's own AI server; Pro free until 8 January 2027.

## App signing: use our own key (decide before the first upload; it can't be undone)
Play re-signs every app. By default it makes a new key, and then the Play app and the GitHub app are **different apps
to Android**: someone with the GitHub version must uninstall it (losing their data, unless they back up first) to
install from Play, and the other way round. Instead, give Play **our existing release key** (the one in the repository
secrets), so both are the same app and testers can move from GitHub to Play keeping their data:
- When creating the first release: *App integrity → App signing → Choose signing key → Use a different key →
  Export and upload a key from Java keystore*. Play shows an encryption key and the PEPK tool.
- The keystore is only in the repository secrets: Actions → **Play signing key** → Run workflow → paste the `.pem`
  file's text. Download the `play-signing-key` artifact, unzip it once, and upload the `encrypted-key.zip` inside.
  The run page also lists the key's SHA-1 and SHA-256 (for Firebase). Then upload the `.aab` as usual.
- Same key also helps with Android's developer verification (sideloaded apps must come from verified developers:
  Indonesia, Singapore, Thailand from Sept 2026, everywhere in 2027): the GitHub build is then plainly the same
  registered app.

## Setup, step by step (Play, Claude, Firebase, GitHub)
**1. Play Console** (start first: ID verification takes time)
1. play.google.com/console → sign up as **Yourself** (personal), pay $25, verify phone and email, upload ID.
2. **Create app**: Yash Fit - AI Fitness Tracker (created as "Fitness Tracker", renamed), App, Free, tick the declarations.
3. **Store listing** and **App content**: the answers are below.
4. **App signing** on the first release: *Use a different key → Export and upload a key from Java keystore*, then the
   **Play signing key** workflow (above).
5. Release: run **Build for Google Play** (after the Firebase steps, so the AI works), upload the `.aab` to
   **Closed testing**, add testers in Closed testing → Testers **and** Settings → License testing.
6. Test and release → App integrity → **Play Integrity API** → **Link Cloud project** → the Firebase project.

**2. Claude** (platform.claude.com)
1. Settings → Workspaces → **Create workspace** "Fitness Tracker app"; set its **monthly spend limit** ($20 to start).
2. API keys → **Create key** in that workspace. It goes only into Secret Manager (below): never in the app, GitHub or chat.

**3. Firebase** (console.firebase.google.com)
1. **Create a project** (Analytics off).
2. **Upgrade to Blaze** (pay as you go); Google Cloud → Billing → **Budgets & alerts**: ₹500/month with email alerts.
   Expected Google cost: about ₹0 (free tier); the AI cost is on Claude.
3. Project settings → **Add app → Android**: `com.yashgumaste.fitnesstracker` → download **google-services.json**.
4. **Firestore Database** → Create → Standard edition → **asia-south1 (Mumbai)** → Production mode.
5. console.cloud.google.com, same project:
   - **Secret Manager** → Enable → Create secret `CLAUDE_KEY` = the Claude key.
   - APIs & Services → Library → **Google Play Integrity API** → Enable.
   - IAM & Admin → **Service accounts** → Create `github-deploy` with **Editor, Cloud Functions Admin, Cloud Run Admin,
     Secret Manager Admin, Service Account User** → Keys → Add key → JSON.
6. After app signing: Play Console → App integrity → App signing → copy the app signing key's **SHA-256** →
   Firebase → Project settings → the Android app → **Add fingerprint**; Firebase → **App Check** → the Android app →
   **Play Integrity** → paste the SHA-256 → Save. (Don't press Enforce: the server checks App Check itself.)

**4. GitHub** → Settings → Secrets and variables → Actions:
- `FIREBASE_ANDROID_CONFIG`: the whole google-services.json (the Play build reads Firebase's settings from it).
- `FIREBASE_DEPLOY_KEY`: the whole service-account JSON. The **AI server** workflow then deploys `server/` by itself
  and checks it's live. Delete both downloaded files afterwards.

**Done (6 Dec 2026):**
- Play Console: personal account created; identity documents in review; non-trader declared; device verified.
  Phone verification opens after the identity is approved. The public developer email is the Gmail (change it in
  Account details if wanted).
- Claude: workspace *Fitness Tracker app*, $20/month limit (email at $15); key `play-server` (never expires, linked to
  Yash) stored only in Secret Manager as `CLAUDE_KEY`.
- Firebase project `fitness-tracker-b0fb5` (number 1031790809531), Blaze, billing account *Firebase Payment* (paid, not
  the trial), budget ₹500. Android app with SHA-1 and SHA-256; App Check: Play Integrity registered (not enforced);
  Firestore `(default)` in asia-south1; Play Integrity API enabled; service account `github-deploy`.
- GitHub secrets `FIREBASE_ANDROID_CONFIG` and `FIREBASE_DEPLOY_KEY`. The server is live at
  `https://asia-south1-fitness-tracker-b0fb5.cloudfunctions.net/ai` (refuses anything without App Check); old server
  images are deleted after 7 days.
- Card lesson: an Indian card already used in USD on Google (the $25 Play fee) can't pay an INR billing account (RBI
  rules); use another card.

**Settings that need no redeploy** (Firestore → `config/ai`): daily allowance, the ceiling for everyone, pausing the
AI, and later Pro. See `server/README.md`.

## Version numbers

`<big>.<small>`, such as 2.3 (Yash, 29 Dec 2026). A whole number (2.0, 3.0) is for a big change, and only Yash decides
when. The small number counts up by itself with every build, from 0, over the GitHub and Play versions together.
Android's hidden build number (versionCode) only goes up: in 1.x it's the small number, and a new whole number carries
on from the last build before it, betas included (2.0-beta.2 is 2002, so 2.0 after it is 2003). `scripts/version.cjs` works both out from the release tags (`v…`, `play-v…`); `tests/version.cjs` checks it.

**Betas of a big version** (Yash asked for the first on 30 Dec 2026) come from its branch, where `package.json` already
says `2.0.0`: run *Build Android app*, then *Build for Google Play*, on that branch with **beta** ticked
(`gh api -X POST repos/yashgumaste/fitness-tracker/actions/workflows/android.yml/dispatches -f ref=<branch> -f 'inputs[publish]=true' -f 'inputs[beta]=true'`;
the same with `play.yml` and `inputs[upload]`). GitHub gets a *pre-release* (`2.0-beta.1`), which the app doesn't offer to
anyone by itself; Play's testers get the next number. The tags (`2.0-beta.1`, `play-2.0-beta.2`), the public listing and
`main` don't get in the way of 1.x's nights. A 1.x Play build has a lower build number than a beta, so
`play-upload.cjs` leaves the beta on the testing tracks and doesn't send the 1.x one.
Its What's new also lists the 1.x changes the branch took in since the last beta, so merge `main` into it first.
A Play beta can't read label photos until **Photos** is in the Data safety form (`labelPhotos` in `src/app.html`).

**To start a new big version, only when Yash says so:** change `"version"` in `package.json` (`2.0.0`) on `main`. The
first build after that is 2.0. The nightly builds GitHub first, so for 2.0 to be the *Play* version, start *Build for
Google Play* alone before the next nightly. That build is sent (and tagged `play-v2.0`) only if Google isn't
reviewing something already; if it's uploaded by hand instead, push the `play-v2.0` tag by hand too, or the name and
build number would be used again. Going to the public (production) is done in Play Console.

## Updates go to Play by themselves

After each nightly GitHub release, the nightly build starts *Build for Google Play* (`play.yml`), which tests and
builds the Play version (one above the latest GitHub release, or the last Play version if that's higher) and sends it
to **internal testing** with the Play Developer API (`scripts/play-upload.cjs`). Internal testing needs no review:
testers see the update in Play within minutes. Its What's new (in the app and on Play) is everything since the last
Play version, and a `play-v…` tag records that version. Without a service account that may release the app, the
bundle is kept under the run's Artifacts to upload by hand.

One-time setup (the service account is `github-deploy`, whose key is already the `FIREBASE_DEPLOY_KEY` secret; a
separate key in a `PLAY_SERVICE_ACCOUNT` secret is used instead if it exists):
1. Turn on the **Google Play Android Developer API** in the Cloud project `fitness-tracker-b0fb5`.
2. Play Console → **Users and permissions** → **Invite new users** → the service account's email
   (`github-deploy@fitness-tracker-b0fb5.iam.gserviceaccount.com`) → **App permissions** → Yash Fit - AI Fitness Tracker →
   **Release apps to testing tracks** (later, for production: **Release to production…**) → **Invite user**.

**To everyone (production), only when Yash asks:** run *Build for Google Play* on `main` with **public** ticked:
`gh api -X POST repos/yashgumaste/fitness-tracker/actions/workflows/play.yml/dispatches -f ref=main -f 'inputs[public]=true'`.
It tests and builds as always, then sends the version to production only. The testing tracks stay as they are, so 1.x can
go on for everyone while testers have a 2.0 beta (Play gives a tester the highest build among the tracks they're in).
Google reviews it, then it's public by itself (managed publishing is off). The run fails if it wasn't sent because
something is in review. `github-deploy` needs **Release to production, exclude devices, and use Play App Signing** in
Play Console → Users and permissions. Yash asked for this on 31 Dec 2026, so fixes don't wait for 2.0.

**Reviews are never interrupted once there's a production release.** Google's API, unless told otherwise, cancels a
review under way when something new is sent, and starts over with everything. From the first production release on,
`play-upload.cjs` asks it not to: if something is in review, that night's version isn't sent, and a later build brings
its changes.

**A beta of the next big version is never replaced by a night's 1.x.** If internal testing or the closed test already
has a later build (2.0-beta.2 is build 2002, a 1.x night about 162), `play-upload.cjs` leaves it there and doesn't send
the night's version; the store listing is still sent if it changed. GitHub's nightly releases go on as usual. 2.0 itself
has a higher build number than its betas, so it goes through.

### The listing updates by itself too

With each new version, `scripts/play-listing.cjs` compares the short and full description and the 8 screenshots in
`docs/play/` with what's on Play, and sends what differs to Google's review together
with the version (Yash chose fully automatic, 27 Dec 2026).
- It sends nothing until the app's public page on Play opens, so the first production review isn't disturbed. To send
  it earlier: Actions → *Build for Google Play* → tick **listing**.
- One-time setup: Play Console → **Users and permissions** → `github-deploy@…` → App permissions → **Manage store
  presence**. Without it the step fails with a note and the build carries on.
- It stops by itself if the text is too long, has no medical disclaimer, or names a medical feature.
- The app name, icon and feature graphic are still changed by hand.

### The closed test (sent for review 11 Dec 2026; rejected; sent again)
- **11 Dec, rejected** under *Play Console Requirements*: the Health apps declaration had condition tracking (BP and
  sugar), which counts as medical, and medical apps need an organization account. Fixed by taking the medical
  features out of the Play build (see the Health apps declaration above), unticking it, removing *Photos* and *Files
  and docs* from Data safety, and a new Play description; then sent again with the next Play build.
- **Track:** Closed testing – *Alpha*, India. **Testers:** the Google Group **Yash Fit Testers**
  (`yashfit-testers@googlegroups.com`, anyone can join, only owners see members and post). Feedback: Yash's email.
- **First release:** 1.115 (built before the rename, so it still says "Fitness Tracker" on the phone), sent for review
  with the store listing (*Yash Fit - AI Fitness Tracker*), content rating and all App content answers on 11 Dec.
- **How testers join:** join the group (groups.google.com/g/yashfit-testers), then open
  https://play.google.com/apps/testing/com.yashgumaste.fitnesstracker, tap *Become a tester* and install, with the
  same Google account. Someone already in **internal** testing must leave it first (a user in the internal test can't
  join a closed one).
- **The 14 days** start when the 12th tester has opted in; Dashboard → *Apply for production* unlocks after that.
- **Approved and published 11 Dec 2026, 12:46** (resubmitted at 12:37 with the declarations fixed, still on 1.115).
  From then on the nightly sends each Play version to internal testing **and** the closed track (`internal,alpha` in
  *Build for Google Play*); every closed release goes through Google's review first.
- Play warns that there's no deobfuscation file and no native debug symbols: warnings only, for readable crash
  reports; to add to *Build for Google Play* later.

## Play Console answers

### Store listing
- **App name:** Yash Fit - AI Fitness Tracker (29 of 30). On the phone (app drawer, Health Connect, notifications) the app is called **Yash Fit**.
- **Short description (80 max):** Food, steps, walks, sleep, and Tummy: when to eat next. AI coach. Made in India.
  (No BP: the Play version has no medical features.)
- **Short description** is also in `docs/play/short-description.txt`, which is what gets sent.
- **Full description:** `docs/play/full-description.txt` (paste as it is). It must include, word for word: *"Yash Fit is not a medical device and does not diagnose,
  treat, cure, or prevent any medical condition. Ask your doctor or another healthcare professional for medical
  advice."* Also say: step counts come from Health Connect; walk tracking needs GPS; the AI features (meal reading,
  the coach, prescription reading) use Claude by Anthropic, are part of Pro, a monthly plan with a daily
  allowance, and 3 meals a day are read without it; AI answers can be wrong.
- **Graphics:** `docs/play/screenshot-1.png` … `screenshot-8.png` (phone screenshots, 1080×1920, 9:16 as Play asks; one day
  from first light to night: calories, sleep, a walk, coffee, Tummy, saying a meal, the coach, widgets; made by
  `scripts/listing-shots.cjs` and `scripts/listing-art.cjs`), `docs/play/feature-graphic.png`
  (feature graphic), `docs/play/icon-512.png` (app icon, 512×512).
- **Category:** Health & Fitness. **Contact:** the support email. **Privacy policy URL:**
  https://github.com/yashgumaste/fitness-tracker/blob/main/PRIVACY.md

### Smaller code (R8), asked for from 15 February 2027
Play Console warned on 1 Jan 2027 that 1.164's "optimisation is below our threshold". Since then `scripts/patch-android.cjs`
turns on R8 in both builds: about 90% shrunk, optimized and renamed (Google asks for 25% each), and the app is half the size
(5 MB instead of 10). Both builds were compared on an emulator. A library that looks up its own classes by name needs its keep
rules in `proguard-rules.pro`; if something works in the web tests but not in a release build, look there first.

### App content
- **Privacy policy:** the URL above.
- **Ads:** No ads.
- **App access:** All features are available without special access: no account, no key, nothing to buy (the AI
  comes from the app's own server, free during early access).
- **Content rating:** fill the questionnaire honestly (digital purchases: Yes; online content: Yes, AI answers; no violence, no gambling, no user-to-user chat, no sharing
  location with others).
- **Target audience:** 18 and over.
- **News app:** No. **Government app:** No. **Financial features:** None.
- **Health apps declaration:** **Activity and fitness; Nutrition and weight management; Sleep management.** Nothing
  under *Medical*, and not *Diseases and conditions management*: medical apps need an organization account, and the
  first review (11 Dec 2026) was rejected under *Play Console Requirements* for ticking condition tracking. The Play
  build has no medical features since then (`medOK()` in `src/app.html`: no health conditions, BP and sugar,
  prescriptions or illness symptoms); the GitHub build keeps them. Not a medical device. The *report for your
  doctor* is back in the Play build (Settings → Data & backup, Dec 2026): a printable log of food, energy, activity,
  sleep and how you felt, with no conditions, readings or prescriptions, made and printed on the phone, nothing sent.
- **Health Connect data types** (one reason each; only these are requested):
  - Read steps: show today's and past steps, charts, goal celebrations and home-screen widgets.
  - Read floors climbed: show the floors a phone or watch counted, towards the daily floors goal and in calories burned.
  - Read health data in the background: keep the step count, widgets and the live step notification up to date
    while the app is closed.
  - Write nutrition: save the meals you log so other health apps see them.
  - Write hydration: save the water you log.
  - Write exercise and exercise route: save walks, hikes and runs you record, with their route.
  - Write steps and distance: save the steps the phone counts (see below) and the distance of walks you record.
  - Activity recognition (the console asks for it with the health permissions): counting steps all day with the
    phone's step counter (Google Play services' Recording API, on the phone), counting a recorded walk's steps and
    cadence, and noticing long sitting for move reminders (and a vehicle ride, so none comes then).
  - Write weight: save your weigh-ins.
  - Write sleep: save the sleep you log.
  - Write floors climbed: save the floors you add, and the climb of walks you record.
- **Advertising ID:** No (the app has no ads and no AD_ID permission).
- **Location permissions** (Play's precise-location declaration, required from January 2027; walk recording needs
  precise location; *Find races near me* only uses a location the app already may use, once, on race mornings):
  - *Which features need ACCESS_FINE_LOCATION?* **Live tracking**: recording a walk, hike, run or race. The route is
    drawn on a map and distance, pace and climb are measured while it records; it starts only when the person taps
    **Start a walk** and stops at **Finish**, with a notification while it runs. Routes are never sent to us.
  - *Why isn't coarse location or the location button enough?* Coarse location is only accurate to 1–3 km, too rough
    to measure a 2 km walk or draw its route. The location button gives location once, but a walk needs a precise
    position every few seconds for as long as it lasts (often 30–90 minutes, screen off), and nothing else.
  - *Find races near me* (optional, Settings → Profile) asks for no permission: on a race morning, if location is
    already allowed, it checks once (in the foreground, while the app is open) whether the person is near the start;
    that stays on the phone. No background location.
- **Foreground services** (each needs a description, the effect of a delay or pause, and a video link; record the
  screen and upload it to YouTube as *Unlisted*). Declared on 8 Dec 2026 with these videos:
  walk https://www.youtube.com/watch?v=x-dKEKp6Pc4, live steps https://www.youtube.com/watch?v=stJRm3NKxaE
  - *Location* (walk, hike and race recording): use case **User-initiated location sharing** (Google's example
    includes activity tracking). If delayed or paused: part of the walk is missing from the route, and the distance,
    pace and calories come out too low. Video: tap **Start a walk**, walk, the notification shows, tap **Finish**.
  - *Health* (live step count): use case **Health data sync** (a step counter; while it runs, a phone with a
    barometer also counts floors from air pressure and steps). It's off until the person turns it
    on (the setup's *Live steps*, the pill once a widget is added, or Settings → Health Connect → **Live widgets**),
    and notifications are asked for first so it's always visible. If delayed or paused: the steps in the notification
    and the widgets stop moving until the app is opened; no steps are lost (they're in Health Connect). Video:
    Settings → Health Connect → **Live widgets** On, the notification shows today's steps, walk, the count goes up,
    turn it Off.
- **Data safety** (AI requests go through the app's server to Anthropic, which process them for us as service
  providers, so it's *collected*, not *shared*; Health Connect and the person's own Drive aren't the developer
  collecting it):
  - Collected, optional (the person chooses to use the AI), for **app functionality**, not processed ephemerally
    (Anthropic keeps API requests for a while under its policy):
    **Health info, Fitness info** (the coach, with consent: how you feel, including feelings typed or said in your own words, sleep, weight, activity);
    **App activity → Other user-generated content** (the meals typed for the AI to read);
    **Personal info → Other info** (the coach is told the person's age and whether they're a man or woman; the name
    is never sent).
  - Collected, for **app functionality and fraud prevention/security**: **Device or other IDs** (the random install
    ID for the daily allowance, and the Play Integrity check).
  - Collected, optional (only when the person taps **Report** on an error), for **analytics** (fixing the app):
    **App info and performance → Diagnostics** (the error message without any food or key, where it happened, the app
    version, Android and WebView versions, screen size). Kept 30 days on the server; filed as a GitHub issue.
  - Collected, optional (only with **Find races near me** on), for **app functionality**: **Location → Approximate
    location** (the name of the person's city, sent to the AI once a week to look up races; and, if they tap *Use my
    last walk's area*, a point rounded to about 10 km sent to OpenStreetMap to name the city). Precise location: not
    collected (routes and the race-morning check stay on the phone).
  - **Scan a packet** (2.0): the barcode number goes straight from the phone to Open Food Facts to look the product up,
    with nothing that says who asked. A photo of a label (only when the person takes one) goes to the AI like a typed
    meal, but it's a photo: before 2.0 goes out, add **Photos and videos → Photos** (collected, optional, app
    functionality, not shared) to the form. The camera belongs to Google's code scanner, so the app has no CAMERA permission.
  - Not collected: name, email, precise location, contacts, financial info, **audio**. Voice typing in Log food
    (RECORD_AUDIO, asked the first time 🎤 is tapped) uses Android's SpeechRecognizer: the phone's speech service
    (Google's) hears the sound and the app gets only the text, which it treats like typed text (after ✓, what was said in
    the food boxes goes to the AI as text, to fix misheard words, before the meal is saved). The app never records,
    stores or sends audio. No special declaration is needed for the microphone; if Play asks, the use is *speech to
    text for logging meals, only while the person is talking to the app with the waveform on screen*.
  - Data safety form updated to match (Location → Approximate location: collected, optional, app functionality,
    not shared) and sent for review on 14 Dec 2026.
  - Encrypted in transit: Yes. Users can delete their data: Yes (Delete all my data; uninstalling; the server's counts
    are deleted after 30 days).
  - No data sold, no ads.
- **In-app purchases:** none on sale yet. Once Pro is: yes (a subscription), and Data safety gains *Purchase history*
  (collected, app functionality: the purchase token goes to the AI server to check it; not shared).

### Apply for production (after 14 days)
- **About your closed test:** how you found testers (friends, family, colleagues), how they used it daily, what they
  reported (reminders, step charts, widgets, race mode).
- **About the app:** a personal food and fitness tracker for Indian diets, with walks, floors and race mode;
  first-year installs: under 1,000 (or your estimate).
- **Production readiness:** what changed from feedback (list a few real fixes from the changelog).

## Risks to watch
- **Live step count:** a service that runs all the time is checked closely. It fits "health data sync: step
  counter" and is off until the person turns it on (installs from before 1.103 kept theirs), but Google may still
  question a service with no end. Fallback: drop it from the Play build and let the widgets refresh every 15 minutes.
- **Health Connect review** can ask for changes to the reasons; reply in Play Console.
- **AI content:** the coach isn't a chatbot, so Play's AI-generated content rules mostly don't apply, but the app must
  not produce harmful advice; the prompts already forbid diagnosing or changing medicines, and *Report it* is there.

## After launch
- Nightly builds keep going; a GitHub release per version with notes (linking to Play), and the App Bundle uploaded
  to Play's testing track automatically, to promote with one tap.

## Pro: paid
Everything is in the app and on the server; nothing is sold until these are done. In this order:

1. **Payments profile** (Yash): Play Console → Download reports → Financial → *Set up a merchant account now*: PAN, legal name
   and address. It can be linked **only once** and never changed. Google then shows the developer's **full address** on the
   Play page. Bank account: Settings → Monetization settings → Payments profile. The 15% fee needs enrolling: *Associated
   developer accounts* → account group → *Review and enrol*. Ask a CA about GST: Google leaves that to developers in India.
2. **The subscription** (Yash): Monetize with Play → Products → Subscriptions → Create. Product ID **`pro`**, name *Yash Fit
   Pro*. Add a base plan with ID **`monthly`**: auto-renewing, 1 month, India, ₹99 (check the price buyers see: tax may be
   added). Add an offer: ID `trial`, *New customer acquisition → Never had this subscription*, one phase: free trial, 7 days.
   Activate both. The IDs must be exactly these and can't be changed; the price can.
3. **Let the server ask Google about purchases** (Yash): enable *Google Play Android Developer API* in the Google Cloud
   project; then Users and permissions → Invite new users → the server's account, which the *AI server* workflow prints in
   its summary (`…-compute@developer.gserviceaccount.com`), with the account permissions *View financial data, orders, and
   cancellation survey responses*, *Manage orders and subscriptions* and *View app information and download bulk reports
   (read only)*. It took about a day to work. Until then a purchase counts as Pro, so nobody who paid is turned away, and
   the server reports it (`app-report` issue). Done and checked with a test purchase on 1 Jan 2027.
4. **Try it**: Settings → Monetization settings → Licence testing: a list with Yash's Gmail (test payments, no money; a month
   lasts 5 minutes there). On a phone with a version that has Pro, enter the code **`TEST-PAYS`** in Settings → Pro → *I have a
   code*: that phone alone sees the paid page for two hours (enter it again to go back). Buy, see *You have Pro*, cancel.
5. **Set the date**: `paidFrom` in `server/functions/lib.js` (merging deploys it; `paidFrom` in Firestore's `config/ai` wins if
   it's there). **8 January 2027**, Yash's choice: 1.164, the first public version with Pro, went public on 1 January. People
   see the notice on Home, and on that day (midnight IST) it switches by itself. Older versions can't buy, and only read 3 meals.
6. **That day**: the apps switch by themselves (the server's plan, the wording, and the GitHub version's built-in key). Left:
   delete the old Gemini key in Google AI Studio (Yash; installed copies have it), then remove `GEMINI_FREE_KEY` from
   `android.yml` and the repository secrets. Already done: the Play description, Data safety (Purchase history) and the
   content rating (digital purchases: Yes; online content: Yes, for the AI's answers), sent for review on 1 Jan 2027.

To go back: make `paidFrom` `null`, and Pro is free for everyone again at once on Google Play; the GitHub version follows with
its next build. Same for moving the date.
