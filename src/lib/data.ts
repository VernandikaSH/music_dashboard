import "server-only";
import { requireLogin } from "./auth";
import { labeled, query, rpc as callFunction } from "./db";
import { getNowPlaying as fetchNowPlaying, type NowPlaying } from "./listenbrainz";
import type { VersionType } from "./cleanup";
import type { Bucket, DateRange } from "./range";

// Every read checks the session itself (data access layer), not only proxy.ts.

export type TopArtist = { artist_key: string; artist: string; image_url: string | null; plays: number };
export type TopTrack = {
  track_key: string;
  base_track_key: string; // the song with all its versions; links to the track page
  artist_key: string;
  artist: string;
  title: string;
  image_url: string | null;
  plays: number;
};
export type TopAlbum = { artist_key: string; artist: string; album: string; image_url: string | null; plays: number };
export type Paged<T> = { rows: T[]; total: number };

export type RecentPlay = {
  id: number;
  played_at: string;
  artist_raw: string;
  title_raw: string;
  artist_clean: string;
  title_clean: string;
  title_note: string | null; // "Cover by X", "feat. Y": typed into a track fix
  album_raw: string;
  image_url: string | null;
  artist_key: string;
  track_key: string;
  is_blocked: boolean;
  is_duplicate: boolean;
};

export type Alias = {
  kind: "artist" | "track";
  from_key: string;
  to_artist: string;
  to_title: string | null;
  created_at: string;
};

export type FixTarget = {
  artist: string;
  title: string | null;
  plays: number;
  rawNames: string[]; // distinct "artist – title" (or artist) as received
};

export type ReviewTrack = {
  track_key: string;
  artist_key: string;
  artist: string;
  title: string;
  raw_name: string; // "artist – title" as received
  by_title: boolean; // flagged by title words, else not found by the lookup
  plays: number;
  last_played: string;
};
export type KeptTrack = { track_key: string; label: string; created_at: string };

// Estimated listening time, in seconds. guessed_seconds is the part from plays
// whose track length is unknown (counted as 3:30 each).
export type EstTime = { est_seconds: number; guessed_seconds: number };

export type TrackSummary = EstTime & {
  artist_key: string;
  artist: string;
  title: string;
  album: string | null;
  image_url: string | null;
  duration_s: number | null;
  plays: number;
  first_played: string;
  last_played: string;
};

export type TrackVersion = {
  track_key: string;
  version_type: VersionType;
  title: string;
  example: string; // most common "artist – title" as received
  plays: number;
};

export type MergeKind = "artist" | "track";
export type SearchEntry = { key: string; artist_key: string; artist: string; title: string | null; plays: number };
export type MergeSuggestion = {
  kind: MergeKind;
  from_key: string;
  from_artist: string;
  from_title: string | null;
  from_plays: number;
  to_key: string;
  to_artist: string;
  to_title: string | null;
  to_plays: number;
};

export type BlockKind = "artist" | "track" | "channel";
export type BlockEntry = { kind: BlockKind; value: string; label: string; created_at: string };

export type SyncState = {
  last_played_at: string | null;
  last_run_at: string | null;
  last_error: string | null;
  last_inserted: number | null;
};

