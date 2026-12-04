# Fitness Tracker: privacy policy

_Last updated: 4 December 2026_

Fitness Tracker is a food, walking, workout, sleep, water and health tracker for Android, made by Yash Gumaste in India. This policy explains what the app keeps, where it goes, and how you remove it.

**In short:** everything you log stays on your phone. There's no Fitness Tracker account and no Fitness Tracker server. Data leaves your phone only for the things you turn on: Health Connect, a Google Drive backup, and the AI features. Nothing is ever sold, used for ads, or used to decide credit or insurance.

## What the app keeps on your phone
- What you log: meals, water, walks and recorded routes, workouts, weight and body measurements, sleep and naps, how you feel (symptoms, injuries).
- Health details you add: health conditions, your doctor's or dietician's food advice, a fluid limit, blood pressure and blood sugar readings, and photos or PDFs of prescriptions or medical reports, with what the AI read from them.
- Your profile, goals and settings, and the AI keys you add (kept in the app's private storage).

All of this is stored in the app's private storage on your phone. Android's own backup may copy it to your Google account if you've turned that on for your phone.

## Health Connect (optional)
Only if you connect it, and only for the types you allow:
- **Read:** your steps, including in the background, so the step count, charts, widgets, the live step notification and goal celebrations stay up to date when the app isn't open.
- **Write:** your meals (nutrition), water, walks and workouts (with routes for walks you record), steps, distance, weight and sleep.

Data read from Health Connect is used only to show your activity in the app and, if you allow it, to coach you (see AI features). It is never sold, used for ads, or shared with anyone else. You can remove the app's access at any time in Health Connect.

## AI features
The AI reads meals and coaches you. It runs on the AI service you choose in Settings → AI: **Google Gemini** (with your own key, or a key built into some test versions of the app) or **Anthropic Claude** (with your own key). What's sent goes directly from your phone to that service, over an encrypted connection.
- **Reading a meal:** the text you type for that meal is sent. If you allowed health data for the coach (below), a short list of your health conditions and your doctor's food advice is sent with it.
- **The coach, meal suggestions and prescription reading** send more, so the app asks for your permission first ("Health data for the coach"). With your permission, a summary of your days is sent: meals, steps and walks (including steps from Health Connect), workouts, sleep, water, weight, how you feel, BP and sugar readings, your conditions and doctor's advice, and the prescriptions or reports you choose to have read. You can turn this off any time in Settings → AI.
- The AI service uses what's sent to answer you. On **Google's free Gemini tier**, Google may use what's sent to improve its products; with a paid Gemini key, or with Claude, it isn't used that way (see Google's and Anthropic's own policies).
- AI answers can be wrong. They aren't medical advice.

## Google Drive backup (optional)
If you turn on **Back up to Google Drive**, the app saves a backup file of your data in the hidden app data folder of **your own** Google Drive (`drive.appdata` access). The app can only see the backup files it created there, not any other file in your Drive. You can delete the backups in Google Drive (Storage → Backups) or turn the backup off in the app.

## Location
Your location is used **only while you're recording a walk, hike or race** (Start → Finish), to draw the route and measure distance and pace. Routes are stored on your phone (and in Health Connect and your Drive backup if you use them), never sent anywhere else. Map pictures come from OpenStreetMap, which sees the map area being shown, not who you are.

## Notifications and the live step count
Reminders, the live step notification and celebrations are made on your phone from your own data. Update checks (in versions installed from GitHub) ask GitHub for the latest version number; nothing about you is sent.

## Sharing
The app doesn't share your data with anyone. The only places it goes are the ones you turn on above: Health Connect, your own Google Drive, and the AI service you chose, which processes it only to answer you.

## Keeping and deleting your data
Your data stays on your phone until you delete it:
- **Settings → Data & backup → Delete all my data** removes everything the app keeps on your phone, including your AI keys.
- Uninstalling the app also removes it.
- Data you sent to Health Connect or your Drive backup is deleted in those apps.
- What was sent to an AI service is kept by that service under its own policy (Google, Anthropic); Fitness Tracker keeps no copy anywhere else.

## Security
Data is kept in the app's private storage, which other apps can't read. Everything the app sends (to Google, Anthropic, Health Connect or Drive) goes over encrypted connections.

## Children
Fitness Tracker is meant for adults, 18 and over. It isn't directed at children.

## Health
Fitness Tracker isn't a medical device and doesn't diagnose, treat, cure or prevent any condition. Ask your doctor or another healthcare professional for medical advice.

## Changes
If this policy changes, the new version is posted here with a new date, and the app's What's new says so.

## Contact
Questions or requests: open an issue at https://github.com/yashgumaste/fitness-tracker/issues
