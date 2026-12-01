# Listening Tracker

Personal dashboard for my YouTube Music and YouTube listening history, read from
Last.fm. See `Music Dashboard - PRD.md` for the full plan.

## Setup

1. **Database.** Create a free project at neon.tech. In its SQL Editor, paste
   all of `db/schema.sql` and press Run. It is safe to run again.
2. **Keys.** Copy `.env.example` to `.env.local` and fill it in:
   - `LASTFM_API_KEY`, `LASTFM_USERNAME`: from last.fm/api/accounts.
   - `DATABASE_URL`: Neon dashboard → Connect → connection string
     (`postgresql://…?sslmode=require`).
   - `DASHBOARD_PASSWORD`: the password you will log in with.
   - `SESSION_SECRET`, `CRON_SECRET`: run this twice, one value each:
     `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
3. **Run.** `npm run dev`, open http://localhost:3000, log in, press **Sync now**.

### First sync on a new database: run it locally

On Vercel the sync route stops after 60 seconds. A new database has to pull the
whole Last.fm history and look up covers and names for every artist and track,
which takes longer than that. Locally there is no limit, so do the first syncs
there:

1. `npm run dev`
2. Press **Sync now** (or `POST http://localhost:3000/api/sync` with
   `Authorization: Bearer <CRON_SECRET>`) and repeat until a sync takes well
   under a minute. Each run clears part of the cover and lookup backlog.

After that, the hourly sync only fetches the last day of plays and stays within
the limit.

## Deploy (Vercel + GitHub Actions)

1. Push the repo to GitHub, import it in Vercel, and add the same variables
   from `.env.local` under Project Settings → Environment Variables. Keys live
   only there and in `.env.local` (git-ignored), never in the repo.
2. In the GitHub repo, Settings → Secrets and variables → Actions, add:
   - `SYNC_URL`: `https://<your-app>.vercel.app/api/sync`
   - `CRON_SECRET`: the same value as in Vercel.
3. Actions tab → **Sync Last.fm** → Run workflow, to check it works. After that
   it runs every hour. **Heartbeat** commits once a month so GitHub keeps the
   schedule on.

## Troubleshooting

**"Sync Last.fm: All jobs have failed" email.** Open the failed run in the
Actions tab, then the **Call /api/sync** step:

- **curl exit 22, after about 90 seconds:** the app answered with an error.
  Usually the database is unreachable: check that the Neon project exists and
  that `DATABASE_URL` in Vercel matches it. The step retries 3 times, which is
  why it takes a while to fail.
- **401 Unauthorized:** `CRON_SECRET` in GitHub doesn't match the one in Vercel.
- **504 / timed out:** the sync took longer than 60 seconds, usually because of a
  big backlog (a new or reset database). Run a few syncs locally (see above).
- **curl exit 6, "Could not resolve host":** `SYNC_URL` is wrong, or the Vercel
  project was renamed or removed.

The dashboard also shows the last sync error, saved in `sync_state.last_error`.

To pause syncing (e.g. while the database is down), use Actions → **Sync
Last.fm** → ⋯ → Disable workflow, and Enable it again later.

## Layout

- `src/lib/sync.ts`: fetches Last.fm pages into `plays`, looking back 24 hours
  for late phone scrobbles, then runs cleanup, lookups and covers.
- `src/lib/lastfm.ts`: Last.fm API (recent tracks, now playing, track info).
- `src/lib/cleanup.ts` + `src/lib/clean-history.ts`: name cleanup rules
  (remix / sped up / cover detection, "maybe not music") and re-cleaning older
  plays when the rules change.
- `src/lib/lookups.ts` + `src/lib/musicbrainz.ts`: track lengths, albums and
  Latin artist names from Last.fm and MusicBrainz, cached in `lookup_cache`.
- `src/lib/covers.ts`: artist photos (Deezer) and missing track covers (iTunes).
- `src/lib/db.ts`: the Neon connection: `query()` for SQL, `rpc()` for database
  functions.
- `src/lib/data.ts`: every read the pages make (charts, top lists, recent plays).
- `src/app/actions.ts`: Server Actions: login, Sync now, block, fix names,
  keep, merge.
- `src/app/api/sync/route.ts`: the endpoint the hourly GitHub Action calls.
- `db/schema.sql`: tables, the `visible_plays` view (not blocked, not
  duplicate), and the chart functions (all in Asia/Jakarta time).
- `src/proxy.ts` + `src/lib/auth.ts`: single-password login. Every data read and
  Server Action checks the session again.
- `.github/workflows/sync.yml`: hourly sync. `heartbeat.yml`: monthly commit
  that keeps the schedule alive.
