"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { RecapStats } from "@/lib/data";
import { assignSongs, candidateSongs, visibleSlides } from "@/lib/recap";
import { RECAP_SLIDES, type SlideContext } from "./slides";
import { usePreviewPlayer } from "./use-preview-player";

type Props = {
  month: string; // "2026-11"
  label: string; // "November 2026"
  inProgress: boolean; // the current month, still counting
  stats: RecapStats;
  previews: Record<string, string>; // base_track_key -> preview URL
  months: { month: string; label: string }[];
};

// Wrapped-style recap: a "tap to start" screen (which also lets the browser
// play sound), then full-screen slides that advance on their own. Tap the
// right side for next, the left side for back, hold to pause. Keys: ← →,
// space (pause), M (mute), Esc (leave).
export function RecapShow(props: Props) {
  const ctx: SlideContext = props;
  const slideIds = visibleSlides(props.stats, props.month);
  // One song per slide, no repeats (except the #1 song closing the summary).
  const songOf = assignSongs(slideIds, props.stats, (key) => key in props.previews);
  const previewOf = (i: number) => {
    const key = songOf[slideIds[i]];
    return key ? props.previews[key] : undefined;
  };
  const [started, setStarted] = useState(false);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [run, setRun] = useState(0); // restarts the current slide's animations on replay
  const player = usePreviewPlayer();
  const router = useRouter();

  const last = slideIds.length - 1;
  const slideId = slideIds[index];
  const slide = RECAP_SLIDES[slideId];
  const isLast = index === last;
  const backdrop = slide.backdrop?.(ctx) ?? null;
  const step = (delta: number) => setIndex((i) => Math.max(0, Math.min(last, i + delta)));

  // Music follows the slide. Only when no song at all has a preview does a
  // slide have none; then whatever is playing keeps going.
  const url = started ? previewOf(index) : undefined;

  // What's actually heard: this slide's song, or the last one that played.
  let heardKey: string | undefined;
  for (let i = index; i >= 0 && !heardKey; i--) if (previewOf(i)) heardKey = songOf[slideIds[i]];
  const nowPlaying = heardKey ? (candidateSongs(props.stats).find((s) => s.base_track_key === heardKey) ?? null) : null;
  useEffect(() => {
    if (url) player.play(url);
  }, [url, player]);

  useEffect(() => player.setPaused(paused), [paused, player]);
  useEffect(() => player.setMuted(muted), [muted, player]);

  useEffect(() => {
    if (!started) return;
    const move = (delta: number) => setIndex((i) => Math.max(0, Math.min(last, i + delta)));
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowRight") move(1);
      else if (e.key === "ArrowLeft") move(-1);
      else if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === "m" || e.key === "M") setMuted((m) => !m);
      else if (e.key === "Escape") router.push("/");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [started, last, router]);

  // Tap left third = back, elsewhere = next; holding pauses instead.
  const pressedAt = useRef(0);
  function onPointerDown() {
    pressedAt.current = Date.now();
    setPaused(true);
  }
  function onPointerUp(e: React.PointerEvent) {
    const held = Date.now() - pressedAt.current > 250;
    setPaused(false);
    if (held) return;
    const x = e.clientX / window.innerWidth;
    step(x < 0.3 ? -1 : 1);
  }

  if (!started) {
    return (
      <StartScreen
        {...props}
        onStart={() => {
          // Must happen inside the tap for the browser to allow sound.
          player.unlock(previewOf(0));
          setStarted(true);
        }}
      />
    );
  }

  // Top bar (progress + controls), the slide, and the now-playing line are
  // stacked rows, so the slide never sits under the bars on a small screen.
  // Tapping anywhere except a button or link navigates.
  return (
    <div
      className="recap-slide fixed inset-0 flex flex-col overflow-hidden"
      data-tone={slide.tone}
      style={{ background: slide.background }}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setPaused(false)}
      onContextMenu={(e) => e.preventDefault()} // long-press on a phone pauses; no menu
    >
      {backdrop && (
        // Blurred cover or artist photo behind the slide, tinted with the slide color.
        <div key={backdrop} className="recap-rise pointer-events-none absolute inset-0" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={backdrop} alt="" className="h-full w-full scale-125 object-cover opacity-45 blur-3xl" />
          <div className="absolute inset-0" style={{ background: `color-mix(in srgb, ${slide.background} 55%, transparent)` }} />
        </div>
      )}

      <div className="recap-safe-top relative z-20 flex flex-col gap-1 px-3">
        {/* Progress bars */}
        <div className="flex gap-1.5">
          {slideIds.map((id, i) => (
            <div key={id} className="h-1 flex-1 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--ink)_25%,transparent)]">
              {i < index && <div className="h-full w-full bg-ink" />}
              {i === index && !isLast && (
                <div
                  key={`${index}-${run}`}
                  className="recap-progress h-full w-full bg-ink"
                  style={{ animationDuration: `${RECAP_SLIDES[id].durationMs}ms`, animationPlayState: paused ? "paused" : "running" }}
                  onAnimationEnd={() => step(1)}
                />
              )}
              {i === index && isLast && <div className="h-full w-full bg-ink" />}
            </div>
          ))}
        </div>

        {/* Controls */}
        <div className="flex justify-end">
          <ControlButton label={paused ? "Play" : "Pause"} onClick={() => setPaused((p) => !p)}>
            {paused ? <PlayIcon /> : <PauseIcon />}
          </ControlButton>
          <ControlButton label={muted ? "Unmute" : "Mute"} onClick={() => setMuted((m) => !m)}>
            <SoundIcon muted={muted} />
          </ControlButton>
          <Link
            href="/"
            {...noNav}
            className="flex size-10 items-center justify-center rounded-full hover:bg-[color-mix(in_srgb,var(--ink)_12%,transparent)]"
            aria-label="Close recap"
          >
            <CloseIcon />
          </Link>
        </div>
      </div>

      <div className="relative z-10 min-h-0 flex-1 px-5 sm:px-6">
        <FitToScreen key={`${slideId}-${run}`}>
          {slide.render(
            { ...ctx, playing: songOf[slideId] },
            {
              replay: () => {
                setRun((r) => r + 1);
                setIndex(0);
              },
            },
          )}
        </FitToScreen>
      </div>

      {/* Now playing. Its row is always there, so slides don't jump when it appears. */}
      <div className="recap-safe-bottom pointer-events-none relative z-20 flex h-14 items-end px-4">
        {nowPlaying && (
          <p
            key={nowPlaying.base_track_key}
            className="recap-rise max-w-full truncate rounded-full bg-[color-mix(in_srgb,var(--ink)_12%,transparent)] px-3 py-1.5 text-sm"
          >
            <span aria-hidden>♪ </span>
            <span className="sr-only">Now playing: </span>
            <span className="font-semibold">{nowPlaying.title}</span> · {nowPlaying.artist}
          </p>
        )}
      </div>

      <p className="sr-only" aria-live="polite">
        Slide {index + 1} of {slideIds.length}
      </p>
    </div>
  );
}

