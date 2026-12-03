"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Cover, Sticker } from "@/components/ui";
import type { RecapSong, RecapStats } from "@/lib/data";
import { fittingPlaying, obsessionOf, type SlideId } from "@/lib/recap";

export type SlideContext = {
  month: string; // "2026-11"
  label: string; // "November 2026"
  inProgress: boolean;
  stats: RecapStats;
  months: { month: string; label: string }[];
  // base_track_key of the song this slide plays. Slides only name a song
  // when it is the one playing, so the text never contradicts the music.
  playing?: string;
};

export type Slide = {
  tone: "light" | "dark";
  background: string; // CSS background
  durationMs: number; // 0 = stays until the viewer moves on
  backdrop?: (ctx: SlideContext) => string | null | undefined; // blurred image behind the slide
  render: (ctx: SlideContext, actions: { replay: () => void }) => ReactNode;
};

// Long enough for a 30-second preview to reach its chorus.
const SLIDE_MS = 15_000;

// Lazy Days palette (globals.css), fixed so slides look the same in both themes.
const C = {
  night: "#1a1f1e",
  sage: "#97b3ae",
  deepSage: "#3f5e58",
  peach: "#f2c3b9",
  mint: "#d2e0d3",
  blush: "#f0ddd6",
  paper: "#f0eeea",
};

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

// Links and buttons inside a slide must not also count as "tap for next".
const noNav = {
  onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  onPointerUp: (e: React.PointerEvent) => e.stopPropagation(),
};

function delay(ms: number): CSSProperties {
  return { animationDelay: `${ms}ms` };
}

function Rise({ at = 0, className = "", children }: { at?: number; className?: string; children: ReactNode }) {
  return (
    <div className={`recap-rise ${className}`} style={delay(at)}>
      {children}
    </div>
  );
}

function Kicker({ children }: { children: ReactNode }) {
  return <p className="font-display text-lg font-bold tracking-tight text-ink-2 sm:text-xl">{children}</p>;
}

// Big headline. Sizes follow the screen width so long single words
// ("BABYMONSTER") fit a phone, and wrap anywhere as a last resort.
const BIG = {
  xl: "text-[clamp(4rem,24vw,8rem)]", // the minutes number
  lg: "text-[clamp(2.25rem,11vw,4.5rem)]",
  md: "text-[clamp(1.875rem,8.5vw,3.75rem)]", // long titles, dates
};
function Big({ children, size = "lg" }: { children: ReactNode; size?: keyof typeof BIG }) {
  return (
    <h2 className={`font-display leading-[0.95] font-extrabold tracking-tight [overflow-wrap:anywhere] ${BIG[size]}`}>
      {children}
    </h2>
  );
}

