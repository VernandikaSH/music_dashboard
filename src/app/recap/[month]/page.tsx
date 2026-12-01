import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { RecapShow } from "@/components/recap/recap-show";
import { getRecapMonths, getRecapStats } from "@/lib/data";
import { findPreviews } from "@/lib/previews";
import { candidateSongs, monthLabel, monthRange, MONTH_RE } from "@/lib/recap";
import { wibDateString } from "@/lib/time";

// Full-screen recap for one month (Asia/Jakarta calendar). Outside the (dash)
// group so the slideshow has no dashboard header. Login is still required:
// proxy.ts guards the route and every data read checks the session.
export default function RecapPage({ params }: PageProps<"/recap/[month]">) {
  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 flex items-center justify-center bg-[#1a1f1e] font-display text-xl font-bold text-[#eeeae4]">
          Putting your recap together…
        </div>
      }
    >
      <Recap params={params} />
    </Suspense>
  );
}

async function Recap({ params }: { params: Promise<{ month: string }> }) {
  const { month } = await params;
  if (!MONTH_RE.test(month)) notFound();

  await connection();
  const { from, to } = monthRange(month);
  const [stats, months] = await Promise.all([getRecapStats(from, to), getRecapMonths()]);
  const label = monthLabel(month);

  if (stats.plays === 0) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="font-display text-3xl font-extrabold tracking-tight">No plays in {label}</h1>
        <p className="text-muted">There’s nothing to recap for this month.</p>
        <Link href="/recap" className="text-cobalt underline-offset-4 hover:underline">
          Go to the latest recap
        </Link>
      </div>
    );
  }

  // Previews are looked up now, not stored: Deezer's links expire. Every song
  // a slide might use is looked up, so each slide can fall back to another.
  const previews = await findPreviews(candidateSongs(stats));

  return (
    <RecapShow
      month={month}
      label={label}
      inProgress={wibDateString(new Date()).slice(0, 7) === month}
      stats={stats}
      previews={previews}
      months={months.map((m) => ({ month: m.month, label: monthLabel(m.month) }))}
    />
  );
}
