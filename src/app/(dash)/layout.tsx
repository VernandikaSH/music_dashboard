import Link from "next/link";
import { NavLinks } from "@/components/nav-links";
import { ThemeToggle } from "@/components/theme-toggle";
import { logout } from "../actions";

export default function DashLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      {/* Below lg the nav gets its own full-width row that scrolls sideways;
          from lg it sits between the title and the controls. */}
      <header className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 pt-5 pb-2 sm:pt-6">
        <Link href="/" className="font-display text-xl font-extrabold tracking-tight sm:text-2xl">
          Listening Tracker
        </Link>
        <NavLinks />
        <div className="ml-auto flex items-center gap-4 max-lg:order-1 lg:order-last">
          <ThemeToggle />
          <form action={logout}>
            <button type="submit" className="text-sm text-muted hover:text-ink">
              Log out
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-4 pb-12">{children}</main>
    </>
  );
}
