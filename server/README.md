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
- **Nothing the person sends to the AI is stored.** Firestore holds only the counts, the settings, who has Pro (below), and the problem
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
| `freeForAll` | `true` | Early access: everyone gets the full allowance, free (until `paidFrom`, if set) |
| `paidFrom` | none | `YYYY-MM-DD`: the day (IST) Pro becomes paid. The app gives notice until then, and it switches by itself |
| `perDay` | `40` | Requests a day: per phone (early access, free Pro), or over all the phones of someone who pays |
| `freePerDay` | `3` | Once Pro is paid: meals a day read without Pro |
| `freeVoicePerDay` | `6` | …and checks of spoken words for misheard ones |
| `coachPerDay`, `smartPerDay` | `3`, `6` | On Pro: day reviews, and other requests to the bigger model |
| `perMinute` | `8` | Bursts from one phone |
| `globalPerDay` | `800` | All phones without Pro together, a ceiling on the day's cost. While Pro is free that's everyone: raise it as the app grows |
| `oneUseTokens` | `false` | `true`: each App Check token works once, so a token copied out of a real install can't be replayed. Turn it on once testers have the Play version that sends a new one-time token with every request; older versions then need two tries per request |

## Pro
Free for everyone until `paidFrom` (how to switch it on: `docs/PLAY_STORE.md`, *Pro: paid*). After it, each request is one of:
- **paid**: the app sends its Google Play purchase token (`x-pro-token`). `store.isPro` asks the Play Developer API
  (`purchases.subscriptionsv2.get`) and keeps the answer in `pro/{hash of the token}` for 6 hours, so a refund or an ended
  plan is noticed within that time. If Google can't be asked, someone who sent a token isn't turned away, and the server
  reports it (a GitHub issue labelled `app-report`, with Google's answer). Until Google has confirmed that token once, it may be
  made up, so it counts per phone and under `globalPerDay`, like the phones without Pro.
- **tester** or **gift**: `freePro/{code}` → `{name, kind, phone, last, removed}`, with `proPhones/{install id}` → `{code}`.
  Removing someone works at their next request. The testers were copied once from the counts of 6 to 29 Dec 2026
  (`seedTesters`, `meta/testers`), before those were deleted.
- **free**: `freePerDay` meals; anything else gets 402 `pro_needed`.

Ops besides `ask`, `status` and `report`: `claim` (a code: one phone each) and `free` (Yash's list: `list`, `add`, `rename`,
`remove`, `restore`, `again`), which needs Yash's own code. Only its SHA-256 is in the repo (`OWNER_HASH` in `lib.js`; to change
the code, put a new hash there). Ten wrong codes a day for each phone. The code `TEST-PAYS` shows the paid
page on one phone for two hours, for a test purchase (`proPhones/{id}.tryUntil`); it only works typed in, never from a link.
`GET …/ai/pro/CODE` is the page behind an invite link.

## Deploying
Pushing a change under `server/` runs the **AI server** workflow: it tests (`npm test`), deploys with the
`FIREBASE_DEPLOY_KEY` secret, and checks that the live function refuses requests without App Check.
Setup steps (Firebase project, secret, service account): `docs/PLAY_STORE.md`.
