import { describe, expect, it } from "vitest";
import type { RecapSong, RecapStats } from "./data";
import { assignSongs, fittingPlaying, monthRange, visibleSlides } from "./recap";

const song = (artist: string, title: string, plays: number): RecapSong => ({
  base_track_key: `${artist.toLowerCase()}|${title.toLowerCase()}`,
  artist_key: artist.toLowerCase(),
  artist,
  title,
  album: null,
  image_url: null,
  plays,
});

// Shaped like November 2026: BABYMONSTER's top song is also the #1 song, and
// the top album's song is also the most-played at the peak hour.
const deserve = song("BABYMONSTER", "DESERVE", 12);
const choom = song("BABYMONSTER", "CHOOM", 10);
const afraid = song("DAY6", "Afraid", 9);
const letting = song("DAY6", "Letting Go", 9);
const thunder = song("Stray Kids", "Thunderous", 9);
const weGoUp = song("BABYMONSTER", "WE GO UP", 8);
const grenade = song("Bruno Mars", "Grenade", 7);
const spareAt10 = song("Rixton", "Me and My Broken Heart", 4);
const spare = ["Super", "Maniac", "Drip", "APT."].map((t, i) => song("Various", t, 6 - i));
const songs = [deserve, choom, afraid, letting, thunder, weGoUp, grenade, ...spare];

const stats: RecapStats = {
  plays: 414,
  artists: 89,
  tracks: 188,
  est_seconds: 88819,
  history_start: "2026-10-25T12:55:47+00:00",
  songs,
  top_tracks: songs.slice(0, 5),
  top_artists: [
    { artist_key: "day6", artist: "DAY6", image_url: null, plays: 74, songs: 24, song: afraid },
    { artist_key: "babymonster", artist: "BABYMONSTER", image_url: null, plays: 64, songs: 9, song: deserve },
  ],
  top_album: { artist: "BABYMONSTER", album: "WE GO UP", image_url: null, plays: 17, song: weGoUp },
  hours: Array(24).fill(1),
  peak_hour: { hour: 10, plays: 51, songs: [weGoUp, grenade, spareAt10].map((s) => ({ ...s, hour_plays: 2 })) },
  busiest_day: { day: "2026-11-26", plays: 67, songs: [{ ...thunder, day_plays: 3 }, { ...letting, day_plays: 2 }] },
  obsession: { ...afraid, week: "2026-11-02", week_plays: 5 },
  new_artist_count: 62,
  top_new_artist: { artist_key: "bruno mars", artist: "Bruno Mars", image_url: null, plays: 25, song: grenade },
  genre_tagged_plays: 400,
  top_genres: [{ genre: "K-pop", plays: 300, artists: 40, songs: [deserve, choom, afraid, letting, thunder] }],
};

const all = (_key: string) => true;

describe("visibleSlides", () => {
  it("shows every slide when there is data for it", () => {
    expect(visibleSlides(stats, "2026-11")).toEqual([
      "intro", "top-artist", "top-artists", "top-songs", "top-album", "genres", "clock", "big-day", "new-artists", "summary",
    ]);
  });

  it("skips new artists in the first month of history", () => {
    expect(visibleSlides(stats, "2026-10")).not.toContain("new-artists");
  });

  it("skips genres until most plays have them", () => {
    expect(visibleSlides({ ...stats, genre_tagged_plays: 100 }, "2026-11")).not.toContain("genres");
  });
});

describe("assignSongs", () => {
  const slides = visibleSlides(stats, "2026-11");
  const picked = assignSongs(slides, stats, all);

  it("gives the #1 song to the top songs slide", () => {
    expect(picked["top-songs"]).toBe(deserve.base_track_key);
  });

  it("plays the top artist's best song, and the #2 artist's next song when their best is taken", () => {
    expect(picked["top-artist"]).toBe(afraid.base_track_key);
    expect(picked["top-artists"]).toBe(choom.base_track_key); // DESERVE belongs to top songs
  });

  it("never repeats a song, except #1 closing the summary", () => {
    const played = slides.filter((id) => id !== "summary").map((id) => picked[id]);
    expect(played.every(Boolean)).toBe(true);
    expect(new Set(played).size).toBe(played.length);
    expect(picked.summary).toBe(deserve.base_track_key);
  });

  it("plays the next song of the peak hour when its top song is the album's (November's WE GO UP)", () => {
    expect(picked["top-album"]).toBe(weGoUp.base_track_key);
    // Grenade is also played at 10:00, but it's the new artist slide's only song.
    expect(picked.clock).toBe(spareAt10.base_track_key);
    expect(picked["new-artists"]).toBe(grenade.base_track_key);
  });

  it("gives the biggest day its top song, not the intro", () => {
    expect(picked["big-day"]).toBe(thunder.base_track_key);
    expect(picked.intro).not.toBe(thunder.base_track_key);
  });

  it("only names a song in the text when it's the one playing", () => {
    const peak = stats.peak_hour!.songs;
    expect(fittingPlaying(peak, picked.clock)?.title).toBe("Me and My Broken Heart");
    expect(fittingPlaying(peak, "g-dragon|(untitled, 2014)")).toBeNull();
  });

  it("leaves a slide without a song when every song is taken (the last one keeps playing)", () => {
    const few = { ...stats, songs: songs.slice(0, 3), top_tracks: songs.slice(0, 3) };
    const p = assignSongs(slides, few, all);
    const music = slides.filter((id) => id !== "summary");
    const given = music.map((id) => p[id]).filter(Boolean);
    expect(new Set(given).size).toBe(given.length); // still no repeats
    expect(given.length).toBeLessThan(music.length); // some slide goes without
  });

  it("skips songs without a preview", () => {
    const noAfraid = assignSongs(slides, stats, (key) => key !== afraid.base_track_key);
    expect(noAfraid["top-artist"]).toBe(letting.base_track_key); // DAY6's next song
    expect(Object.values(noAfraid)).not.toContain(afraid.base_track_key);
  });
});

describe("monthRange", () => {
  it("covers the WIB calendar month, rolling over the year", () => {
    expect(monthRange("2026-12")).toEqual({
      from: new Date("2026-12-01T00:00:00+07:00"),
      to: new Date("2027-01-01T00:00:00+07:00"),
    });
  });
});
