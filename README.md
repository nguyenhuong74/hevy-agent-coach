# Hevy Agent Coach

An agent that reads your Hevy history, shows its reasoning, and drafts your
next session. Nothing is written to your account until you approve it.

Built for **Hevy Labs, first edition** (Best AI & Agents).

## What it does

1. **Connect** your Hevy account through OAuth (scopes: `read-workout`,
   `read-exercise`, `modify-routine`).
2. **Analyse** — the agent computes, with plain arithmetic you can audit:
   - plateaued lifts (estimated 1RM flat across 3+ sessions over 14+ days),
   - push/pull volume imbalance and neglected legs over 28 days,
   - training consistency (sessions per week, long gaps).
3. **Propose** the next session using double progression: add weight when
   every set hits the top of the rep range, deload 10% on a plateau,
   otherwise hold and chase one more rep. Every change carries its reason,
   and the exact `POST /v1/routines` payload is shown before anything happens.
4. **Approve** — one click writes the routine into your Hevy account.
   That is the only write in the product.
5. **Stay current** — the `workout.created` app webhook (HMAC-verified)
   triggers a fresh analysis every time you save a workout.

## Run it

Node.js ≥ 20, no dependencies.

```bash
npm test     # unit tests for the analysis engine
npm start    # demo mode with clearly labelled sample data
```

Live mode needs an OAuth app from https://developers.hevy.com/apps
(Hevy Pro is not required during Hevy Labs):

```bash
HEVY_CLIENT_ID=... HEVY_CLIENT_SECRET=... \
HEVY_REDIRECT_URI=https://your-host/oauth/callback \
npm start
```

Set the app's webhook URL to `https://your-host/hevy-webhook`.

## Seed data (test accounts only, off by default)

A brand-new Hevy account has no history to analyse, which makes
screenshots and end-to-end checks awkward. `POST /seed` creates ~12
sample workouts (push-heavy, bench stuck at 60 kg, legs rare) in the
connected account. It is **not** part of the product:

- The route returns 404 unless the server runs with `SEED_MODE=1`
  **and** a user is connected through OAuth.
- Seeding needs the `modify-workout` scope, which the production app
  deliberately does not request. Use a throwaway deployment with its
  own temporary OAuth app (`read-workout`, `read-exercise`,
  `modify-workout`), connect the **test** account, then:

  ```bash
  # with the session cookie from the browser after connecting
  curl -X POST https://your-seed-host/seed -H 'Cookie: hac_session=...'
  # → {"created":12,"failed":0,"results":[...]}
  ```

- Delete the temporary deployment and OAuth app afterwards. Never set
  `SEED_MODE` on the production service, and never seed a real user's
  account.

## Privacy

- Tokens live in server memory only — never persisted, never logged.
- The client secret never reaches a browser.
- Your training data is never used to train models, sold, or shared.
- The single write (creating a routine) happens only after explicit
  in-app approval, with the exact payload visible beforehand.

## Deploy (Render free tier)

`render.yaml` in this repo is a Render Blueprint for a free Node web
service. Order of operations, because the Hevy app needs the final URL:

1. Push this repo to GitHub, then Render Dashboard → New → Blueprint →
   connect the repo. Leave the prompted `HEVY_*` values blank for now;
   the app boots in demo mode.
2. Note the service URL, e.g. `https://hevy-agent-coach.onrender.com`.
3. Create the OAuth app at https://developers.hevy.com/apps with
   redirect URI `<url>/oauth/callback`, webhook URL `<url>/hevy-webhook`,
   scopes `read-workout`, `read-exercise`, `modify-routine`.
4. In Render → Environment, set `HEVY_CLIENT_ID`, `HEVY_CLIENT_SECRET`,
   and `HEVY_REDIRECT_URI` (see `.env.example`). Secrets live only in
   Render's env store — never in git, never in chat.
5. Free Render services spin down after 15 idle minutes and take about
   a minute to wake. Ping `<url>/healthz` every ~10 minutes (any uptime
   monitor) to keep it warm; one always-on free service uses at most
   744 of the 750 free instance hours in a month. Even if it does sleep,
   Hevy retries webhooks after 1/5/15 minutes, landing after wake-up.
