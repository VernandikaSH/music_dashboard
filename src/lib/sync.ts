import "server-only";
import { labeled, query, rpc } from "./db";
import { fillMissingCovers } from "./covers";
import { getListensPage } from "./listenbrainz";
import { cleanHistory, cleanupColumns } from "./clean-history";
import { runGenreLookups, runLookups } from "./lookups";

// Phone scrobbles can arrive hours late with their original play time, and
// ListenBrainz matches listens to MusicBrainz a little after they arrive, so
// every sync looks back this far before the newest saved play.
// 48 hours: in December 2026 ListenBrainz took up to 2 hours to store a listen.
const LOOKBACK_S = 48 * 60 * 60;

// Time for MusicBrainz lookups per sync, leaving room in the 60 s route limit
// for saving plays and covers. Backlogs catch up over a few runs.
const LOOKUP_BUDGET_MS = 15_000;
// Artist genres (MusicBrainz tags) for the recap. Usually only new artists.
const GENRE_BUDGET_MS = 8_000;

export type SyncResult = {
  inserted: number;
  pages: number;
  covers: number;
  cleaned: number;
  lookups: number;
  genres: number;
};

// New plays from a jsonb array. Keys and cleaned names are filled in by the
// plays_set_keys trigger. A play already saved is left alone, except that it
// gets its MusicBrainz match (and the cover that came with it) once
// ListenBrainz has one. Returns one row per play inserted or updated.
const INSERT_PLAYS = `
  insert into plays (played_at, artist_raw, title_raw, album_raw, image_url, source,
                     recording_mbid, artist_mbids,
                     artist_auto, title_auto, version_type, maybe_not_music, artist_unknown, cleanup_version)
  select played_at, artist_raw, title_raw, album_raw, image_url, source,
         recording_mbid, artist_mbids,
         artist_auto, title_auto, version_type, maybe_not_music, artist_unknown, cleanup_version
  from jsonb_to_recordset($1::jsonb) as r(
    played_at timestamptz, artist_raw text, title_raw text, album_raw text, image_url text, source text,
    recording_mbid text, artist_mbids text[],
    artist_auto text, title_auto text, version_type text, maybe_not_music boolean, artist_unknown boolean,
    cleanup_version integer
  )
  on conflict (source, played_at, artist_raw, title_raw) do update
    set recording_mbid = excluded.recording_mbid,
        artist_mbids = excluded.artist_mbids,
        image_url = coalesce(plays.image_url, excluded.image_url)
    where plays.recording_mbid is null and excluded.recording_mbid is not null
  returning (xmax = 0) as inserted`;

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
  let pages = 0;
  // Pages go back in time: each asks for listens played before the oldest
  // one on the previous page, until a page reaches `from` or runs out.
  let before: number | undefined;

  try {
    for (;;) {
      const result = await getListensPage(before);
      pages++;

      if (result.listens.length > 0) {
        // Keys and cleaned names are filled in by the plays_set_keys trigger
        // from the cleanup columns, with manual fixes (aliases) on top.
        const rows = result.listens.map((l) => ({
          played_at: l.playedAt.toISOString(),
          artist_raw: l.artist,
          title_raw: l.title,
          album_raw: l.album,
          image_url: l.imageUrl,
          source: "listenbrainz",
          recording_mbid: l.recordingMbid,
          artist_mbids: l.artistMbids.length ? l.artistMbids : null,
          ...cleanupColumns({ artist: l.artist, title: l.title, album: l.album }),
        }));
        const saved = await labeled(
          "Saving plays",
          query<{ inserted: boolean }>(INSERT_PLAYS, [JSON.stringify(rows)]),
        );
        const added = saved.filter((r) => r.inserted).length;
        inserted += added;

        if (added < rows.length) {
          await labeled("Saving covers", rpc("fill_images", { p_rows: rows }));
        }

        for (const l of result.listens) {
          if (!newest || l.playedAt > newest) newest = l.playedAt;
        }
      }

      if (!result.full || result.oldest === null) break;
      if (from !== undefined && result.oldest < from) break;
      // Guard against a page that doesn't move back in time.
      if (before !== undefined && result.oldest >= before) break;
      before = result.oldest;
    }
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

  return { inserted, pages, covers, cleaned, lookups, genres };
}
