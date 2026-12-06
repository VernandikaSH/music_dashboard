import "server-only";
import { sameArtist, sameTitle, searchArtist, searchTitle } from "./covers";
import { readJson } from "./read-json";

// 30-second song previews for the recap slideshow, from Deezer (free, no key),
// with the iTunes Search API as a fallback. Deezer's preview links are signed
// and expire, so they are looked up when the recap opens, never stored. A
// result is only used when the artist and title match, like covers.

const TIMEOUT_MS = 4000;

type DeezerTrack = { title: string; preview?: string; artist?: { name: string } };
type ItunesSong = { artistName: string; trackName: string; previewUrl?: string };

async function getJson<T>(url: string, service: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${service} HTTP ${res.status}`);
  return readJson<T>(res, service);
}

async function fromDeezer(artist: string, title: string): Promise<string | null> {
  // Plain search: Deezer's artist:"…" track:"…" syntax returns nothing.
  const q = encodeURIComponent(`${artist} ${title}`);
  const { data = [] } = await getJson<{ data?: DeezerTrack[] }>(`https://api.deezer.com/search?limit=10&q=${q}`, "Deezer");
  const hit = data.find((t) => t.preview && t.artist && sameArtist(t.artist.name, artist) && sameTitle(t.title, title));
  return hit?.preview ?? null;
}

async function fromItunes(artist: string, title: string): Promise<string | null> {
  const qs = new URLSearchParams({ term: `${artist} ${title}`, entity: "song", limit: "10", country: "US" });
  const { results = [] } = await getJson<{ results?: ItunesSong[] }>(`https://itunes.apple.com/search?${qs}`, "iTunes");
  const hit = results.find((r) => r.previewUrl && sameArtist(r.artistName, artist) && sameTitle(r.trackName, title));
  return hit?.previewUrl ?? null;
}

// Preview URL for a song, or null when neither service has a matching one.
export async function findPreview(artist: string, title: string): Promise<string | null> {
  const a = searchArtist(artist);
  const t = searchTitle(title, a);
  if (!a || !t) return null;
  for (const source of [fromDeezer, fromItunes]) {
    try {
      const url = await source(a, t);
      if (url) return url;
    } catch {
      // try the next source; a missing preview only means a silent slide
    }
  }
  return null;
}

// Previews for several songs at once, keyed by base_track_key.
export async function findPreviews(
  songs: { base_track_key: string; artist: string; title: string }[],
): Promise<Record<string, string>> {
  const unique = [...new Map(songs.map((s) => [s.base_track_key, s])).values()];
  const found = await Promise.all(unique.map(async (s) => [s.base_track_key, await findPreview(s.artist, s.title)] as const));
  return Object.fromEntries(found.filter((e): e is readonly [string, string] => e[1] !== null));
}