function rangeArgs(range: DateRange) {
  return { p_from: range.from?.toISOString() ?? null, p_to: range.to.toISOString() };
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T[]> {
  await requireLogin();
  return labeled(fn, callFunction<T>(fn, args));
}

async function select<T>(label: string, text: string, params: unknown[] = []): Promise<T[]> {
  await requireLogin();
  return labeled(label, query<T>(text, params));
}

function paged<T extends { total_count: number }>(rows: T[]): Paged<Omit<T, "total_count">> {
  return {
    total: rows[0] ? Number(rows[0].total_count) : 0,
    rows: rows.map(({ total_count: _, ...rest }) => rest),
  };
}

export async function getSummary(range: DateRange) {
  const [row] = await rpc<{ plays: number; artists: number; tracks: number } & EstTime>(
    "range_summary",
    rangeArgs(range),
  );
  return row ?? { plays: 0, artists: 0, tracks: 0, est_seconds: 0, guessed_seconds: 0 };
}

export async function getTopArtists(range: DateRange, limit: number, offset = 0) {
  return paged(
    await rpc<TopArtist & { total_count: number }>("top_artists", {
      ...rangeArgs(range),
      p_limit: limit,
      p_offset: offset,
    }),
  );
}

// mergeRemixes: count remixes and sped up / slowed edits as the original song.
export async function getTopTracks(
  range: DateRange,
  limit: number,
  offset = 0,
  { artistKey, mergeRemixes = false }: { artistKey?: string; mergeRemixes?: boolean } = {},
) {
  return paged(
    await rpc<TopTrack & { total_count: number }>("top_tracks", {
      ...rangeArgs(range),
      p_limit: limit,
      p_offset: offset,
      p_artist_key: artistKey ?? null,
      p_merge_remixes: mergeRemixes,
    }),
  );
}

export async function getTopAlbums(range: DateRange, limit: number, offset = 0) {
  return paged(
    await rpc<TopAlbum & { total_count: number }>("top_albums", {
      ...rangeArgs(range),
      p_limit: limit,
      p_offset: offset,
    }),
  );
}

// trackKey is a base_track_key: the song with all its versions.
export async function getPlaysOverTime(
  range: DateRange,
  bucket: Bucket,
  { artistKey, trackKey }: { artistKey?: string; trackKey?: string } = {},
) {
  return rpc<{ bucket: string; plays: number }>("plays_over_time", {
    ...rangeArgs(range),
    p_bucket: bucket,
    p_artist_key: artistKey ?? null,
    p_track_key: trackKey ?? null,
  });
}

export async function getArtistSummary(artistKey: string) {
  const [row] = await rpc<
    EstTime & {
      artist: string;
      plays: number;
      tracks: number;
      first_played: string;
      last_played: string;
    }
  >("artist_summary", { p_artist_key: artistKey });
  return row ?? null;
}

export async function getTrackSummary(trackKey: string) {
  const [row] = await rpc<TrackSummary>("track_summary", { p_track_key: trackKey });
  return row ?? null;
}

export async function getTrackVersions(trackKey: string, range: DateRange) {
  return rpc<TrackVersion>("track_versions", { p_track_key: trackKey, ...rangeArgs(range) });
}

export async function searchEntries(kind: MergeKind, query: string, limit: number) {
  return rpc<SearchEntry>("search_entries", { p_kind: kind, p_query: query, p_limit: limit });
}

export type SongResult = {
  track_key: string;
  base_track_key: string;
  artist_key: string;
  artist: string;
  title: string;
  image_url: string | null;
  plays: number;
  hidden: boolean;
};
export type ArtistResult = { artist_key: string; artist: string; image_url: string | null; plays: number };

// Every word must appear somewhere in the artist or title, as shown or as
// received, so "stray kids s-class" and "s-class stray" both find the song.
function searchWords(q: string): string[] {
  return q
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
    .map((w) => `%${w.replace(/[\\%_]/g, "\\$&")}%`);
}

// Hidden songs are included (and flagged) so they can be found and unhidden;
// duplicate plays never count.
export async function searchSongs(q: string, limit: number): Promise<SongResult[]> {
  const words = searchWords(q);
  if (words.length === 0) return [];
  return select<SongResult>(
    "song search",
    `select
       v.track_key,
       mode() within group (order by v.base_track_key) as base_track_key,
       mode() within group (order by v.artist_key) as artist_key,
       mode() within group (order by v.artist_clean) as artist,
       mode() within group (order by v.title_clean) as title,
       mode() within group (order by v.cover_url) filter (where v.cover_url is not null) as image_url,
       count(*) as plays,
       bool_and(v.is_blocked) as hidden
     from plays_with_status v
     where not v.is_duplicate
     group by v.track_key
     having bool_or((
       select bool_and(concat_ws(' ', v.artist_clean, v.title_clean, v.title_note, v.artist_raw, v.title_raw) ilike w)
       from unnest($1::text[]) as w
     ))
     order by hidden, plays desc
     limit $2`,
    [words, limit],
  );
}

export async function searchArtists(q: string, limit: number): Promise<ArtistResult[]> {
  const words = searchWords(q);
  if (words.length === 0) return [];
  return select<ArtistResult>(
    "artist search",
    `select
       v.artist_key,
       mode() within group (order by v.artist_clean) as artist,
       mode() within group (order by v.artist_image_url) filter (where v.artist_image_url is not null) as image_url,
       count(*) as plays
     from visible_plays v
     group by v.artist_key
     having bool_or((
       select bool_and(concat_ws(' ', v.artist_clean, v.artist_raw) ilike w)
       from unnest($1::text[]) as w
     ))
     order by plays desc
     limit $2`,
    [words, limit],
  );
}

export async function getMergeSuggestions(limit: number) {
  return rpc<MergeSuggestion>("merge_suggestions", { p_limit: limit });
}

export async function getRecentPlays(limit: number, offset = 0): Promise<Paged<RecentPlay>> {
  const [rows, [count]] = await Promise.all([
    select<RecentPlay>(
      "recent plays",
      `select id, played_at, artist_raw, title_raw, artist_clean, title_clean, title_note, album_raw,
              cover_url as image_url, artist_key, track_key, is_blocked, is_duplicate
       from plays_with_status
       order by played_at desc
       limit $1 offset $2`,
      [limit, offset],
    ),
    select<{ total: number }>("recent plays", "select count(*) as total from plays"),
  ]);
  return { rows, total: count?.total ?? 0 };
}

export async function getBlocklist(): Promise<BlockEntry[]> {
  return select<BlockEntry>(
    "blocklist",
    "select kind, value, label, created_at from blocklist order by created_at desc",
  );
}

export async function getBlockedValues(): Promise<Set<string>> {
  const entries = await getBlocklist();
  return new Set(entries.map((e) => `${e.kind}:${e.value}`));
}

export async function getAliases(): Promise<Alias[]> {
  return select<Alias>(
    "aliases",
    "select kind, from_key, to_artist, to_title, created_at from aliases order by created_at desc",
  );
}

export async function getReviewQueue(limit: number, offset = 0) {
  return paged(
    await rpc<ReviewTrack & { total_count: number }>("tracks_to_review", { p_limit: limit, p_offset: offset }),
  );
}

export async function getKeptTracks(): Promise<KeptTrack[]> {
  return select<KeptTrack>(
    "kept tracks",
    "select track_key, label, created_at from kept_tracks order by created_at desc",
  );
}

// What the fix page shows: the current name and every raw spelling behind it.
export async function getFixTarget(kind: "artist" | "track", key: string): Promise<FixTarget | null> {
  const column = kind === "artist" ? "artist_key" : "track_key";
  const data = await select<{
    artist_raw: string;
    title_raw: string;
    artist_clean: string;
    title_clean: string;
    title_note: string | null;
  }>(
    "fix target",
    `select artist_raw, title_raw, artist_clean, title_clean, title_note from plays where ${column} = $1 limit 5000`,
    [key],
  );
  if (data.length === 0) return null;

  const counts = new Map<string, number>();
  const raw = new Set<string>();
  for (const p of data) {
    // A label from an earlier fix goes back into the title, so saving again keeps it.
    const title = p.title_note ? `${p.title_clean} (${p.title_note})` : p.title_clean;
    const name = kind === "artist" ? p.artist_clean : `${p.artist_clean}\u0000${title}`;
    counts.set(name, (counts.get(name) ?? 0) + 1);
    raw.add(kind === "artist" ? p.artist_raw : `${p.artist_raw} – ${p.title_raw}`);
  }
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const [artist, title] = top.split("\u0000");
  return { artist, title: kind === "track" ? title : null, plays: data.length, rawNames: [...raw].sort() };
}

export async function getArtistNames(): Promise<string[]> {
  const rows = await rpc<{ artist: string }>("top_artists", {
    p_from: null,
    p_to: "infinity",
    p_limit: 1000,
    p_offset: 0,
  });
  return rows.map((r) => r.artist);
}

// ---------------------------------------------------------------------------
// Recap
// ---------------------------------------------------------------------------

export type RecapSong = {
  base_track_key: string;
  artist_key: string;
  artist: string;
  title: string;
  album: string | null;
  image_url: string | null;
  plays: number;
};
// An artist with their most-played song of the period.
export type RecapArtist = {
  artist_key: string;
  artist: string;
  image_url: string | null;
  plays: number;
  song: RecapSong | null;
};

// What recap_stats returns (db/schema.sql). Each "song" is the one that fits
// that slide: the album's top song, the most-played at the peak hour, etc.
type RecapStatsRow = {
  plays: number;
  artists: number;
  tracks: number;
  est_seconds: number;
  history_start: string | null;
  songs: RecapSong[]; // top 15
  top_artists: (RecapArtist & { songs: number })[];
  top_album: { artist: string; album: string; image_url: string | null; plays: number; song: RecapSong | null } | null;
  hours: number[]; // plays per hour of day, 0–23, WIB
  peak_hour: { hour: number; plays: number; songs: (RecapSong & { hour_plays: number })[] } | null; // top 5 at that hour
  busiest_day: { day: string; plays: number; songs: (RecapSong & { day_plays: number })[] } | null; // top 5 that day
  obsession: (RecapSong & { week: string; week_plays: number }) | null;
  new_artist_count: number;
  top_new_artist: RecapArtist | null;
  genre_tagged_plays: number;
  top_genres: { genre: string; plays: number; artists: number; songs: RecapSong[] }[]; // songs: the genre's top 5
};

export type RecapStats = RecapStatsRow & { top_tracks: RecapSong[] }; // top 5

export async function getRecapStats(from: Date, to: Date): Promise<RecapStats> {
  const [row] = await rpc<{ recap_stats: RecapStatsRow }>("recap_stats", {
    p_from: from.toISOString(),
    p_to: to.toISOString(),
  });
  return { ...row.recap_stats, top_tracks: row.recap_stats.songs.slice(0, 5) };
}

export async function getRecapMonths() {
  return rpc<{ month: string; plays: number; artists: number; top_artist: string | null; image_url: string | null }>(
    "recap_months",
    {},
  );
}

export async function getSyncState(): Promise<SyncState> {
  const [state] = await select<SyncState>(
    "sync_state",
    "select last_played_at, last_run_at, last_error, last_inserted from sync_state where id = 1",
  );
  if (!state) throw new Error("sync_state: no row. Run db/schema.sql first.");
  return state;
}

// Live from ListenBrainz on each page load. A failure here should never break the
// page, so it reports "nothing playing" instead.
export async function getNowPlaying(): Promise<NowPlaying | null> {
  await requireLogin();
  try {
    return await fetchNowPlaying();
  } catch {
    return null;
  }
}
