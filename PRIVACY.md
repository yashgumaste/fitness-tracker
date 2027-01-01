# Yash Fit: privacy policy

_Last updated: 1 January 2027_

Yash Fit is a food, walking, workout, sleep, water and health tracker for Android, made by Yash Gumaste in India. This policy explains what the app keeps, where it goes, and how you remove it.

**In short:** everything you log stays on your phone. There's no Yash Fit account. Data leaves your phone only for the things you use: Health Connect, a Google Drive backup, looking up a packet you scan, and the AI features. The Google Play version has one small server, used only to pass AI requests on to Anthropic; it keeps no copy of what you send, only a count of requests. Nothing is ever sold, used for ads, or used to decide credit or insurance.

## What the app keeps on your phone
- What you log: meals, packets you scanned, coffee and tea (and your caffeine limit), water, walks and recorded routes, workouts, weight and body measurements, sleep and naps, how you feel (symptoms, injuries).
- Health details you add: health conditions, your doctor's or dietician's food advice, a fluid limit, blood pressure and blood sugar readings, and photos or PDFs of prescriptions or medical reports, with what the AI read from them. *(GitHub version only: the Google Play version has no health conditions, BP and sugar readings, prescriptions or reports, and doesn't record illness symptoms.)*
- Your profile, goals and settings, the AI keys you add, and (Google Play version) a random ID the app makes when it's installed, for the AI's daily allowance (all kept in the app's private storage).

All of this is stored in the app's private storage on your phone. Android's own backup may copy it to your Google account if you've turned that on for your phone.

## Steps counted by your phone (optional)
If you turn on **Count steps with this phone** (it asks for the Physical activity permission), the phone counts your
steps all day using Google Play services' step recording on the phone (the Recording API). It needs no Google
account; the counts are kept on your phone by Google Play services (the last 10 days) and read by the app from there.
The app uses them to show your steps, and writes them to Health Connect if you've connected it. They're never sent
anywhere else, except in the coach's summary if you allow it (see AI features). You can turn it off at any time in
Settings → Health Connect, which stops the counting.

While **Live steps** is on, a phone with a barometer (air-pressure sensor) also counts the floors you climb, from the
change in air pressure while you take steps. Only the number of floors, by the hour, is kept, on your phone, and
written to Health Connect if you've connected it.

## Health Connect (optional)
Only if you connect it, and only for the types you allow:
- **Read:** your steps and floors climbed, including in the background, so the step count, charts, widgets, the live step notification and goal celebrations stay up to date when the app isn't open.
- **Write:** your meals (nutrition), water, walks and workouts (with routes for walks you record), steps (including the steps your phone counted, above), distance, floors climbed, weight and sleep.

Data read from Health Connect is used only to show your activity in the app and, if you allow it, to coach you (see AI features). It is never sold, used for ads, or shared with anyone else. You can remove the app's access at any time in Health Connect.

## AI features
The AI reads meals and coaches you. It runs on the AI you choose in Settings → AI:
- **The app's own AI** (Google Play version): **Anthropic Claude**, through the app's server (Google Cloud Functions for Firebase, in Mumbai, India). Each request carries a check from **Google Play Integrity** (through Firebase App Check) that it comes from the genuine app on a genuine phone, and the random ID the app made when it was installed (not linked to your name, email or Google account). The server checks both, counts the request against that ID's daily allowance, passes the request to Anthropic and returns the answer. It doesn't store what you send or the answers: it keeps only the number of requests per ID per day, deleted after 30 days.
- **Your own key:** **Anthropic Claude** with your own key, or (GitHub version) **Google Gemini** with your own key (versions used before 8 January 2027 also had a built-in one). What's sent goes directly from your phone to that service.

Everything is sent over encrypted connections.
- **Reading a meal:** the text you type for that meal is sent. If you allowed health data for the coach (below), a short list of your health conditions and your doctor's food advice is sent with it.
- **An unusual coffee in your own words:** only the words you type or say for that drink are sent, and only when your phone can't read them by itself.
- **A packet's label:** if you photograph a label in *Scan a packet*, the photo is sent to be read. The app doesn't keep the photo, only the numbers and ingredients read from it.
- **Describing an activity:** only the text you type ("yoga 30 min") is sent. Your weight isn't: the app works out the calories itself on your phone.
- **Feelings in your own words:** what you type or say in *How do you feel?* is sent, with the names of feelings you added before, only if you allowed health data for the AI (below). Without that, or for a feeling already in the list, your phone reads it by itself. Words about self-harm are never sent this way.
- **The coach, meal suggestions and prescription reading** (prescription reading: GitHub version only) send more, so the app asks for your permission first ("Health data for the coach"). With your permission, a summary of your days is sent: meals, steps, floors and walks (including steps and floors from Health Connect), workouts, sleep, water, coffee and tea, weight, how you feel, BP and sugar readings, your conditions and doctor's advice, and the prescriptions or reports you choose to have read. You can turn this off any time in Settings → AI.
- The AI service uses what's sent to answer you. On **Google's free Gemini tier**, Google may use what's sent to improve its products; with a paid Gemini key, or with Claude (your key or the app's), it isn't used that way (see Google's and Anthropic's own policies).
- AI answers can be wrong. They aren't medical advice.

## Saying what you ate or how you feel (optional)
If you tap 🎤 in **Log food**, in **Log coffee**, in **How do you feel?** or in *What did you eat?* on the Food page (or use the *Log meal* shortcut on the app icon), your phone's own speech service (usually Google's) listens and turns what you say into text, which appears in the box as you speak. The first time, Android asks you to allow the microphone; it's used only while the waveform shows in the box, and stops when you tap ✓ or ✕, after about 8 seconds of silence, or when you leave the app. The app never records or keeps the sound and never sends it anywhere: the speech service hears it and gives the app only the text, which is treated like text you typed. To help it hear food names, the app gives the speech service a list of food words, including the foods you log most. When you say what you ate and tap ✓, the text (never the sound), the speech service's other guesses, what was already in the box and the foods you log most go to the AI you use, which looks for misheard words; this happens before you tap Save, and you can undo the change. If you don't allow the microphone, 🎤 opens Google's speech popup instead, which needs no permission. Google's speech service follows Google's own privacy policy.

