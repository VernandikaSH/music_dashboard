import "server-only";
import { labeled, query, rpc } from "./db";
import { fillMissingCovers } from "./covers";
import { getRecentTracksPage } from "./lastfm";
import { cleanHistory, cleanupColumns } from "./clean-history";
import { runGenreLookups, runLookups } from "./lookups";

// Phone scrobbles can reach Last.fm hours late with their original play time,
// so every sync looks back this far before the newest saved play.
const LOOKBACK_S = 24 * 60 * 60;
// Last.fm allows about 5 requests per second.
const PAGE_DELAY_MS = 250;

// Time for Last.fm / MusicBrainz lookups per sync, leaving room in the 60 s
// route limit for saving plays and covers. Backlogs catch up over a few runs.
const LOOKUP_BUDGET_MS = 15_000;
// Artist genres (Last.fm tags) for the recap. Usually only new artists.
const GENRE_BUDGET_MS = 8_000;

export type SyncResult = {
  inserted: number;
  pages: number;
  covers: number;
  cleaned: number;
  lookups: number;
  genres: number;
};

// New plays from a jsonb array; ones already saved are skipped. Keys and
// cleaned names are filled in by the plays_set_keys trigger.
const INSERT_PLAYS = `
  insert into plays (played_at, artist_raw, title_raw, album_raw, image_url, source,
                     artist_auto, title_auto, version_type, maybe_not_music, artist_unknown, cleanup_version)
  select played_at, artist_raw, title_raw, album_raw, image_url, source,
         artist_auto, title_auto, version_type, maybe_not_music, artist_unknown, cleanup_version
  from jsonb_to_recordset($1::jsonb) as r(
    played_at timestamptz, artist_raw text, title_raw text, album_raw text, image_url text, source text,
    artist_auto text, title_auto text, version_type text, maybe_not_music boolean, artist_unknown boolean,
    cleanup_version integer
  )
  on conflict (source, played_at, artist_raw, title_raw) do nothing
  returning id`;

async function recordError(message: string) {
  await query("update sync_state set last_run_at = now(), last_error = $1 where id = 1", [message]);
}

export async function runSync(): Promise<SyncResult> {
  const [state] = await labeled(
    "Reading sync_state",
    query<{ last_played_at: string | null; artwork_backfilled: boolean }>(
      "select last_played_at, artwork_backfilled from sync_state where id = 1",
    ),
  );
  if (!state) throw new Error("Reading sync_state: no row. Run db/schema.sql first.");

  const lastPlayedAt = state.last_played_at ? new Date(state.last_played_at) : null;
  // Until covers have been fetched once for older plays, re-read the whole
  // history; existing plays are skipped and only get their cover filled in.
  const from =
    lastPlayedAt && state.artwork_backfilled
      ? Math.floor(lastPlayedAt.getTime() / 1000) - LOOKBACK_S
      : undefined;

  let inserted = 0;
  let newest = lastPlayedAt;
  let page = 1;
  let totalPages = 1;

  try {
    do {
      if (page > 1) await new Promise((r) => setTimeout(r, PAGE_DELAY_MS));
      const result = await getRecentTracksPage(page, from);
      totalPages = result.totalPages;

      if (result.scrobbles.length > 0) {
        // Keys and cleaned names are filled in by the plays_set_keys trigger
        // from the cleanup columns, with manual fixes (aliases) on top.
        const rows = result.scrobbles.map((s) => ({
          played_at: s.playedAt.toISOString(),
          artist_raw: s.artist,
          title_raw: s.title,
          album_raw: s.album,
          image_url: s.imageUrl,
          source: "lastfm",
          ...cleanupColumns({ artist: s.artist, title: s.title, album: s.album }),
        }));
        const saved = await labeled("Saving plays", query(INSERT_PLAYS, [JSON.stringify(rows)]));
        inserted += saved.length;

        if (saved.length < rows.length) {
          await labeled("Saving covers", rpc("fill_images", { p_rows: rows }));
        }

        for (const s of result.scrobbles) {
          if (!newest || s.playedAt > newest) newest = s.playedAt;
        }
      }
      page++;
    } while (page <= totalPages);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // last_played_at is left alone so the next run retries the same window.
    await recordError(message).catch(() => {});
    throw err;
  }

  // Only advance last_played_at once every page is saved. Pages come newest
  // first, so a run that stopped halfway would otherwise skip older plays.
  await labeled(
    "Updating sync_state",
    query(
      `update sync_state
       set last_played_at = $1, last_run_at = now(), last_error = null, last_inserted = $2, artwork_backfilled = true
       where id = 1`,
      [newest?.toISOString() ?? null, inserted],
    ),
  );

  // Old plays (or ones cleaned by older rules) are redone here; new plays
  // were cleaned on insert. Also refreshes duplicate flags for the new plays.
  const cleaned = await cleanHistory();

  // Like covers, lookups must not fail the sync; what's left is retried next run.
  let lookups = 0;
  try {
    const found = await runLookups(LOOKUP_BUDGET_MS);
    lookups = found.artists + found.tracks;
  } catch {
    // retried on the next sync
  }

  // Covers are a nice-to-have: a failed lookup must not fail the sync.
  let covers = 0;
  try {
    const found = await fillMissingCovers();
    covers = found.tracks + found.artists;
  } catch {
    // retried on the next sync
  }

  // Genres only feed the recap; like covers, they never fail the sync.
  let genres = 0;
  try {
    genres = await runGenreLookups(GENRE_BUDGET_MS);
  } catch {
    // retried on the next sync
  }

  return { inserted, pages: totalPages, covers, cleaned, lookups, genres };
}
