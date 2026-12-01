import "server-only";
import { labeled, query, rpc } from "./db";
import { CLEANUP_VERSION, normalize, type RawPlay } from "./cleanup";

const BATCH_SIZE = 1000;
// Keeps one sync well inside the route's time limit; the rest waits for the next run.
const MAX_BATCHES = 20;

// The plays columns set by cleanup. The plays_set_keys trigger builds the
// keys from them and applies manual fixes on top.
export function cleanupColumns(play: RawPlay) {
  const c = normalize(play);
  return {
    artist_auto: c.artist,
    title_auto: c.title,
    version_type: c.versionType,
    maybe_not_music: c.maybeNotMusic,
    artist_unknown: c.artistUnknown,
    cleanup_version: CLEANUP_VERSION,
  };
}

// Cleans plays saved before cleanup existed, or by older rules
// (CLEANUP_VERSION bumped), then refreshes duplicate flags and per-track
// albums and lengths.
export async function cleanHistory(): Promise<number> {
  let cleaned = 0;

  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const data = await labeled(
      "Reading plays to clean",
      query<{ id: number; artist_raw: string; title_raw: string; album_raw: string; channel_raw: string | null }>(
        `select id, artist_raw, title_raw, album_raw, channel_raw from plays
         where cleanup_version < $1 order by id limit $2`,
        [CLEANUP_VERSION, BATCH_SIZE],
      ),
    );
    if (data.length === 0) break;

    const rows = data.map((p) => ({
      id: p.id,
      ...cleanupColumns({ artist: p.artist_raw, title: p.title_raw, album: p.album_raw, channel: p.channel_raw }),
    }));
    await labeled("Saving cleanup", rpc("apply_cleanup", { p_rows: rows }));
    cleaned += rows.length;
    if (data.length < BATCH_SIZE) break;
  }

  await labeled("Marking duplicates", rpc("mark_duplicates"));
  // New and re-cleaned plays can change a track's borrowed album and length.
  await labeled("Refreshing tracks", rpc("refresh_tracks"));
  return cleaned;
}
