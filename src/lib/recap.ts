import type { RecapSong, RecapStats } from "./data";
import { wibDayStart } from "./time";

// Recap periods are calendar months in Asia/Jakarta time, written "YYYY-MM".
export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// "2026-11" -> "November 2026"
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

// Start of the month and start of the next one (exclusive), both WIB.
export function monthRange(month: string): { from: Date; to: Date } {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { from: wibDayStart(`${month}-01`), to: wibDayStart(`${next}-01`) };
}

// ---------------------------------------------------------------------------
// Slides and their songs
// ---------------------------------------------------------------------------

export const SLIDE_IDS = [
  "intro",
  "top-artist",
  "top-artists",
  "top-songs",
  "top-album",
  "genres",
  "clock",
  "big-day",
  "new-artists",
  "summary",
] as const;
export type SlideId = (typeof SLIDE_IDS)[number];

// "On repeat" needs a few plays in one week to mean anything.
export const MIN_OBSESSION_PLAYS = 3;
// The genre slide waits until most plays' artists have genres looked up.
const MIN_GENRE_COVERAGE = 0.5;

export function obsessionOf(stats: RecapStats) {
  return stats.obsession && stats.obsession.week_plays >= MIN_OBSESSION_PLAYS ? stats.obsession : null;
}

// Which slides this month has, in order. Slides without data are skipped.
export function visibleSlides(stats: RecapStats, month: string): SlideId[] {
  const show: Record<SlideId, boolean> = {
    intro: true,
    "top-artist": stats.top_artists.length > 0,
    "top-artists": stats.top_artists.length > 1,
    "top-songs": stats.top_tracks.length > 0,
    "top-album": stats.top_album !== null,
    genres: stats.top_genres.length > 0 && stats.genre_tagged_plays >= stats.plays * MIN_GENRE_COVERAGE,
    clock: stats.plays >= 10 && stats.peak_hour !== null,
    "big-day": stats.busiest_day !== null,
    // The first month of history has only "new" artists, so it says nothing.
    "new-artists":
      stats.new_artist_count > 0 &&
      stats.history_start !== null &&
      new Date(stats.history_start) < monthRange(month).from,
    summary: true,
  };
  return SLIDE_IDS.filter((id) => show[id]);
}

// The songs that fit each slide, best first. Artist slides fall back to the
// artist's other songs in the month's top 15.
function fittingSongs(id: SlideId, stats: RecapStats): (RecapSong | null | undefined)[] {
  const byArtist = (artistKey: string | undefined) =>
    artistKey ? stats.songs.filter((s) => s.artist_key === artistKey) : [];
  switch (id) {
    case "intro":
      return [...stats.top_tracks].reverse(); // build up from #5
    case "top-artist":
      return [stats.top_artists[0]?.song, ...byArtist(stats.top_artists[0]?.artist_key)];
    case "top-artists":
      return [stats.top_artists[1]?.song, ...byArtist(stats.top_artists[1]?.artist_key)];
    case "top-songs":
      return [stats.top_tracks[0]];
    case "top-album":
      return [stats.top_album?.song];
    case "genres":
      return stats.top_genres.flatMap((g) => g.songs); // #1 genre first
    case "clock":
      return stats.peak_hour?.songs ?? [];
    case "big-day":
      return [...(stats.busiest_day?.songs ?? []), obsessionOf(stats)];
    case "new-artists":
      return [stats.top_new_artist?.song, ...byArtist(stats.top_new_artist?.artist_key)];
    case "summary":
      return [stats.top_tracks[0]];
  }
}

// Tiebreak when two slides with as many options want the same song: the #1
// song belongs to "top songs", an artist's best song to the artist slides.
const PICK_ORDER: SlideId[] = [
  "top-songs",
  "top-artist",
  "top-artists",
  "top-album",
  "genres",
  "big-day",
  "clock",
  "new-artists",
  "intro",
  "summary",
];

// Every song any slide might play, for looking up previews.
export function candidateSongs(stats: RecapStats): RecapSong[] {
  const all = [...SLIDE_IDS.flatMap((id) => fittingSongs(id, stats)), ...stats.songs];
  const seen = new Map<string, RecapSong>();
  for (const s of all) if (s && !seen.has(s.base_track_key)) seen.set(s.base_track_key, s);
  return [...seen.values()];
}

// One song per slide, each played once (the summary closes with the #1 song
// again). Two rounds:
//   1. Each slide takes its best fitting song that has a preview and is still
//      free. Slides with the fewest fitting songs choose first, so a slide
//      with plenty of options (genres, the peak hour) never takes the only
//      song another slide fits (the album's, the new artist's).
//   2. Slides left without one take the most-played song still free; their
//      text then doesn't name it (see the slides' "playing" checks).
export function assignSongs(
  slides: SlideId[],
  stats: RecapStats,
  hasPreview: (key: string) => boolean,
): Partial<Record<SlideId, string>> {
  const used = new Set<string>();
  const out: Partial<Record<SlideId, string>> = {};
  const fits = (id: SlideId) =>
    fittingSongs(id, stats).filter((s): s is RecapSong => !!s && hasPreview(s.base_track_key));
  const free = (s: RecapSong) => hasPreview(s.base_track_key) && !used.has(s.base_track_key);
  const take = (id: SlideId, s: RecapSong | undefined) => {
    if (!s) return;
    out[id] = s.base_track_key;
    used.add(s.base_track_key);
  };

  // The intro isn't about any song in particular: it waits for round 2.
  const music = PICK_ORDER.filter((id) => id !== "summary" && slides.includes(id));
  const fewestFirst = music
    .filter((id) => id !== "intro")
    .sort((a, b) => fits(a).length - fits(b).length); // stable: ties keep PICK_ORDER
  for (const id of fewestFirst) take(id, fits(id).find(free));
  for (const id of music) if (!out[id]) take(id, fits(id).find(free) ?? stats.songs.find(free));

  if (slides.includes("summary")) {
    const closing = fits("summary")[0];
    if (closing) out.summary = closing.base_track_key;
  }
  return out;
}

// The song a slide plays, when it is one of the songs the slide is about
// (else null: the slide fell back to an unrelated song and mustn't name it).
export function fittingPlaying<T extends RecapSong>(songs: T[], playing: string | undefined): T | null {
  return songs.find((s) => s.base_track_key === playing) ?? null;
}
