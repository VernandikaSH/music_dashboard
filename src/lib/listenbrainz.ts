import "server-only";
import { env } from "./env";
import { readJson } from "./read-json";

// ListenBrainz (https://listenbrainz.org): free, open listening history.
// Reading listens needs no token; a token (any valid one) only raises the
// rate limit. Replaced Last.fm on 2026-12, when Last.fm's API started to
// require Pro.
const API_URL = "https://api.listenbrainz.org/1";
export const PAGE_SIZE = 100; // the most ListenBrainz returns per request
const MAX_RATE_LIMIT_WAITS = 3;

export type Listen = {
  playedAt: Date;
  artist: string;
  title: string;
  album: string;
  imageUrl: string | null;
  // MusicBrainz IDs ListenBrainz matched the listen to. Matching runs a few
  // minutes after a listen arrives, so the newest listens often have none yet.
  recordingMbid: string | null;
  artistMbids: string[];
};

export type NowPlaying = {
  artist: string;
  title: string;
  album: string;
  imageUrl: string | null;
};

type MbidMapping = {
  recording_mbid?: string | null;
  artist_mbids?: string[] | null;
  caa_id?: number | null;
  caa_release_mbid?: string | null;
};

type RawListen = {
  listened_at?: number;
  track_metadata: {
    artist_name: string;
    track_name: string;
    release_name?: string | null;
    mbid_mapping?: MbidMapping | null;
  };
};

type ListensResponse = { payload: { count: number; listens: RawListen[] } };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// GET with the user's token when there is one. On 429 it waits out the
// window ListenBrainz names in X-RateLimit-Reset-In and tries again.
async function get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const qs = new URLSearchParams(params);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (env.listenbrainzToken) headers.Authorization = `Token ${env.listenbrainzToken}`;

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API_URL}${path}${qs.size ? `?${qs}` : ""}`, { headers, cache: "no-store" });
    if (res.status === 429 && attempt < MAX_RATE_LIMIT_WAITS) {
      const seconds = Number(res.headers.get("X-RateLimit-Reset-In")) || 5;
      await wait((seconds + 1) * 1000);
      continue;
    }
    if (res.status === 404) {
      throw new Error(`ListenBrainz has no user "${env.listenbrainzUsername}". Check LISTENBRAINZ_USERNAME.`);
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`ListenBrainz HTTP ${res.status}${body ? `: ${body.slice(0, 200)}` : ""}`);
    }
    // Slow down before the window runs out rather than hitting 429.
    if (res.headers.get("X-RateLimit-Remaining") === "0") {
      await wait(((Number(res.headers.get("X-RateLimit-Reset-In")) || 5) + 1) * 1000);
    }
    return readJson<T>(res, "ListenBrainz");
  }
}

const userPath = () => `/user/${encodeURIComponent(env.listenbrainzUsername)}`;

// Cover Art Archive image for the release ListenBrainz matched, if it has one.
function coverOf(m: MbidMapping | null | undefined): string | null {
  if (!m?.caa_id || !m.caa_release_mbid) return null;
  return `https://coverartarchive.org/release/${m.caa_release_mbid}/${m.caa_id}-500.jpg`;
}

function toListen(l: RawListen): Listen | null {
  const t = l.track_metadata;
  const artist = (t.artist_name ?? "").trim();
  const title = (t.track_name ?? "").trim();
  if (!l.listened_at || !artist || !title) return null;
  const m = t.mbid_mapping;
  return {
    playedAt: new Date(l.listened_at * 1000),
    artist,
    title,
    album: (t.release_name ?? "").trim(),
    imageUrl: coverOf(m),
    recordingMbid: m?.recording_mbid || null,
    artistMbids: (m?.artist_mbids ?? []).filter(Boolean),
  };
}

// One page of listens played before `beforeUnixSeconds` (all, when
// undefined), newest first. `oldest` is the listened_at of the last raw
// listen, for asking for the next page; null when the page is empty.
export async function getListensPage(
  beforeUnixSeconds?: number,
): Promise<{ listens: Listen[]; oldest: number | null; full: boolean }> {
  const params: Record<string, string> = { count: String(PAGE_SIZE) };
  if (beforeUnixSeconds !== undefined) params.max_ts = String(beforeUnixSeconds);
  const body = await get<ListensResponse>(`${userPath()}/listens`, params);
  const raw = body.payload.listens ?? [];
  const times = raw.map((l) => l.listened_at ?? 0).filter((t) => t > 0);
  return {
    listens: raw.map(toListen).filter((l): l is Listen => l !== null),
    oldest: times.length ? Math.min(...times) : null,
    full: raw.length >= PAGE_SIZE,
  };
}

// The song playing right now, as the scrobbler reports it, or null.
// ListenBrainz forgets it once the song ends or the scrobbler stops.
export async function getNowPlaying(): Promise<NowPlaying | null> {
  const body = await get<ListensResponse>(`${userPath()}/playing-now`);
  const t = body.payload.listens?.[0]?.track_metadata;
  if (!t?.artist_name || !t.track_name) return null;
  return {
    artist: t.artist_name.trim(),
    title: t.track_name.trim(),
    album: (t.release_name ?? "").trim(),
    imageUrl: coverOf(t.mbid_mapping),
  };
}
