import type { RecentPlay } from "@/lib/data";
import { formatDateTime } from "@/lib/time";
import { BlockButton } from "./block-button";
import { FixLink } from "./fix-link";
import { ArtistLink } from "./ranked-list";
import { Cover, Sticker } from "./ui";

// Shows every play, including hidden ones, so junk is easy to spot and fix.
export function RecentList({
  plays,
  blocked,
  next,
}: {
  plays: RecentPlay[];
  blocked: Set<string>;
  next: string;
}) {
  if (plays.length === 0) {
    return <p className="py-6 text-sm text-muted">No plays yet. Play a song, then press Sync now.</p>;
  }
  return (
    <ul className="divide-y divide-hair">
      {plays.map((p) => {
        const artistBlocked = blocked.has(`artist:${p.artist_key}`);
        const trackBlocked = blocked.has(`track:${p.track_key}`);
        const dimmed = p.is_blocked || p.is_duplicate;
        const fixed = p.artist_clean !== p.artist_raw || p.title_clean !== p.title_raw;
        return (
          // Phones: the time moves under the artist and the buttons to a second line.
          <li key={p.id} className="group flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 sm:flex-nowrap">
            <div className={`flex min-w-0 flex-1 items-center gap-3 ${dimmed ? "opacity-40" : ""}`}>
              <Cover src={p.image_url} name={p.title_clean} size={40} />
              <div className="min-w-0">
                <div className="truncate font-medium">
                  {p.title_clean}
                  {p.title_note && <span className="font-normal text-muted"> ({p.title_note})</span>}
                </div>
                <div className="truncate text-sm text-muted">
                  <ArtistLink artistKey={p.artist_key}>{p.artist_clean}</ArtistLink>
                  {fixed && (
                    <span title="Fixed by hand. This is what the scrobbler sent.">
                      {", "}fixed from {p.artist_raw} – {p.title_raw}
                    </span>
                  )}
                </div>
                <time dateTime={p.played_at} className="tabular block text-xs text-muted sm:hidden">
                  {formatDateTime(p.played_at)}
                </time>
              </div>
            </div>
            {p.is_blocked && <Sticker tone="plain" tilt={-3}>Hidden</Sticker>}
            {p.is_duplicate && <Sticker tone="plain" tilt={3}>Duplicate</Sticker>}
            <div
              className={`flex gap-1 max-sm:order-last max-sm:basis-full max-sm:pl-[52px] ${
                artistBlocked || trackBlocked ? "" : "hover-reveal"
              }`}
            >
              {!artistBlocked && !trackBlocked && <FixLink kind="track" value={p.track_key} next={next} />}
              {!artistBlocked && (
                <BlockButton
                  kind="track"
                  value={p.track_key}
                  label={`${p.artist_clean} – ${p.title_clean}`}
                  blocked={trackBlocked}
                />
              )}
              <BlockButton kind="artist" value={p.artist_key} label={p.artist_clean} blocked={artistBlocked} />
            </div>
            <time dateTime={p.played_at} className="tabular hidden w-36 shrink-0 text-right text-sm text-muted sm:block">
              {formatDateTime(p.played_at)}
            </time>
          </li>
        );
      })}
    </ul>
  );
}
