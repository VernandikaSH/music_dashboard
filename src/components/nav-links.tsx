"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

const NAV = [
  { href: "/", label: "Overview", match: (p: string) => p === "/" || p.startsWith("/top") || p.startsWith("/artist") || p.startsWith("/track") },
  { href: "/search", label: "Search", match: (p: string) => p.startsWith("/search") },
  { href: "/recent", label: "Recently played", match: (p: string) => p.startsWith("/recent") },
  { href: "/recap", label: "Recap", match: (p: string) => p.startsWith("/recap") },
  { href: "/review", label: "Review", match: (p: string) => p.startsWith("/review") },
  { href: "/merge", label: "Merge", match: (p: string) => p.startsWith("/merge") },
  { href: "/blocklist", label: "Hidden & fixed", match: (p: string) => p.startsWith("/blocklist") || p.startsWith("/fix") },
];

// The pathname is URL data, which on dynamic routes is only known at request
// time, so the highlighted version streams in behind Suspense. The fallback is
// the same links without a highlight.
export function NavLinks() {
  return (
    <Suspense fallback={<Links pathname={null} />}>
      <ActiveLinks />
    </Suspense>
  );
}

function ActiveLinks() {
  return <Links pathname={usePathname()} />;
}

function Links({ pathname }: { pathname: string | null }) {
  return (
    <nav className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 text-sm max-lg:order-2 max-lg:basis-full lg:mx-0 lg:flex-wrap lg:px-0">
      {NAV.map((item) => {
        const active = pathname !== null && item.match(pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`shrink-0 rounded-lg border-2 px-3 py-1 font-medium whitespace-nowrap ${
              active ? "border-outline bg-card text-ink" : "border-transparent text-ink-2 hover:text-ink"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
