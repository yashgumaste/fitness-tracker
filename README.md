# Yash Fit (Android)

A personal diet, walking, workout, sleep and water tracker with an AI coach, and Tummy: how full you are and when to eat next. Built in Material 3 Expressive and packaged as an Android app with [Capacitor](https://capacitorjs.com).

**[⬇ Download the latest APK](https://github.com/yashgumaste/fitness-tracker/releases/latest)** · Android 8.0 or newer · free, no account needed

A Google Play version is in testing. It's the same app with its own built-in AI, but without the medical features (health conditions, BP and sugar, prescriptions).

<p align="center">
  <a href="docs/screenshots/day.png"><img src="docs/screenshots/day.png" width="100%" alt="A day with Yash Fit, in 8 pictures: calories in and out, sleep, a morning walk on the map, coffee against its limit, Tummy at lunch, dinner logged by voice, the coach in the evening, and the home-screen widgets"></a>
</p>

<p align="center">
  <img src="docs/screenshots/home.png" width="200" alt="Home">&nbsp;
  <img src="docs/screenshots/food.png" width="200" alt="Food">&nbsp;
  <img src="docs/screenshots/fitness.png" width="200" alt="Fitness">&nbsp;
  <img src="docs/screenshots/progress.png" width="200" alt="Progress">
</p>

## Features

### Log anything in a couple of taps
Tap **+** to add food, water, coffee, a walk, sleep, a nap, weight, how you feel, floors, or today's workout. To log food, describe the meal the way you'd say it. The AI splits it into items and works out the calories, protein, carbs and fat, and a message shows what the meal came to and where that leaves your day. A time or a meal in what you type counts too ("at 1:30 pm", "for breakfast"). Your weight and daily goals are rulers you slide, or type.

**Say it instead:** tap the mic and your words appear as you speak, in English, Hindi or Marathi. The AI fixes words the phone misheard ("who's licence of bread" for "2 slices of bread") and shows what it changed. Only the text goes to the AI, never your voice. The mic also works for coffee and for how you feel. Long-press the app icon for **Start walk**, **Log meal** and **Log water**.

| Log menu | Food, written naturally | Or said out loud | Water | Walk | Sleep |
|:-:|:-:|:-:|:-:|:-:|:-:|
| <img src="docs/screenshots/log_menu.png" width="140"> | <img src="docs/screenshots/log_food.png" width="140"> | <img src="docs/screenshots/voice.png" width="140"> | <img src="docs/screenshots/water.png" width="140"> | <img src="docs/screenshots/walk.png" width="140"> | <img src="docs/screenshots/sleep.png" width="140"> |

### Food and the AI coach
The Food page shows each meal of the day with its macros. The coach reads your day, tells you what to do next and plans tomorrow. Pick how it talks: balanced, gentle, strict, straight numbers or hype, in English, Hinglish or Marathi. Reminders follow the same style. History shows every past day, week and month.

| Today | Coach | Coach style | History |
|:-:|:-:|:-:|:-:|
| <img src="docs/screenshots/food.png" width="180"> | <img src="docs/screenshots/coach.png" width="180"> | <img src="docs/screenshots/coach_style.png" width="180"> | <img src="docs/screenshots/food_history.png" width="180"> |

### Scan a packet: see what's inside before you buy
Point your phone at a packet's barcode and see a simple rating with the reasons, sugar, saturated fat and salt marked high, medium or low, and the ingredients in plain words, with palm oil, hidden sugars and additives pointed out. It also says whether a serving fits what you have left today. You're only looking: nothing is logged unless you tap **Add to my food** and say how much you ate.

Product facts come from [Open Food Facts](https://world.openfoodfacts.org), an open database filled in by volunteers ([ODbL](https://opendatacommons.org/licenses/odbl/1-0/)). If a packet isn't there, photograph its label for the AI to read, or type the numbers; your phone remembers it.

<img src="docs/screenshots/packet.png" width="200">

### Caffeine: every coffee, against your own limit

Log coffee and tea in cups: 1 cup, 1 small cup, filter coffee, the drinks of Nescafé and Tata MyBistro machines, or anything you type or say. The drinks you log most come first, and a chai typed inside a meal counts too: Food lists it under Coffee & tea, with the meal it's in. The limit comes from your profile (ICMR's 300 mg a day, less when you're light or under 18), with a last coffee time from when you usually go to bed. Amounts are estimates: machine makers don't publish theirs. Milk and sugar count in Fuel and Tummy.

<img src="docs/screenshots/caffeine.png" width="200">

### Tummy: how full you are, and when to eat next
A stomach that fills up with what you eat and empties as it digests. It shows how full you are, when you'll be light and when you'll likely be hungry, worked out from what you logged and when, without the AI, on the curve stomach scans show: solid food leaves slowly at first, then quickest, then trails off; drinks go quickly and then slow down. Oily food and big meals stay longer, and food slows in the evening. 100% is about a full plate.

It also times your snack. The snack comes before you get hungry: at your usual time if you're light by then, a bit later if you'd still be full, earlier if you'd be hungry first. It's skipped only when dinner comes within about an hour of getting hungry. With a late dinner, the snack gets the bigger share, with protein, and dinner stays light. Tap the stomach to see your day in one picture, and tell it "Hungry" or "Still full" so it learns your pace. It's in Rest of today and on Home's Fuel card.

The **Tummy widget** is a pencil cell with 5 slots that keeps emptying with the app closed and turns amber when you're nearly empty. It's one widget you can make any size: even 1×1 shows how full you are, and bigger sizes add what to do next and why.

| Rest of today | Your day in one picture | The widget, at every size |
|:-:|:-:|:-:|
| <img src="docs/screenshots/tummy.png" width="200"> | <img src="docs/screenshots/tummy_sheet.png" width="200"> | <img src="docs/screenshots/tummy_widget.png" width="300"> |

### Dashboard widget: your whole day in one
Everything the other home-screen widgets show, with each number once: steps, eaten and burned with the deficit, Tummy, protein, carbs and fat, what to eat next, and how the week is going. Make it any size from 2×2 up: 4×4 has it all, and smaller sizes keep what matters most. Tap a part to open its page.

There are also widgets for steps, calories burned, calories eaten, In & out, what to eat next and Tummy. They move: rings and bars wave gently, with a switch to turn that off.

<img src="docs/screenshots/dashboard_widget.png" width="400">

### Steps, walks and races
- **Steps:** your phone counts them all day, even with the app closed. Steps from a watch or another app come in through Health Connect and are never counted twice. See them by the hour, day, week, month or year.
- **Walks, hikes and runs:** recorded with GPS, with the route on a map, distance, pace, climb and steps a minute. Open one and the route draws itself from start to finish. The notification shows what's next, with Pause, Skip and Finish, and works on your watch. Reach your step goal and there are fireworks.
- **Walk training:** each walk becomes a plan with spoken cues for when to speed up, jog and ease off. It adapts to what you ate and to jogs you skipped.
- **Race mode:** run, walk and drink cues for your race, a rehearsal before the day, and races near you.
- **Floors:** add them with a tap (+1 or +3) or let the phone count them, with a daily goal.

<img src="docs/screenshots/steps.png" width="200">

### Fitness and progress
The Fitness page shows a workout plan that adapts to what you ate, along with your walks and steps. History has day, week, month and year views. Progress covers body fat (US Navy method), your weight trend, and charts for steps, sleep and water, plus an AI weekly review.

| Fitness day | Week view | Progress | Trends |
|:-:|:-:|:-:|:-:|
| <img src="docs/screenshots/fitness.png" width="180"> | <img src="docs/screenshots/fitness_week.png" width="180"> | <img src="docs/screenshots/progress.png" width="180"> | <img src="docs/screenshots/progress_trends.png" width="180"> |

### Sleep, feelings and health
- **Sleep and naps:** judged together. After a night under 7 hours, a reminder suggests a nap at your usual nap time.
- **How you feel:** tap a feeling, or type or say it in your own words.
- **Health and doctor** *(GitHub version only)*: your conditions and your doctor's food advice, BP and sugar readings with targets, and prescriptions read by the AI. It isn't a medical device; ask your doctor for medical advice.
- **Report for your doctor:** food, activity, sleep and how you felt, to print or save as a PDF.

### Setup, settings and Health Connect
- **First-time setup:** a short multi-page setup suggests calorie, protein, step and water targets. Every page can be skipped.
- **Settings:** grouped by category.
- **AI:** add your own Gemini key (free from Google AI Studio) or your own Claude key in Settings → AI. The built-in free Gemini key stops on 8 January 2027. The Google Play version has its own AI, with no key to add: 3 meals a day free, and the rest in Pro.
- **Health Connect:** reads steps from the phone and shares meals (with macros), water, walks, workouts, weight and sleep with Google Health.

| Setup | Settings | AI | Health Connect |
|:-:|:-:|:-:|:-:|
| <img src="docs/screenshots/setup.png" width="180"> | <img src="docs/screenshots/settings.png" width="180"> | <img src="docs/screenshots/ai.png" width="180"> | <img src="docs/screenshots/health.png" width="180"> |

### Make it yours
Choose light, dark or the phone's theme. Pick one of 12 accent colours or make your own with a wheel, RGB, HSV or hex code. The app icon can change to match your accent. **Carousel Home** folds Home's cards into pills as you scroll (off until you turn it on in Look & feel).

| Light theme | Theme & colour | Colour picker |
|:-:|:-:|:-:|
| <img src="docs/screenshots/home_light.png" width="200"> | <img src="docs/screenshots/theme.png" width="200"> | <img src="docs/screenshots/colour_picker.png" width="200"> |

Water reminders work with the app closed and have **+250 ml** and **+500 ml** buttons on the notification. Reminders for meals, sleep, movement and walks talk in your coach's style. Back up to your own Google Drive and restore from there.

<sub>The app's screenshots are retaken by the nightly build and use sample data.</sub>

## Install
1. On your phone, open **[Releases → latest](https://github.com/yashgumaste/fitness-tracker/releases/latest)** and download `FitnessTracker-1.x.apk`.
2. Open the file. If Android asks, allow your browser or file manager to install apps.
3. Follow the short setup. You can skip any page and change it later in Settings.

## Updates
The app checks for new versions each time you open it. When one is out, Home shows **Version 1.x is out → Update**, which downloads the new APK; open it to install. You can also tap **Settings → About & updates → Check for updates**.
Updates install over the old version and keep your data.

## How it's built
Changes are committed during the day. Every night at about 2 AM IST, `.github/workflows/android.yml` runs, but only if there are new commits. It:
1. compiles `src/app.html` (React + JSX) into `www/` with esbuild and bundles React and the fonts locally;
2. runs `tests/smoke.cjs`, which opens the app in a headless phone-sized browser and goes through every page and log panel, and `tests/user.cjs`, which uses it like a person through a day. If anything fails, nothing is published;
3. creates the Android project with Capacitor and applies `scripts/patch-android.cjs`;
4. builds the APK, signs it with the release key from the repository's secrets (it is never stored in the code), and publishes it as a release (nightly beta);
5. retakes the screenshots here and in the Google Play listing (`scripts/listing-shots.cjs`; the day in 8 pictures is drawn by `scripts/listing-art.cjs`), and keeps the ones that look different;
6. starts the Google Play build, which also sends the Play listing when its text or pictures changed (`scripts/play-listing.cjs`).

A build can also be started by hand from the Actions tab (**Run workflow**).

## Where things live
- `src/app.html`: the whole app (UI, logic, styles)
- `src/native.js`: phone features, including on-device storage, AI calls (Gemini or Claude), water reminders, Health Connect, backup sharing, the back button and the app icon
- `native/`: the Android plugins (Health Connect, walk recording, step counting, reminders, voice typing, widgets and more)
- `scripts/`: the web build, the Android patching, the launcher icons and the listing screenshots
- `server/`: the small AI server of the Google Play version
- `tests/`: the nightly checks
- `docs/play/`: the Google Play listing's text and pictures
- `docs/screenshots/`: the images in this README

## Privacy
- Your logs stay on your phone, plus Android's own Google backup. There is no account. This version has no server; the Google Play version has a small one that only passes AI requests on. See the [privacy policy](PRIVACY.md).
- **AI:** the meal text you type or say and, only if you allow it, a summary of your day are sent to the AI you pick, either Google Gemini (the default) or Anthropic Claude (with your own key). Google may use what's sent on the free tier to improve its products.
- **Health Connect** is only used if you turn it on, and only for the record types you allow.
- Your own API key is stored only on your phone.

## Building it yourself
The workflow needs three repository secrets: `GEMINI_FREE_KEY` (optional, a built-in Gemini key, used only until Pro is paid), and `KEYSTORE_BASE64` and `KEYSTORE_PASSWORD` (your signing key, base64-encoded, with alias `fitness`). A fork signed with a different key can't update this app's installs; that's what keeps updates safe.

---

<p align="center"><a href="https://madewithloveinindia.org" target="_blank">Made with <span aria-label="Love" style="color: #f43f5e">&hearts;</span> in India</a></p>
