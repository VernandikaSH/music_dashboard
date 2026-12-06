import "server-only";
import { readJson } from "./read-json";

// MusicBrainz: free, no key, but at most 1 request per second and every
// request needs a User-Agent naming the app.
const API_URL = "https://musicbrainz.org/ws/2";
const USER_AGENT = "listening-tracker/0.1 (personal listening dashboard)";
const REQUEST_GAP_MS = 1100;

// 503 means "slow down", and MusicBrainz also sheds load server-wide at busy
// times, so it can come even when we are under the limit. Wait longer each try.
const RETRY_WAITS_MS = [3000, 6000];

let lastRequestAt = 0;

// GET /ws/2/<path>, one request per REQUEST_GAP_MS. null on 404 (an MBID
// that was merged away or deleted).
async function request<T>(path: string, params: Record<string, string>): Promise<T | null> {
  const qs = new URLSearchParams({ ...params, fmt: "json" });
  for (let attempt = 0; ; attempt++) {
    const waitMs = lastRequestAt + (attempt === 0 ? REQUEST_GAP_MS : RETRY_WAITS_MS[attempt - 1]) - Date.now();
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    lastRequestAt = Date.now();

    const res = await fetch(`${API_URL}/${path}?${qs}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      cache: "no-store",
    });
    if (res.status === 503 && attempt < RETRY_WAITS_MS.length) continue;
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`MusicBrainz HTTP ${res.status}`);
    return readJson<T>(res, "MusicBrainz");
  }
}

async function search<T extends object>(entity: "artist" | "recording", query: string): Promise<Partial<T>> {
  return (await request<T>(entity, { query, limit: "5" })) ?? {};
}

// Lucene special characters. Values are not quoted: quoted Hangul finds nothing.
function escape(s: string): string {
  return s.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, "\\$1");
}

// Letters and digits only, so "G‐Dragon" (with U+2010) = "G-DRAGON".
function matchKey(s: string): string {
  return s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

const LATIN = /[A-Za-z]/;

type MbAlias = { name: string; locale?: string | null; primary?: boolean | null };
type MbArtist = { id: string; score: number; name: string; "sort-name": string; aliases?: MbAlias[] };

// Recording titles go in quotes; strip characters that would break the query.
function phrase(s: string): string {
  return `"${s.replace(/["\\]/g, "")}"`;
}

async function hasRecording(artistId: string, title: string): Promise<boolean> {
  const { recordings = [] } = await search<{ recordings?: MbRecording[] }>(
    "recording",
    `recording:${phrase(title)} AND arid:${artistId}`,
  );
  return recordings.some((r) => r.score >= 90);
}

// The MusicBrainz artist with this exact name or alias. Stage names are
// often shared ("태양" is both BIGBANG's TAEYANG and SF9's Yoo Tae Yang), so
// with several matches the one with one of my songs wins, and with none
// confirmed there is no match.
async function findArtist(name: string, titles: string[]): Promise<MbArtist | null> {
  const q = escape(name);
  const { artists = [] } = await search<{ artists?: MbArtist[] }>("artist", `alias:${q} OR artist:${q}`);
  const key = matchKey(name);
  const matches = artists.filter(
    (a) => matchKey(a.name) === key || (a.aliases ?? []).some((al) => matchKey(al.name) === key),
  );

  let hit = matches.length === 1 ? matches[0] : undefined;
  for (const candidate of matches.length > 1 ? matches.slice(0, 3) : []) {
    for (const title of titles.slice(0, 2)) {
      if (await hasRecording(candidate.id, title)) {
        hit = candidate;
        break;
      }
    }
    if (hit) break;
  }
  return hit ?? null;
}

