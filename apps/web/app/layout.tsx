import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Public_Sans } from "next/font/google";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { SyncAgent } from "@/components/list/sync-agent";
import { LoopMark } from "@/components/logo";
import { AnswersLink, CountVisit, HeaderSearch, TabBar, ThemeToggle, TopNav } from "@/components/shell";
import { Toaster } from "@/components/ui/toast";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

import "./globals.css";

const display = Bricolage_Grotesque({ subsets: ["latin"], axes: ["opsz"], variable: "--font-display" });
const sans = Public_Sans({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME}: what would college cost you?`, template: `%s | ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#11131a" },
  ],
};

// Runs before the first paint, so a dark-mode visitor never sees a white flash. A saved choice wins;
// otherwise the page follows the system, including when it changes while the page is open. It also marks
// a returning student, so prompts meant for first visits do not flash.
const FIRST_PAINT_SCRIPT = `(function(){var m=matchMedia("(prefers-color-scheme: dark)");function s(){var t;try{t=localStorage.getItem("theme")}catch(e){}document.documentElement.dataset.theme=t==="dark"||t==="light"?t:m.matches?"dark":"light"}s();m.addEventListener("change",s);try{var w=JSON.parse(localStorage.getItem("college-explorer"));if(w&&w.student||localStorage.getItem("college-explorer:prompt-dismissed"))document.documentElement.dataset.returning=""}catch(e){}})()`;

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable}`} suppressHydrationWarning>
      <body className="flex min-h-dvh flex-col">
        <script dangerouslySetInnerHTML={{ __html: FIRST_PAINT_SCRIPT }} />
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded focus:bg-pen focus:px-4 focus:py-3 focus:font-semibold focus:text-on-pen">
          Skip to the main content
        </a>
        <header className="sticky top-0 z-30 border-b border-rule bg-paper print:hidden">
          <div className="wrap flex h-14 items-center gap-1 md:h-16 md:gap-3">
            <Link href="/" className="mr-auto flex min-h-touch shrink-0 items-center gap-2 font-display text-lg font-bold tracking-tight md:mr-2">
              <LoopMark className="size-7" />
              College Explorer
            </Link>
            <TopNav />
            <span className="hidden flex-1 md:block" />
            <HeaderSearch />
            <AnswersLink />
            <ThemeToggle className="-mr-3" />
          </div>
        </header>
        {/* Pages render inside this and must not add a <main> of their own. It fills the screen, so the
            footer is never on it to be pushed away while a page loads. */}
        <main id="main" tabIndex={-1} className="min-h-[calc(100dvh-3.5rem)] flex-1 outline-none">
          {/* The key matters: without it React drops the fragment. When a page's code arrives late, React
              retries whatever holds the page, and retrying a plain element while it takes over the server's
              HTML makes it lose its place and rebuild the whole document. */}
          <Fragment key="page">{children}</Fragment>
        </main>
        <SiteFooter />
        <TabBar />
        <Toaster />
        <CountVisit />
        <SyncAgent />
      </body>
    </html>
  );
}

function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-rule pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-8 text-sm text-ink-soft md:pb-10">
      <div className="wrap flex flex-col gap-6 md:flex-row md:justify-between">
        <p className="max-w-[60ch]">
          Data from the US Department of Education’s{" "}
          <a className="link text-ink" href="https://collegescorecard.ed.gov/">College Scorecard</a> and IPEDS. College
          Explorer is not affiliated with the department or with any college.
        </p>
        <nav aria-label="About" className="-my-3 flex flex-wrap gap-x-6 print:hidden">
          {[["/methodology", "How it works"], ["/privacy", "Privacy"], ["https://github.com/codysj/College-Explorer", "Source code"]].map(([href, label]) => (
            <Link key={href} href={href} className="py-3 font-semibold text-ink underline-offset-4 hover:underline">{label}</Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
