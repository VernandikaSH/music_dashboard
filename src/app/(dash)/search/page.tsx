import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { FixLink } from "@/components/fix-link";
import { ArtistLink, TrackLink } from "@/components/ranked-list";
import { Card, Cover, Sticker } from "@/components/ui";
import { searchArtists, searchSongs } from "@/lib/data";
import { withQuery, type SearchParams } from "@/lib/range";

const SONG_LIMIT = 50;
const ARTIST_LIMIT = 8;

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <div className="flex flex-col gap-5">
      <Suspense fallback={<SearchForm q="" />}>
        <Search searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

// A GET form, so every search has its own URL. Keyed on the query: Next keeps
// this page alive between visits, inputs included.
function SearchForm({ q }: { q: string }) {
  return (
    <form key={q} method="get" action="/search" role="search" className="flex gap-2">
      <input
        type="search"
        name="q"
        defaultValue={q}
        autoFocus={!q}
        placeholder="Song or artist, e.g. stray kids s-class"
        aria-label="Search songs and artists"
        autoComplete="off"
        className="min-w-0 flex-1 rounded-xl border-2 border-outline bg-card px-4 py-2.5 outline-none focus:border-cobalt"
      />
      <button
        type="submit"
        className="rounded-xl border-2 border-outline bg-cobalt px-4 py-2.5 font-display font-bold text-on-cobalt"
      >
        Search
      </button>
    </form>
  );
}

async function Search({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await connection();
  const q = first((await searchParams).q)?.trim() ?? "";
  if (!q) {
    return (
      <>
        <SearchForm q="" />
        <p className="text-sm text-muted">
          Search by song title, artist, or both. Names as received from YouTube work too.
        </p>
      </>
    );
  }

  const [songs, artists] = await Promise.all([searchSongs(q, SONG_LIMIT), searchArtists(q, ARTIST_LIMIT)]);
  const here = withQuery("/search", { q });

  return (
    <>
      <SearchForm q={q} />

      {artists.length > 0 && (
        <Card title="Artists">
          <ul className="flex flex-wrap gap-2">
            {artists.map((a) => (
              <li key={a.artist_key}>
                <Link
                  href={`/artist/${encodeURIComponent(a.artist_key)}`}
                  className="flex items-center gap-2 rounded-xl border-2 border-hair py-1 pr-3 pl-1 hover:border-outline"
                >
                  <Cover src={a.image_url} name={a.artist} size={32} />
                  <span className="font-medium">{a.artist}</span>
                  <span className="tabular text-sm text-muted">{a.plays}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card
        title="Songs"
        action={
          songs.length === SONG_LIMIT ? (
            <span className="text-muted">Top {SONG_LIMIT}. Add a word to narrow it down</span>
          ) : null
        }
      >
        {songs.length === 0 ? (
          <p className="py-6 text-sm text-muted">No songs match “{q}”.</p>
        ) : (
          <ul className="divide-y divide-hair">
            {songs.map((s) => (
              <li key={s.track_key} className="flex items-center gap-3 py-2.5">
                <div className={`flex min-w-0 flex-1 items-center gap-3 ${s.hidden ? "opacity-40" : ""}`}>
                  <Cover src={s.image_url} name={s.title} size={40} />
                  <div className="min-w-0">
                    <div className="truncate font-medium">
                      <TrackLink trackKey={s.base_track_key}>{s.title}</TrackLink>
                    </div>
                    <div className="truncate text-sm text-muted">
                      <ArtistLink artistKey={s.artist_key}>{s.artist}</ArtistLink>
                    </div>
                  </div>
                </div>
                {s.hidden && (
                  <Sticker tone="plain" tilt={-3}>
                    Hidden
                  </Sticker>
                )}
                <FixLink kind="track" value={s.track_key} next={here} />
                <span className="tabular w-10 shrink-0 text-right font-display text-lg font-bold sm:w-14">
                  {s.plays}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
