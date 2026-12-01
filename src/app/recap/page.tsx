import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Cover, Sticker } from "@/components/ui";
import { getRecapMonths } from "@/lib/data";
import { monthLabel } from "@/lib/recap";
import { wibDateString } from "@/lib/time";

// The recap picker: one card per month with plays, newest first. Each card
// opens that month's slideshow (/recap/YYYY-MM).
export default function RecapIndex() {
  return (
    <div className="recap-slide recap-safe-top recap-safe-bottom min-h-screen px-5 sm:px-6" data-tone="dark" style={{ background: "#1a1f1e" }}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 py-8">
        <header className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <p className="font-display text-lg font-bold tracking-tight text-ink-2">Your listening recaps</p>
            <h1 className="font-display text-[clamp(2.25rem,11vw,3rem)] font-extrabold tracking-tight">Pick a month</h1>
          </div>
          <Link href="/" className="text-sm text-ink-2 underline-offset-4 hover:text-ink hover:underline">
            Back to the dashboard
          </Link>
        </header>
        <Suspense fallback={<p className="text-ink-2">Loading your months…</p>}>
          <Months />
        </Suspense>
      </div>
    </div>
  );
}

async function Months() {
  await connection();
  const months = await getRecapMonths();
  const thisMonth = wibDateString(new Date()).slice(0, 7);

  if (months.length === 0) {
    return <p className="text-ink-2">No recap yet. Once you have some plays, your monthly recaps show up here.</p>;
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {months.map((m, i) => (
        <li key={m.month}>
          <Link
            href={`/recap/${m.month}`}
            className="recap-rise group relative flex items-center gap-4 overflow-hidden rounded-[18px] border-2 border-[#eeeae4]/30 p-4 transition-colors hover:border-[#eeeae4]"
            style={{ animationDelay: `${i * 80}ms` }}
          >
            {m.image_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={m.image_url}
                alt=""
                className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-25 blur-2xl transition-opacity group-hover:opacity-40"
              />
            )}
            <Cover src={m.image_url} name={m.top_artist ?? m.month} size={72} className="relative rounded-full!" />
            <div className="relative min-w-0 flex-1">
              <p className="font-display text-2xl font-extrabold tracking-tight">{monthLabel(m.month)}</p>
              <p className="text-sm text-ink-2">
                {m.plays.toLocaleString("en-US")} plays · {m.artists.toLocaleString("en-US")} artists
              </p>
              {m.top_artist && <p className="truncate text-sm text-ink-2">Top artist: {m.top_artist}</p>}
            </div>
            {m.month === thisMonth && (
              <Sticker tone="lemon" tilt={4} className="relative">
                In progress
              </Sticker>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
