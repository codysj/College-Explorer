"use client";

import { Bookmark, Columns3, Moon, ReceiptText, Search, Sun, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { SchoolSearch } from "@/components/school-search";
import { IconButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { track } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useWorkspaceValue } from "@/lib/workspace";

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/explore", label: "Explore", icon: Search },
  { href: "/list", label: "My list", icon: Bookmark },
  { href: "/compare", label: "Compare", icon: Columns3 },
  { href: "/offers", label: "Offers", icon: ReceiptText },
];

/** How many colleges wait behind a tab. Zero shows nothing. */
function useBadges(): Record<string, number> {
  return {
    "/list": useWorkspaceValue((ws) => ws.list.length),
    "/compare": useWorkspaceValue((ws) => ws.compare.length),
  };
}

const isCurrent = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

export function TopNav() {
  const pathname = usePathname();
  const badges = useBadges();
  return (
    <nav aria-label="Main" className="hidden self-stretch md:flex">
      {NAV.map(({ href, label }) => {
        const current = isCurrent(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className={cn(
              "flex items-center gap-1.5 whitespace-nowrap border-b-[3px] border-t-[3px] border-transparent px-3 text-sm font-semibold",
              current ? "border-b-pen text-pen" : "hover:border-b-line",
            )}
          >
            {label}
            <Badge count={badges[href]} />
          </Link>
        );
      })}
    </nav>
  );
}

export function TabBar() {
  const pathname = usePathname();
  const badges = useBadges();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
      <div className="flex">
        {NAV.map(({ href, label, icon: Icon }) => {
          const current = isCurrent(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 border-t-[3px] pb-[3px] text-xs font-semibold",
                current ? "border-pen text-pen" : "border-transparent text-ink-soft",
              )}
            >
              <span className="relative">
                <Icon aria-hidden className="size-5" strokeWidth={current ? 2.5 : 2} />
                <Badge count={badges[href]} className="absolute -right-4 -top-1" />
              </span>
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

function Badge({ count = 0, className }: { count?: number; className?: string }) {
  if (!count) return null;
  return (
    <span className={cn("rounded-sm bg-pen px-1 text-xs font-bold leading-[1.1rem] tabular-nums text-on-pen", className)}>
      {count}
      <span className="sr-only"> saved</span>
    </span>
  );
}

/** A search box in the header, and a button that opens one where there is no room. */
export function HeaderSearch() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // These pages are built around their own, larger search box.
  if (pathname === "/" || pathname === "/explore") return null;
  return (
    <>
      <SchoolSearch key={pathname} className="hidden w-full max-w-64 lg:block" />
      <IconButton label="Search colleges" className="lg:hidden" onClick={() => setOpen(true)}>
        <Search aria-hidden className="size-5" />
      </IconButton>
      <Dialog open={open} onClose={() => setOpen(false)} title="Find a college" className="sm:max-w-xl">
        {/* Tall enough that the suggestions open inside the sheet. */}
        <div className="min-h-[60dvh] sm:min-h-[26rem]">
          {open && <SchoolSearch autoFocus onNavigate={() => setOpen(false)} />}
        </div>
      </Dialog>
    </>
  );
}

/** The student's answers, or the way in to give them. */
export function AnswersLink() {
  const answered = useWorkspaceValue((ws) => ws.student !== null);
  return (
    <Link href="/start" className="hidden whitespace-nowrap rounded px-3 py-2.5 text-sm font-semibold text-pen hover:bg-pen-tint sm:block">
      {answered ? "My answers" : "Answer questions"}
    </Link>
  );
}

/** Flips light and dark. Choosing what the system already uses goes back to following it. */
export function ThemeToggle({ className }: { className?: string }) {
  function toggle() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    const system = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
      if (next === system) localStorage.removeItem("theme");
      else localStorage.setItem("theme", next);
    } catch {
      // Storage is blocked: the choice lasts until the page is reloaded.
    }
  }
  return (
    <IconButton label="Switch between light and dark" onClick={toggle} className={className}>
      <Moon aria-hidden className="size-5 dark:hidden" />
      <Sun aria-hidden className="hidden size-5 dark:block" />
    </IconButton>
  );
}

let counted = false;

/** Counts one visit per page load, without cookies or an identifier (docs/decisions.md D13). */
export function CountVisit() {
  useEffect(() => {
    if (counted) return;
    counted = true;
    track("visit");
  }, []);
  return null;
}
