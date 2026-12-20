# The app's AI server

One Cloud Function on Firebase (region `asia-south1`, Mumbai) that gives the **Google Play** version of the app its
AI without anyone adding a key. The GitHub version doesn't use it.

```
phone (Play app) ──App Check token + install id──▶  ai  (Cloud Function)  ──CLAUDE_KEY──▶  Claude API
                                                     │
                                                     └─ Firestore: config/ai, usage/{day}/phones/{id}
```

- **Only the genuine app gets through.** The app gets an App Check token from Play Integrity (native plugin
  `AiServerPlugin.kt`) and sends it with every request; the function checks it. Copies not installed from Google Play,
  scripts and other apps are refused.
- **The Claude key** is a Secret Manager secret, `CLAUDE_KEY`, in a Claude workspace of its own with a monthly spend
  limit. It never reaches the app, GitHub or anyone's phone.
- **The app asks with a tier, not a model**: `fast` → Haiku (meals), `smart` → Sonnet (coach, prescriptions, races).
  Only what the app uses gets through: text, photos and PDFs, a capped length, and a short web search.
- **Allowances**: each phone (a random id the app makes on install) gets `perDay` requests a day, at most `perMinute`
  a minute, and all phones together `globalPerDay`. A request that fails is given back. Days are IST.
- **Nothing the person sends to the AI is stored.** Firestore holds only the counts and the settings, and the problem
  reports from the app's Report button (`reports/`: the error message, where, the version and phone; no food, health
  data or keys). Counts and reports are deleted after 30 days by a TTL policy on `expireAt`.
- **Reports** (op `report`, App Check like the rest, at most 10 a phone a day) are filed as GitHub issues labelled
  `app-report` by the *App reports* workflow (`scripts/file-reports.cjs`, every two hours). When Claude turns down the
  server's own key or credit, the server reports that itself (once an hour), so it shows up there too.

## Settings (no redeploy)
Firestore → `config` → document `ai`; any field here overrides the default in `functions/lib.js`:

| Field | Default | What it does |
|---|---|---|
| `enabled` | `true` | `false` pauses the app's AI for everyone (the app says so and points to a personal key) |
| `freeForAll` | `true` | Early access: everyone gets the full allowance, free |
| `perDay` | `40` | Requests a day per phone (early access, and Pro later) |
| `freePerDay` | `0` | Later, once Pro is sold: requests a day without Pro |
| `perMinute` | `8` | Bursts from one phone |
| `globalPerDay` | `800` | All phones together, a ceiling on the day's cost |
| `oneUseTokens` | `false` | `true`: each App Check token works once, so a token copied out of a real install can't be replayed. Turn it on once testers have the Play version that sends a new one-time token with every request; older versions then need two tries per request |

## Pro (later)
Marked "Pro (later)" in the code. The app will send its Google Play purchase token (`x-pro-token`); `store.isPro`
checks it with the Play Developer API (`purchases.subscriptionsv2.get`), keeps the answer in `pro/{sha256(token)}`,
and Play's real-time notifications (Pub/Sub) keep it current. Then set `freeForAll` to `false`.

## Deploying
Pushing a change under `server/` runs the **AI server** workflow: it tests (`npm test`), deploys with the
`FIREBASE_DEPLOY_KEY` secret, and checks that the live function refuses requests without App Check.
Setup steps (Firebase project, secret, service account): `docs/PLAY_STORE.md`.
