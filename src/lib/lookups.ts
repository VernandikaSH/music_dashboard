import "server-only";
import { labeled, query, rpc } from "./db";
import { genresFromTags, MUSICBRAINZ_MIN_COUNT, withCountryGenre } from "./genres";
import { findLatinArtistName, findRecording, getArtistInfo, getRecording } from "./musicbrainz";

// Canonical lookup. Results are cached in lookup_cache under the names after
// cleanup ("artist:<key>", "track:<key>"), so each one is looked up once. The
// plays_set_keys trigger applies them; manual fixes still win.
//
// Artists are looked up on their own, not per track: the same artist always
// gets the same name, so their songs never split across two spellings.

// Lookups go to MusicBrainz, which allows 1 request per second (musicbrainz.ts
// waits between requests). Before 2026-12 tracks were looked up on Last.fm
// first; those results stay cached with source "lastfm".
const BATCH = 50;

const CJK = /[ᄀ-ᇿ぀-ヿ㄰-㆏㐀-䶿一-鿿가-힯]/;
const LATIN = /[A-Za-z]/;

export type ArtistLookup = { name: string | null; recognized: boolean };
export type TrackLookup = {
  recognized: boolean; // on MusicBrainz (or, before 2026-12, on Last.fm with enough listeners)
  duration_s: number | null;
  album: string | null;
  source: "lastfm" | "musicbrainz" | null;
};

// Only Hangul/kana-only names are renamed: MusicBrainz knows "뉴진스" is
// NewJeans. Last.fm's artist autocorrect is not used: it mostly just recases
// ("KISS OF LIFE" → "Kiss of Life") and its real corrections can be names
// nobody uses ("TAEYANG" → "Yoo Tae Yang").
export async function lookUpArtist(artist: string, titles: string[]): Promise<ArtistLookup> {
  if (!CJK.test(artist) || LATIN.test(artist)) return { name: null, recognized: true };
  const name = await findLatinArtistName(artist, titles);
  return { name, recognized: name !== null };
}

// A track ListenBrainz matched (recordingMbid) is known; MusicBrainz gives
// its length. Otherwise it is searched for by artist and title.
export async function lookUpTrack(artist: string, title: string, recordingMbid?: string | null): Promise<TrackLookup> {
  const result: TrackLookup = { recognized: false, duration_s: null, album: null, source: null };
  const byId = recordingMbid ? await getRecording(recordingMbid) : null;
  if (recordingMbid) {
    // Matched even if MusicBrainz has since merged the MBID away.
    result.recognized = true;
    result.source = "musicbrainz";
    result.duration_s = byId?.durationS ?? null;
  }
  if (!byId || result.duration_s === null) {
    const rec = await findRecording(artist, title);
    if (rec) {
      result.recognized = true;
      result.source = "musicbrainz";
      result.duration_s ??= rec.durationS;
    }
  }
  return result;
}

async function save(rows: { raw_key: string; result: unknown }[]) {
  if (rows.length === 0) return;
  await labeled("Saving lookups", rpc("save_lookups", { p_rows: rows }));
}