// Buttons and links on a slide must not also count as "tap for next".
const noNav = {
  onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  onPointerUp: (e: React.PointerEvent) => e.stopPropagation(),
};

// Centers a slide in the space it has and, when it is taller than that (a
// small phone, or one held sideways), scales it down to fit instead of
// cutting it off. offsetHeight ignores the transform, so it measures the
// slide's real size each time.
function FitToScreen({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const fit = () => {
      const scale = Math.min(1, o.clientHeight / Math.max(1, i.offsetHeight));
      i.style.transform = scale < 1 ? `scale(${Math.max(0.55, scale)})` : "";
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(o);
    observer.observe(i);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={outer} className="flex h-full w-full items-center justify-center">
      <div ref={inner} className="w-full max-w-xl origin-center">
        {children}
      </div>
    </div>
  );
}

function ControlButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      {...noNav}
      onClick={onClick}
      className="flex size-10 items-center justify-center rounded-full hover:bg-[color-mix(in_srgb,var(--ink)_12%,transparent)]"
    >
      {children}
    </button>
  );
}

const ICON = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

function PauseIcon() {
  return (
    <svg {...ICON}>
      <path d="M8 5v14M16 5v14" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg {...ICON}>
      <path d="M7 5l12 7-12 7z" fill="currentColor" />
    </svg>
  );
}

function SoundIcon({ muted }: { muted: boolean }) {
  return (
    <svg {...ICON}>
      <path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" />
      {muted ? <path d="M17 9l5 6M22 9l-5 6" /> : <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />}
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg {...ICON}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function StartScreen({
  month,
  label,
  inProgress,
  stats,
  months,
  onStart,
}: Props & { onStart: () => void }) {
  const cover = stats.top_artists[0]?.image_url ?? stats.top_tracks[0]?.image_url;
  return (
    // Scrolls when a phone is held sideways and the screen is too short.
    <div
      className="recap-slide recap-safe-top recap-safe-bottom fixed inset-0 overflow-y-auto px-6"
      data-tone="dark"
      style={{ background: "#1a1f1e" }}
    >
      {cover && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cover} alt="" className="pointer-events-none fixed inset-0 h-full w-full scale-110 object-cover opacity-30 blur-2xl" />
      )}
      <div className="relative flex min-h-full flex-col items-center justify-center gap-7 py-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <p className="recap-rise font-display text-lg font-bold tracking-tight text-ink-2">Your listening recap</p>
          <h1
            className="recap-rise font-display text-[clamp(2.5rem,13vw,4.5rem)] leading-none font-extrabold tracking-tight"
            style={{ animationDelay: "120ms" }}
          >
            {label}
          </h1>
          {inProgress && (
            <p className="recap-rise text-sm text-ink-2" style={{ animationDelay: "200ms" }}>
              So far this month. It keeps growing until the month ends.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onStart}
          autoFocus
          className="recap-pop rounded-full border-2 border-[#141414] bg-[#d2e0d3] px-8 py-4 font-display text-xl font-extrabold text-[#1a1f1e] hover:bg-[#f2c3b9]"
          style={{ animationDelay: "300ms" }}
        >
          Tap to start
        </button>
        <p className="max-w-xs text-center text-sm text-ink-2">Turn your sound on. Each slide plays a 30-second preview.</p>
        {months.length > 1 && (
          <nav className="flex flex-wrap justify-center gap-2 text-sm" aria-label="Other months">
            {months.map((m) => (
              <Link
                key={m.month}
                href={`/recap/${m.month}`}
                aria-current={m.month === month ? "page" : undefined}
                className={`rounded-full border-2 px-3 py-1.5 ${
                  m.month === month
                    ? "border-ink bg-[color-mix(in_srgb,var(--ink)_12%,transparent)]"
                    : "border-transparent text-ink-2 hover:text-ink"
                }`}
              >
                {m.label}
              </Link>
            ))}
          </nav>
        )}
        <div className="flex gap-5 text-sm text-ink-2">
          <Link href="/recap" className="py-2 underline-offset-4 hover:text-ink hover:underline">
            All recaps
          </Link>
          <Link href="/" className="py-2 underline-offset-4 hover:text-ink hover:underline">
            Back to the dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
