# Google Play launch guide

Everything needed to put Fitness Tracker on Google Play, checked against Google's current rules (December 2026).
The app side is done; what's left is in Play Console. Answers to paste are below.

## Already done in the app
- **Target Android 16 (API 36)**, as Play requires for new apps since 31 Aug 2026 (Capacitor 8's default).
- **A Play version of the build**: Actions → *Build for Google Play* → Run workflow. It makes a signed App Bundle
  (`play-bundle` artifact, `.aab`) that:
  - has no updater at all: no update check, no download-and-install code and no permission to install apps (Play
    forbids apps updating themselves from elsewhere, and scans bundles for it);
  - has no `USE_EXACT_ALARM` (Play allows it only for alarm-clock and calendar apps); reminders use
    `SCHEDULE_EXACT_ALARM` when allowed, and otherwise come within a few minutes;
  - has **no built-in AI key**: people add their own free Gemini key (or Claude) in the setup or Settings → AI.
  - says "Updates come from Google Play" in About; Share the app links to the Play listing.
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
| +14 days | **At least 12 testers opted in for 14 days in a row** (rule for new personal accounts) | 14 days |
| ~20 Dec | Apply for production (questions below) | 20 min |
| ~20–27 Dec | Google's review ("usually 7 days or less") | wait |
| **~late Dec** | **Live on Play** | |

The long poles are ID verification and the 14-day test. Starting the account earlier (even Saturday) only helps.

## Have ready before Sunday
- [ ] 12 or more testers' **Gmail addresses** (the Google accounts they use on Play). More than 12 is safer: anyone
      who opts out restarts nothing for the others, but the count must stay at 12+.
- [ ] A **support email** for the listing (it's shown publicly).
- [ ] Government ID for verification; a card for the $25.
- [ ] Phone screenshots (at least 2; ideally 4 to 8) and a 1024×500 feature graphic. I can make these.
- [ ] Testers who use the GitHub version now: when Play is ready they install from Play over it (same key, data kept).
- [ ] Decide: **AI at launch = people's own key only** (simplest; Pro with Firebase comes later), or wait for Pro.

## App signing: use our own key (decide before the first upload; it can't be undone)
Play re-signs every app. By default it makes a new key, and then the Play app and the GitHub app are **different apps
to Android**: someone with the GitHub version must uninstall it (losing their data, unless they back up first) to
install from Play, and the other way round. Instead, give Play **our existing release key** (the one in the repository
secrets), so both are the same app and testers can move from GitHub to Play keeping their data:
- When creating the first release: *App integrity → App signing → Choose signing key → Use a different key →
  Export and upload a key from Java keystore*. Play shows an encryption key and the PEPK tool.
- The keystore is only in the repository secrets: paste Play's encryption key to Claude, and a one-off workflow makes the
  encrypted file (`pepk` output) to upload. Then upload the `.aab` as usual.
- Same key also helps with Android's developer verification (sideloaded apps must come from verified developers:
  Indonesia, Singapore, Thailand from Sept 2026, everywhere in 2027): the GitHub build is then plainly the same
  registered app.

## Play Console answers

### Store listing
- **App name:** Fitness Tracker
- **Short description (80 max):** Track food, steps, walks, water, sleep and BP, with an AI coach. Made in India.
- **Full description** must include, word for word: *"Fitness Tracker is not a medical device and does not diagnose,
  treat, cure, or prevent any medical condition. Ask your doctor or another healthcare professional for medical
  advice."* Also say: step counts come from Health Connect; walk tracking needs GPS; AI features need your own free
  Gemini key or a Claude key.
- **Category:** Health & Fitness. **Contact:** the support email. **Privacy policy URL:**
  https://github.com/yashgumaste/fitness-tracker/blob/main/PRIVACY.md

### App content
- **Privacy policy:** the URL above.
- **Ads:** No ads.
- **App access:** All features work without an account. The AI needs a key: give the reviewer a Gemini key with a
  small quota in the instructions (make one just for this and delete it after review).
- **Content rating:** fill the questionnaire honestly (no violence, no gambling, no user-to-user chat, no sharing
  location with others).
- **Target audience:** 18 and over.
- **News app:** No. **Government app:** No. **Financial features:** None.
- **Health apps declaration:** activity and fitness; nutrition and weight; sleep; health condition tracking (BP, blood
  sugar). Not a medical device.
- **Health Connect data types** (one reason each; only these are requested):
  - Read steps: show today's and past steps, charts, goal celebrations and home-screen widgets.
  - Read health data in the background: keep the step count, widgets and the live step notification up to date
    while the app is closed.
  - Write nutrition: save the meals you log so other health apps see them.
  - Write hydration: save the water you log.
  - Write exercise and exercise route: save walks, hikes and runs you record, with their route.
  - Write steps and distance: save the steps and distance of walks you record.
  - Write weight: save your weigh-ins.
  - Write sleep: save the sleep you log.
- **Foreground services:**
  - *Location* (walk, hike and race recording): user-initiated activity tracking. Video: tap **Start a walk**,
    walk, the notification shows, tap **Finish**.
  - *Health* (live step count): health data sync, a step counter. Video: turn **Live step count** on in the setup
    (or **Live widgets** in Settings → Health Connect), the notification shows today's steps, turn it off.
- **Data safety** (data sent off the phone goes to the AI service the person picks, which processes it for them, so
  it's *collected*, not *shared*; Health Connect and the person's own Drive aren't the developer collecting it):
  - Collected, optional, for app functionality: **Health info, Fitness info** (to the AI, with consent);
    **Photos, Files and docs** (prescriptions the person chooses to have read).
  - Not collected: name, email, location (routes stay on the phone), contacts, financial info.
  - Encrypted in transit: Yes. Users can delete their data: Yes (Delete all my data; uninstalling).
  - No data sold, no ads.

### Apply for production (after 14 days)
- **About your closed test:** how you found testers (friends, family, colleagues), how they used it daily, what they
  reported (reminders, step charts, widgets, race mode).
- **About the app:** a personal food and fitness tracker for Indian diets, with walks, race mode, BP and sugar;
  first-year installs: under 1,000 (or your estimate).
- **Production readiness:** what changed from feedback (list a few real fixes from the changelog).

## Risks to watch
- **Live step count:** a service that runs all the time is checked closely. It fits "health data sync: step
  counter", and the person turns it on, but Google may question it. Fallback: make it off by default.
- **Health Connect review** can ask for changes to the reasons; reply in Play Console.
- **AI content:** the coach isn't a chatbot, so Play's AI-generated content rules mostly don't apply, but the app must
  not produce harmful advice; the prompts already forbid diagnosing or changing medicines, and *Report it* is there.

## After launch
- Nightly builds keep going; a GitHub release per version with notes (linking to Play), and the App Bundle uploaded
  to Play's testing track automatically, to promote with one tap.
- Pro: Firebase AI Logic with App Check, plus Play Billing (see the AI and Pro notes in the chat of 4 Dec 2026).