// Genres for artists that have none yet (src/lib/genres.ts), most-played
// first, within `budgetMs`. Artists with no genre found are saved with none,
// so they aren't asked again for 90 days.
//
// Genres found on Last.fm before 2026-12 are kept as they are: its tags were
// richer than MusicBrainz's. Only artists without them go to MusicBrainz, by
// the MBID ListenBrainz matched when there is one, else by name.
export async function runGenreLookups(budgetMs: number): Promise<number> {
  const deadline = Date.now() + budgetMs;
  const artists = await labeled(
    "artists_needing_genres",
    rpc<{ artist_key: string; artist: string }>("artists_needing_genres", { p_limit: BATCH }),
  );
  if (artists.length === 0) return 0;
  const keys = artists.map((a) => a.artist_key);

  const [existing, mbids, titles] = await labeled(
    "Reading artist genres",
    Promise.all([
      query<{ artist_key: string; genres: string[] }>(
        "select artist_key, genres from artist_genres where artist_key = any($1) and cardinality(genres) > 0",
        [keys],
      ),
      // The artist's most common MBID; for a collab, its first credited artist.
      query<{ artist_key: string; mbid: string }>(
        `select distinct on (artist_key) artist_key, artist_mbids[1] as mbid
         from plays where artist_key = any($1) and artist_mbids[1] is not null
         group by artist_key, artist_mbids[1] order by artist_key, count(*) desc`,
        [keys],
      ),
      query<{ artist_key: string; titles: string[] }>(
        `select artist_key, (array_agg(title_clean order by n desc))[1:2] as titles
         from (select artist_key, title_clean, count(*) as n from visible_plays
               where artist_key = any($1) group by 1, 2) t
         group by artist_key`,
        [keys],
      ),
    ]),
  );
  const kept = new Map(existing.map((r) => [r.artist_key, r.genres]));
  const mbidOf = new Map(mbids.map((r) => [r.artist_key, r.mbid]));
  const titlesOf = new Map(titles.map((r) => [r.artist_key, r.titles]));

  const rows: { artist_key: string; genres: string[] }[] = [];
  for (const a of artists) {
    const old = kept.get(a.artist_key);
    if (old) {
      rows.push({ artist_key: a.artist_key, genres: old }); // just marks it checked
      continue;
    }
    if (Date.now() > deadline) continue;
    try {
      const mbid = mbidOf.get(a.artist_key);
      const info = await getArtistInfo(
        mbid ? { mbid } : { name: a.artist, titles: titlesOf.get(a.artist_key) ?? [] },
      );
      const genres = info ? withCountryGenre(genresFromTags(info.tags, MUSICBRAINZ_MIN_COUNT), info.country) : [];
      rows.push({ artist_key: a.artist_key, genres });
    } catch {
      continue; // retried next sync
    }
  }
  if (rows.length > 0) await labeled("Saving genres", rpc("save_genres", { p_rows: rows }));
  return rows.length;
}

export type LookupResult = { artists: number; tracks: number };

// Looks up as much as fits in `budgetMs`, most-played first; the rest waits
// for the next sync. A failed lookup is skipped and retried next time.
export async function runLookups(budgetMs: number): Promise<LookupResult> {
  const deadline = Date.now() + budgetMs;
  const done = { artists: 0, tracks: 0 };

  // Artists first: a corrected artist name changes the track lookup keys.
  const artists = await labeled(
    "artists_needing_lookup",
    rpc<{ lookup_key: string; artist: string; titles: string[] | null }>("artists_needing_lookup", { p_limit: BATCH }),
  );
  const artistRows = [];
  for (const a of artists) {
    if (Date.now() > deadline) break;
    try {
      artistRows.push({ raw_key: `artist:${a.lookup_key}`, result: await lookUpArtist(a.artist, a.titles ?? []) });
    } catch {
      continue;
    }
  }
  await save(artistRows);
  done.artists = artistRows.length;

  const tracks = await labeled(
    "tracks_needing_lookup",
    rpc<{ lookup_key: string; artist: string; title: string }>("tracks_needing_lookup", { p_limit: BATCH }),
  );
  const trackKeys = tracks.map((t) => t.lookup_key);
  const [mbids, previous] = await labeled(
    "Reading track matches",
    Promise.all([
      query<{ key: string; mbid: string }>(
        `select distinct on (lookup_track_key) lookup_track_key as key, recording_mbid as mbid
         from plays where lookup_track_key = any($1) and recording_mbid is not null
         group by 1, 2 order by 1, count(*) desc`,
        [trackKeys],
      ),
      query<{ raw_key: string; result: TrackLookup }>(
        "select raw_key, result from lookup_cache where raw_key = any($1)",
        [trackKeys.map((k) => `track:${k}`)],
      ),
    ]),
  );
  const mbidOf = new Map(mbids.map((r) => [r.key, r.mbid]));
  const before = new Map(previous.map((r) => [r.raw_key, r.result]));

  const trackRows = [];
  for (const t of tracks) {
    if (Date.now() > deadline) break;
    const raw_key = `track:${t.lookup_key}`;
    try {
      const result = await lookUpTrack(t.artist, t.title, mbidOf.get(t.lookup_key));
      // A retry (no length yet, or not found) never undoes an earlier
      // match, such as one Last.fm made before 2026-12.
      const old = before.get(raw_key);
      if (old?.recognized && !result.recognized) {
        result.recognized = true;
        result.source = old.source;
      }
      result.duration_s ??= old?.duration_s ?? null;
      result.album ??= old?.album ?? null;
      trackRows.push({ raw_key, result });
    } catch {
      continue;
    }
  }
  await save(trackRows);
  done.tracks = trackRows.length;

  return done;
}