// The Latin-script name of an artist given in another script:
// "뉴진스" → "NewJeans", "아이유" → "IU". Only exact name or alias matches count.
export async function findLatinArtistName(name: string, titles: string[]): Promise<string | null> {
  const hit = await findArtist(name, titles);
  if (!hit) return null;
  if (LATIN.test(hit.name)) return hit.name;
  const english = (hit.aliases ?? []).filter((al) => LATIN.test(al.name) && al.locale === "en");
  return (english.find((al) => al.primary) ?? english[0])?.name ?? null;
}

type MbRecording = {
  score: number;
  title: string;
  length?: number | null;
  "artist-credit"?: { name: string; artist: { name: string; "sort-name": string } }[];
};

export type RecordingMatch = { title: string; durationS: number | null };

const TITLE_BRACKETS = /[([（【]([^()[\]（）【】]*)[)\]）】]/g;

// Does a MusicBrainz title match my title? It may add words after it
// ("Love Dive (Sped Up)"), and K-pop titles are often listed in two scripts,
// so the part inside or outside the brackets also counts: "특 (S-Class)"
// matches "S-Class" and "특".
function titleMatches(mbTitle: string, key: string): boolean {
  const full = matchKey(mbTitle);
  if (full === key || full.startsWith(key)) return true;
  const inside = [...mbTitle.matchAll(TITLE_BRACKETS)].map((m) => m[1]);
  const outside = mbTitle.replace(TITLE_BRACKETS, " ");
  return [outside, ...inside].some((part) => matchKey(part) === key);
}

// A recording by this artist with this title. The artist must match one of
// the credited names; the title may have extra words ("삐딱하게 (Crooked)")
// or be listed in two scripts ("특 (S-Class)").
export async function findRecording(artist: string, title: string): Promise<RecordingMatch | null> {
  const { recordings = [] } = await search<{ recordings?: MbRecording[] }>(
    "recording",
    `recording:${phrase(title)} AND artist:${phrase(artist)}`,
  );
  const a = matchKey(artist);
  const t = matchKey(title);
  const hit = recordings.find((r) => {
    if (r.score < 90) return false;
    const names = (r["artist-credit"] ?? []).flatMap((c) => [c.name, c.artist.name, c.artist["sort-name"]]);
    return names.some((n) => matchKey(n) === a) && titleMatches(r.title, t);
  });
  if (!hit) return null;
  return { title: hit.title, durationS: hit.length ? Math.round(hit.length / 1000) : null };
}

// A recording by its MBID (from ListenBrainz's match), or null if
// MusicBrainz no longer has it.
export async function getRecording(mbid: string): Promise<RecordingMatch | null> {
  const r = await request<{ title: string; length?: number | null }>(`recording/${mbid}`, {});
  if (!r) return null;
  return { title: r.title, durationS: r.length ? Math.round(r.length / 1000) : null };
}

export type MbTag = { name: string; count: number };
// country: ISO code of where the artist is from ("KR", "ID"), when known.
export type ArtistInfo = { name: string; tags: MbTag[]; country: string | null };

// An artist's genres and tags (votes, strongest first) and country. By MBID
// when ListenBrainz matched one, else by name (exact matches only).
export async function getArtistInfo(
  by: { mbid: string } | { name: string; titles: string[] },
): Promise<ArtistInfo | null> {
  const mbid = "mbid" in by ? by.mbid : (await findArtist(by.name, by.titles))?.id;
  if (!mbid) return null;
  const a = await request<{ name: string; country?: string | null; genres?: MbTag[]; tags?: MbTag[] }>(
    `artist/${mbid}`,
    { inc: "genres+tags" },
  );
  if (!a) return null;
  // Genres are tags too, so the same name can come twice; keep the higher count.
  const best = new Map<string, MbTag>();
  for (const t of [...(a.genres ?? []), ...(a.tags ?? [])]) {
    const k = t.name.toLowerCase();
    if (!best.has(k) || best.get(k)!.count < t.count) best.set(k, { name: t.name, count: t.count });
  }
  const tags = [...best.values()].sort((x, y) => y.count - x.count);
  return { name: a.name, tags, country: a.country ?? null };
}