## Scanning a packet (optional)
When you tap **Scan a packet**, Google Play services' own scanner opens the camera and reads the barcode on your phone. The app doesn't use the camera itself and gets only the number. That number is sent to **Open Food Facts** (openfoodfacts.org, a non-profit's open product database) to look the product up, with the app's name and version; like any website, it also sees your internet address. Nothing else about you is sent. The products you looked up are kept on your phone, and in your backup if you use one.

## Reporting a problem (optional)
When something goes wrong, the message has a **Report** button. Only if you tap it, the app sends: the error message (with anything in quotes, like a food's name, and anything like a key taken out), where in the app it happened, the app version, which AI you use, and your phone's Android and WebView versions and screen size. Nothing you logged, no health data and no name. In the Google Play version it goes to the app's server, is kept for 30 days, and is filed as a public issue on the app's GitHub page so the problem can be fixed; in the GitHub version, Report opens a GitHub issue that you can read and send yourself.

## Google Drive backup (optional)
If you turn on **Back up to Google Drive**, the app saves a backup file of your data in the hidden app data folder of **your own** Google Drive (`drive.appdata` access). The app can only see the backup files it created there, not any other file in your Drive. You can delete the backups in Google Drive (Storage → Backups) or turn the backup off in the app.

## Location
Your location is used **while you're recording a walk, hike or race** (Start → Finish), to draw the route and measure distance and pace. Routes are stored on your phone (and in Health Connect and your Drive backup if you use them), never sent anywhere else. Map pictures come from OpenStreetMap, which sees the map area being shown, not who you are.

**Find races near me** (optional, off until you turn it on in Settings → Profile): once a week, the **name of your city** (which you type or confirm) is sent to the AI to look up races on the web, never where you are. If you tap *Use my last walk's area*, the area of your last walk, rounded to about 10 km, is looked up on OpenStreetMap to fill in the city's name. On a race morning, the app checks once whether you're near a race's start, only if location is already allowed; that stays on your phone. Turn it off any time.

## Notifications and the live step count
Reminders, the live step notification and celebrations are made on your phone from your own data. Update checks (in versions installed from GitHub) ask GitHub for the latest version number; nothing about you is sent.

## Sharing
The app doesn't share your data with anyone. The only places it goes are the ones you use above: Health Connect, your own Google Drive, Open Food Facts (only the barcode number of a packet you scan), and the AI you chose (Anthropic, through the app's server on Google Cloud for the app's own AI), which process it only to answer you.

## Keeping and deleting your data
Yash Fit has no accounts. Your data stays on your phone until you delete it. To delete it:
1. In the app, open **Settings → Data & backup → Delete all my data** and confirm. This removes everything Yash Fit keeps on your phone: meals, walks, workouts, floors, water, sleep, weight, readings, feelings, health notes, settings, your AI keys and the random ID.
2. Or uninstall the app, which removes the same.
3. Data the app sent to **Health Connect** is deleted in Health Connect (Health Connect → App permissions → Yash Fit → Delete app data). Your **Google Drive backup** is deleted in Google Drive (on the web: Settings → Manage apps → Yash Fit → Options → Delete hidden app data).

What's kept elsewhere, and for how long:
- The app's server keeps only the random ID and its daily request counts, and any problem reports you sent, and deletes them by itself after 30 days.
- What was sent to the AI is kept by that service under its own policy (Anthropic, or Google with your own Gemini key). Yash Fit keeps no copy of it.

To ask for anything to be deleted sooner, write to the developer at the email on Yash Fit's Google Play page.

## Security
Data is kept in the app's private storage, which other apps can't read. Everything the app sends (to the app's server, Google, Anthropic, Health Connect or Drive) goes over encrypted connections. The app's server answers only the genuine app from Google Play, and its Claude key never leaves Google's secret store.

## Children
Yash Fit is meant for adults, 18 and over. It isn't directed at children.

## Health
Yash Fit isn't a medical device and doesn't diagnose, treat, cure or prevent any condition. Ask your doctor or another healthcare professional for medical advice.

## Pro
In the Google Play version, the AI features are part of **Pro**, a monthly plan bought through Google Play. It is free for everyone until the day shown in the app, and nothing is charged unless you choose the plan yourself. Without Pro, the AI still reads 3 meals a day.

Payments are handled by Google: the app never sees your card or bank details. The app sends Google's purchase token to the app's server, which asks Google whether it's valid. The server keeps a scrambled (hashed) form of the token with the date Pro ends, deleted 60 days after that.

If the developer gives you Pro free, the server keeps the name the developer typed for you, your phone's random install id and the last day the app was used, until you're taken off the list. Testers from before the app was public have the same, with a number instead of a name.

## Changes
If this policy changes, the new version is posted here with a new date, and the app's What's new says so.

## Contact
Questions or requests: open an issue at https://github.com/yashgumaste/fitness-tracker/issues