// Counts up from 0 once, easing out. Jumps straight to the number when the
// viewer prefers reduced motion.
function CountUp({ value, ms = 1400, startAt = 300 }: { value: number; ms?: number; startAt?: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const t0 = performance.now() + (reduce ? 0 : startAt);
    const tick = (now: number) => {
      const k = reduce ? 1 : Math.max(0, Math.min(1, (now - t0) / ms));
      setShown(Math.round(value * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms, startAt]);
  return <span className="tabular">{shown.toLocaleString("en-US")}</span>;
}

// A line naming the song this slide plays, with its cover. Only pass the
// song when it is the one playing (fittingPlaying).
function SongLine({ song, children }: { song: RecapSong | null | undefined; children: ReactNode }) {
  if (!song) return null;
  return (
    <div className="flex items-center gap-3">
      <Cover src={song.image_url} name={song.title} size={52} />
      <p className="min-w-0 text-ink-2">
        {children} <span className="font-semibold text-ink">{song.title}</span>
        {song.artist && <> by {song.artist}</>}
      </p>
    </div>
  );
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// "2026-11-26" -> "Thursday, 26 Nov". Parsed by hand so the time zone can't shift the day.
function formatDay(ymd: string, weekday = true) {
  const [y, m, d] = ymd.split("-").map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday ? `${wd}, ` : ""}${d} ${MONTHS[m - 1]}`;
}

function hourLabel(h: number) {
  return `${String(h).padStart(2, "0")}:00`;
}

function persona(hour: number): { name: string; line: string } {
  if (hour >= 5 && hour < 12) return { name: "Morning person", line: "Your music starts the day with you." };
  if (hour >= 12 && hour < 17) return { name: "Afternoon groover", line: "Lunch break? Study session? Either way, music." };
  if (hour >= 17 && hour < 22) return { name: "Evening listener", line: "The day winds down, the volume goes up." };
  return { name: "Night owl", line: "Your best listening happens when everyone else is asleep." };
}

// ---------------------------------------------------------------------------
// Slides. Which ones show, and which song each plays, is decided in
// src/lib/recap.ts (visibleSlides, assignSongs).
// ---------------------------------------------------------------------------

export const RECAP_SLIDES: Record<SlideId, Slide> = {
  intro: {
    tone: "dark",
    background: C.deepSage,
    durationMs: SLIDE_MS,
    render: ({ stats, label, inProgress }) => {
      const minutes = Math.round(stats.est_seconds / 60);
      return (
        <div className="flex flex-col gap-6">
          <Rise>
            <Kicker>{inProgress ? `${label}, so far` : label}, you listened for</Kicker>
          </Rise>
          <Rise at={150}>
            <Big size="xl">
              <CountUp value={minutes} />
            </Big>
            <p className="mt-2 font-display text-3xl font-extrabold tracking-tight">minutes</p>
          </Rise>
          <Rise at={1900} className="flex flex-wrap gap-2">
            <Sticker tone="lemon" tilt={-3}>{plural(stats.plays, "play")}</Sticker>
            <Sticker tone="coral" tilt={2}>{plural(stats.tracks, "song")}</Sticker>
            <Sticker tone="plain" tilt={-2}>{plural(stats.artists, "artist")}</Sticker>
          </Rise>
          <Rise at={2300}>
            <p className="text-sm text-ink-2">Estimated from song lengths; unknown ones count as 3:30.</p>
          </Rise>
        </div>
      );
    },
  },

  "top-artist": {
    tone: "dark",
    background: C.night,
    durationMs: SLIDE_MS,
    backdrop: ({ stats }) => stats.top_artists[0]?.image_url,
    render: ({ stats }) => {
      const a = stats.top_artists[0];
      return (
        <div className="flex flex-col items-center gap-6 text-center">
          <Rise>
            <Kicker>Your top artist</Kicker>
          </Rise>
          <div className="recap-pop" style={delay(250)}>
            <Cover src={a.image_url} name={a.artist} size={220} className="size-[min(220px,55vw,30dvh)]! rounded-full! border-4" />
          </div>
          <Rise at={700}>
            <Big>{a.artist}</Big>
          </Rise>
          <Rise at={1100} className="flex flex-col gap-1 text-lg">
            <p>
              <strong className="font-display text-2xl font-extrabold"><CountUp value={a.plays} startAt={1100} /></strong> plays,{" "}
              {plural(a.songs, "different song")}
            </p>
            {a.song && (
              <p className="text-ink-2">
                Most of all: <span className="font-semibold text-ink">{a.song.title}</span> ({plural(a.song.plays, "play")})
              </p>
            )}
          </Rise>
        </div>
      );
    },
  },

  "top-artists": {
    tone: "light",
    background: C.mint,
    durationMs: SLIDE_MS,
    render: ({ stats }) => (
      <div className="flex flex-col gap-5">
        <Rise>
          <Kicker>Your top artists</Kicker>
        </Rise>
        <ol className="flex flex-col gap-3">
          {stats.top_artists.map((a, i) => (
            <li key={a.artist_key} className="recap-rise flex items-center gap-4" style={delay(250 + i * 220)}>
              <span className="w-8 font-display text-3xl font-extrabold tabular">{i + 1}</span>
              <Cover src={a.image_url} name={a.artist} size={64} className="size-12! rounded-full! sm:size-16!" />
              <span className="min-w-0 flex-1 truncate font-display text-xl font-extrabold tracking-tight sm:text-2xl">{a.artist}</span>
              <span className="tabular text-ink-2">{plural(a.plays, "play")}</span>
            </li>
          ))}
        </ol>
      </div>
    ),
  },

  "top-songs": {
    tone: "light",
    background: C.peach,
    durationMs: SLIDE_MS,
    render: ({ stats }) => {
      const n = stats.top_tracks.length;
      return (
        <div className="flex flex-col gap-5">
          <Rise>
            <Kicker>Your top {n === 1 ? "song" : `${n} songs`}</Kicker>
          </Rise>
          <ol className="flex flex-col gap-3">
            {stats.top_tracks.map((t, i) => (
              // Revealed from the bottom up, #1 last.
              <SongRow key={t.base_track_key} song={t} rank={i + 1} at={300 + (n - 1 - i) * 900} />
            ))}
          </ol>
        </div>
      );
    },
  },

  "top-album": {
    tone: "dark",
    background: C.night,
    durationMs: SLIDE_MS,
    backdrop: ({ stats }) => stats.top_album?.image_url,
    render: ({ stats }) => {
      const al = stats.top_album!;
      return (
        <div className="flex flex-col items-center gap-6 text-center">
          <Rise>
            <Kicker>The album on repeat</Kicker>
          </Rise>
          <div className="recap-pop" style={delay(250)}>
            <Cover src={al.image_url} name={al.album} size={240} className="size-[min(240px,60vw,32dvh)]! border-4" />
          </div>
          <Rise at={700}>
            <Big size="md">{al.album}</Big>
            <p className="mt-2 text-lg text-ink-2 sm:text-xl">{al.artist}</p>
          </Rise>
          <Rise at={1000} className="flex flex-col items-center gap-3">
            <Sticker tone="lemon" tilt={-3} className="text-base!">{plural(al.plays, "play")}</Sticker>
            {al.song && al.song.title.toLowerCase() !== al.album.toLowerCase() && (
              <p className="text-ink-2">
                Mostly <span className="font-semibold text-ink">{al.song.title}</span> ({plural(al.song.plays, "play")})
              </p>
            )}
          </Rise>
        </div>
      );
    },
  },

  genres: {
    tone: "light",
    background: C.paper,
    durationMs: SLIDE_MS,
    render: ({ stats }) => {
      const genres = stats.top_genres;
      const max = Math.max(1, ...genres.map((g) => g.plays));
      return (
        <div className="flex flex-col gap-6">
          <Rise>
            <Kicker>Your top genres</Kicker>
          </Rise>
          <Rise at={150}>
            <Big>{genres[0].genre}</Big>
            <p className="mt-2 text-lg text-ink-2">
              {plural(genres[0].plays, "play")} across {plural(genres[0].artists, "artist")}
            </p>
          </Rise>
          <ol className="flex flex-col gap-2.5">
            {genres.map((g, i) => (
              <li key={g.genre} className="recap-rise flex items-center gap-3" style={delay(800 + i * 250)}>
                <span className="w-6 font-display text-xl font-extrabold tabular">{i + 1}</span>
                <div className="relative h-10 flex-1 overflow-hidden rounded-lg border-2 border-ink">
                  <div
                    className="recap-progress absolute inset-y-0 left-0"
                    style={{
                      width: `${(g.plays / max) * 100}%`,
                      background: i === 0 ? C.peach : C.mint,
                      animationDuration: "900ms",
                      animationFillMode: "both", // stay empty during the delay
                      animationTimingFunction: "cubic-bezier(0.2, 0.8, 0.2, 1)",
                      ...delay(900 + i * 250),
                    }}
                  />
                  <span className="relative flex h-full items-center px-3 font-display font-extrabold">{g.genre}</span>
                </div>
                <span className="w-[4.75rem] shrink-0 text-right text-sm tabular text-ink-2 sm:w-24 sm:text-base">{plural(g.plays, "play")}</span>
              </li>
            ))}
          </ol>
          <Rise at={2400}>
            <p className="text-sm text-ink-2">From Last.fm and MusicBrainz artist tags. A play counts toward each of its artist’s top genres.</p>
          </Rise>
        </div>
      );
    },
  },

  clock: {
    tone: "light",
    background: C.blush,
    durationMs: SLIDE_MS,
    render: ({ stats, playing }) => {
      const peak = stats.peak_hour!;
      const hourSong = fittingPlaying(peak.songs, playing);
      const p = persona(peak.hour);
      const max = Math.max(1, ...stats.hours);
      return (
        <div className="flex flex-col gap-6">
          <Rise>
            <Kicker>Your listening clock</Kicker>
          </Rise>
          <Rise at={150}>
            <Big>{p.name}</Big>
            <p className="mt-3 text-lg text-ink-2">{p.line}</p>
          </Rise>
          <div className="flex h-40 items-end gap-[3px]" aria-hidden>
            {stats.hours.map((n, h) => (
              <div
                key={h}
                className="recap-grow flex-1 rounded-t-sm"
                style={{
                  height: `${Math.max(2, (n / max) * 100)}%`,
                  background: h === peak.hour ? C.deepSage : "color-mix(in srgb, #2b2826 30%, transparent)",
                  ...delay(500 + h * 35),
                }}
              />
            ))}
          </div>
          <div className="-mt-4 flex justify-between text-xs text-ink-2 tabular" aria-hidden>
            <span>00</span>
            <span>06</span>
            <span>12</span>
            <span>18</span>
            <span>23</span>
          </div>
          <Rise at={1400} className="flex flex-col gap-3">
            <p className="text-lg">
              Most plays around <strong className="font-display text-2xl font-extrabold">{hourLabel(peak.hour)}</strong>:{" "}
              {plural(peak.plays, "play")}.
            </p>
            {hourSong && (
              <SongLine song={hourSong}>
                Played {plural(hourSong.hour_plays, "time")} around {hourLabel(peak.hour)}:
              </SongLine>
            )}
          </Rise>
        </div>
      );
    },
  },

  "big-day": {
    tone: "dark",
    background: C.deepSage,
    durationMs: SLIDE_MS,
    backdrop: ({ stats }) => obsessionOf(stats)?.image_url ?? stats.busiest_day?.songs[0]?.image_url,
    render: ({ stats, playing }) => {
      const day = stats.busiest_day!;
      const daySong = fittingPlaying(day.songs, playing);
      const o = obsessionOf(stats);
      return (
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-3">
            <Rise>
              <Kicker>Your biggest day</Kicker>
            </Rise>
            <Rise at={150}>
              <Big size="md">{formatDay(day.day)}</Big>
              <p className="mt-2 text-lg sm:text-xl">
                <strong className="font-display text-3xl font-extrabold"><CountUp value={day.plays} startAt={300} /></strong> plays in
                one day
              </p>
            </Rise>
            {daySong && daySong.day_plays > 1 && (
              <Rise at={900}>
                <SongLine song={daySong}>Played {plural(daySong.day_plays, "time")} that day:</SongLine>
              </Rise>
            )}
          </div>
          {o && (
            <Rise at={1600} className="flex flex-col gap-3">
              <Kicker>On repeat</Kicker>
              <div className="flex items-center gap-4">
                <Cover src={o.image_url} name={o.title} size={88} className="size-16! sm:size-[88px]!" />
                <div className="min-w-0">
                  <p className="truncate font-display text-xl font-extrabold tracking-tight sm:text-2xl">{o.title}</p>
                  <p className="truncate text-ink-2">{o.artist}</p>
                  <p className="mt-1">
                    {plural(o.week_plays, "time")} in the week of {formatDay(o.week, false)}
                  </p>
                </div>
              </div>
            </Rise>
          )}
        </div>
      );
    },
  },

  "new-artists": {
    tone: "light",
    background: C.sage,
    durationMs: SLIDE_MS,
    backdrop: ({ stats }) => stats.top_new_artist?.image_url,
    render: ({ stats, playing }) => {
      const a = stats.top_new_artist;
      const newSong = a
        ? fittingPlaying([...(a.song ? [a.song] : []), ...stats.songs.filter((s) => s.artist_key === a.artist_key)], playing)
        : null;
      return (
        <div className="flex flex-col gap-6">
          <Rise>
            <Kicker>New to your ears</Kicker>
          </Rise>
          <Rise at={150}>
            <Big>
              <CountUp value={stats.new_artist_count} startAt={300} ms={1000} />{" "}
              {stats.new_artist_count === 1 ? "new artist" : "new artists"}
            </Big>
          </Rise>
          {a && (
            <Rise at={1300} className="flex flex-col gap-4">
              <div className="flex items-center gap-4">
                <Cover src={a.image_url} name={a.artist} size={88} className="size-16! rounded-full! sm:size-[88px]!" />
                <div>
                  <p className="text-ink-2">Biggest discovery</p>
                  <p className="font-display text-3xl font-extrabold tracking-tight">{a.artist}</p>
                  <p>{plural(a.plays, "play")}</p>
                </div>
              </div>
              <SongLine song={newSong}>Where it started:</SongLine>
            </Rise>
          )}
        </div>
      );
    },
  },

  summary: {
    tone: "dark",
    background: C.night,
    durationMs: 0, // last slide: stays until you leave or replay
    render: (ctx, { replay }) => <Summary ctx={ctx} replay={replay} />,
  },
};

function SongRow({ song, rank, at }: { song: RecapSong; rank: number; at: number }) {
  const first = rank === 1;
  return (
    <li
      className={`${first ? "recap-pop" : "recap-rise"} flex items-center gap-4 rounded-2xl border-2 p-2 ${
        first ? "border-ink bg-[#fbfaf8]" : "border-transparent"
      }`}
      style={delay(at)}
    >
      <span className="w-8 text-center font-display text-3xl font-extrabold tabular">{rank}</span>
      <Cover
        src={song.image_url}
        name={song.title}
        size={first ? 76 : 60}
        className={first ? "size-14! sm:size-[76px]!" : "size-12! sm:size-[60px]!"}
      />
      <div className="min-w-0 flex-1">
        <p className={`truncate font-display font-extrabold tracking-tight ${first ? "text-xl sm:text-2xl" : "text-lg sm:text-xl"}`}>
          {song.title}
        </p>
        <p className="truncate text-sm text-ink-2">
          {song.artist}
          {song.album && song.album !== song.title && <> · {song.album}</>}
        </p>
      </div>
      <span className="shrink-0 tabular font-semibold">{plural(song.plays, "play")}</span>
    </li>
  );
}

function Summary({ ctx, replay }: { ctx: SlideContext; replay: () => void }) {
  const { stats, label, months, month } = ctx;
  const artist = stats.top_artists[0];
  const genre = stats.top_genres[0];
  return (
    <div className="flex flex-col gap-5">
      <div className="recap-pop overflow-hidden rounded-[22px] border-2 border-[#141414] text-[#2b2826]" style={{ background: C.peach }}>
        <div className="flex items-center gap-4 p-5" style={{ background: C.mint }}>
          {artist && <Cover
              src={artist.image_url}
              name={artist.artist}
              size={84}
              className="size-16! rounded-full! border-[#2b2826] sm:size-[84px]!"
            />}
          <div className="min-w-0">
            <p className="text-sm font-semibold">{label} recap</p>
            <p className="truncate font-display text-3xl font-extrabold tracking-tight">{artist?.artist ?? "—"}</p>
            <p className="text-sm">top artist</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 p-5">
          <div>
            <p className="text-sm font-semibold">Top songs</p>
            <ol className="mt-1 flex flex-col gap-0.5">
              {stats.top_tracks.map((t, i) => (
                <li key={t.base_track_key} className="truncate">
                  <span className="tabular font-bold">{i + 1}</span> {t.title}
                </li>
              ))}
            </ol>
          </div>
          <div className="flex flex-col gap-2">
            <div>
              <p className="text-sm font-semibold">Minutes</p>
              <p className="font-display text-3xl font-extrabold tabular">{Math.round(stats.est_seconds / 60).toLocaleString("en-US")}</p>
            </div>
            {genre && (
              <div>
                <p className="text-sm font-semibold">Top genre</p>
                <p className="truncate font-display text-2xl font-extrabold">{genre.genre}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="recap-rise flex flex-wrap items-center gap-3" style={delay(500)} {...noNav}>
        <button
          type="button"
          onClick={replay}
          className="rounded-full border-2 border-[#141414] bg-[#d2e0d3] px-5 py-2 font-display font-extrabold text-[#1a1f1e] hover:bg-[#f2c3b9]"
        >
          Replay
        </button>
        <Link href="/recap" className="rounded-full px-4 py-2 font-medium hover:bg-[color-mix(in_srgb,var(--ink)_12%,transparent)]">
          All recaps
        </Link>
        <Link href="/" className="rounded-full px-4 py-2 font-medium hover:bg-[color-mix(in_srgb,var(--ink)_12%,transparent)]">
          Back to the dashboard
        </Link>
      </div>

      {months.length > 1 && (
        <nav className="recap-rise flex flex-wrap gap-2 text-sm" style={delay(650)} aria-label="Other months" {...noNav}>
          {months
            .filter((m) => m.month !== month)
            .map((m) => (
              <Link key={m.month} href={`/recap/${m.month}`} className="rounded-full border-2 border-ink/40 px-3 py-1 hover:border-ink">
                {m.label}
              </Link>
            ))}
        </nav>
      )}
    </div>
  );
}
