// Turns an artist's tags into real genres. Tags came from Last.fm until
// 2026-12 and from MusicBrainz since. They are free-form: they mix genres
// with nationalities ("Korean"), labels ("jyp"), the artist's own name and
// junk ("seen live", "male vocalists"). Only tags on this list count;
// everything else is ignored. Spellings are merged ("Kpop" = "k-pop").
//
// Order matters only for display: an artist's genres keep the tag order
// (strongest tag first).

const GENRES: [genre: string, tags: string[]][] = [
  ["K-pop", ["k-pop", "kpop", "k pop", "korean pop"]],
  ["K-rock", ["k-rock", "krock", "korean rock"]],
  ["K-indie", ["k-indie", "korean indie"]],
  ["K-R&B", ["k-r&b", "k-rnb", "korean r&b", "korean rnb"]],
  ["K-hip hop", ["k-hip hop", "k-hiphop", "khh", "korean hip hop", "korean hip-hop", "k-rap", "korean rap"]],
  ["K-ballad", ["k-ballad", "korean ballad"]],
  ["J-pop", ["j-pop", "jpop", "japanese pop", "japanese"]],
  ["J-rock", ["j-rock", "jrock", "japanese rock"]],
  ["C-pop", ["c-pop", "cpop", "mandopop", "mandarin pop", "chinese pop", "cantopop", "taiwanese", "chinese", "mandarin", "taiwanese pop"]],
  ["Indonesian", ["indonesian", "indonesia", "indonesian pop", "indo pop", "indonesian indie", "indonesia indie", "indonesian rock"]],
  ["Thai pop", ["t-pop", "thai pop", "thai"]],
  ["Pop", ["pop", "dance pop", "dance-pop", "teen pop", "electropop", "synthpop", "synth-pop", "bubblegum pop", "art pop", "power pop"]],
  ["Rock", ["rock", "pop rock", "alternative rock", "alternative", "indie rock", "soft rock", "hard rock", "pop punk", "punk", "emo", "post-rock", "britpop", "grunge"]],
  ["Indie", ["indie", "indie pop", "indie folk", "bedroom pop", "dream pop", "lo-fi", "lofi"]],
  ["R&B", ["rnb", "r&b", "r and b", "rhythm and blues", "contemporary r&b", "alternative r&b", "neo-soul", "neo soul", "soul", "slow jams"]],
  ["Hip hop", ["hip-hop", "hip hop", "hiphop", "rap", "trap"]],
  ["Electronic", ["electronic", "electronica", "edm", "house", "techno", "dance", "electro", "indietronica", "dubstep", "future bass", "drum and bass", "trance"]],
  ["Ballad", ["ballad", "ballads"]],
  ["Folk & acoustic", ["folk", "acoustic", "singer-songwriter", "folk pop"]],
  ["Jazz", ["jazz", "smooth jazz", "jazz pop"]],
  ["Classical", ["classical", "piano", "orchestral", "instrumental"]],
  ["Soundtrack", ["soundtrack", "ost", "k-drama ost", "kdrama ost", "musical", "disney"]],
  ["Anime", ["anime", "anisong"]],
  ["Metal", ["metal", "heavy metal", "metalcore", "nu metal"]],
  ["Country", ["country", "country pop"]],
  ["Latin", ["latin", "reggaeton", "latin pop"]],
  ["Reggae", ["reggae"]],
];

const BY_TAG = new Map(GENRES.flatMap(([genre, tags]) => tags.map((t) => [t, genre] as const)));

// Last.fm scores tags 0–100 relative to the artist's strongest tag. Weak tags
// are a few listeners' opinion. MusicBrainz counts votes instead, and most
// artists have only one or two, so any vote counts there.
export const LASTFM_MIN_COUNT = 10;
export const MUSICBRAINZ_MIN_COUNT = 1;
const MAX_GENRES = 3;

export type Tag = { name: string; count: number };

function normalizeTag(name: string): string {
  return name.toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
}

// [{name: "Korean", count: 100}, {name: "k-pop", count: 84}, {name: "k-rock", count: 47}, ...]
//   -> ["K-pop", "K-rock", "Rock"]
export function genresFromTags(tags: Tag[], minCount = LASTFM_MIN_COUNT): string[] {
  const genres: string[] = [];
  for (const tag of tags) {
    if (tag.count < minCount) continue;
    const genre = BY_TAG.get(normalizeTag(tag.name));
    if (genre && !genres.includes(genre)) genres.push(genre);
    if (genres.length === MAX_GENRES) break;
  }
  return genres;
}

// MusicBrainz has few tags for Indonesian artists and for smaller Asian
// acts, but it knows where an artist is from. The scene genres that stand for
// a country ("Indonesian", "K-pop", ...) come from that:
// - Indonesia: "Indonesian" always, first. On Last.fm it was the strongest
//   tag of nearly every Indonesian artist.
// - the others only when no tag gave a genre at all, because "Korean"
//   doesn't always mean K-pop (K-indie, K-rock, ...) and the tags know better.
const COUNTRY_GENRES: Record<string, string> = {
  KR: "K-pop",
  JP: "J-pop",
  CN: "C-pop",
  TW: "C-pop",
  HK: "C-pop",
  TH: "Thai pop",
};

// genres from the tags + country -> the artist's genres
export function withCountryGenre(genres: string[], country: string | null): string[] {
  if (country === "ID") {
    return ["Indonesian", ...genres.filter((g) => g !== "Indonesian")].slice(0, MAX_GENRES);
  }
  const fallback = country ? COUNTRY_GENRES[country] : undefined;
  return genres.length === 0 && fallback ? [fallback] : genres;
}
