"use client";

import { ListFilter, SlidersHorizontal, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { SchoolSearch } from "@/components/school-search";
import { answer, answersFor, CATEGORIES, DEFAULT_WEIGHTS, STEPS, type StepKey } from "@/components/start/student";
import { WeightSliders } from "@/components/start/weight-sliders";
import { ZipPrompt } from "@/components/start/zip-input";
import { Button, IconButton, LinkButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { RemovableChip, SegmentedControl, Select } from "@/components/ui/form";
import { EmptyState, ErrorState, Loading, Skeleton } from "@/components/ui/states";
import { toast } from "@/components/ui/toast";
import { ApiError, interpretQuery, searchSchools, track } from "@/lib/api";
import { count } from "@/lib/format";
import { cn, isPersonal } from "@/lib/utils";
import { setStudent, updateWorkspace, useHydrated, useWorkspaceValue } from "@/lib/workspace";
import type { InterpretResponse, Meta, SearchRequest, SortKey, StudentProfile } from "@/types/api";

import { FilterBar, FilterForm, MilesSelect } from "./filter-panel";
import { chipsFor, readUrl, SORT_LABEL, withFilters, writeUrl, type Chip, type ExploreState, type Filters, type View } from "./filters";
import { useSearch } from "./hooks";
import { Results, ResultsSkeleton } from "./results";

const CollegeMap = dynamic(() => import("./college-map"), { ssr: false, loading: () => <MapSkeleton /> });

const MapSkeleton = () => (
  <Loading label="Loading the map…" className="grid gap-x-8 gap-y-5 border-t border-ink pt-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
    <Skeleton className="aspect-[975/610] w-full" />
    <div className="space-y-4 lg:pl-8"><Skeleton className="h-8 w-full" /><Skeleton className="h-6 w-4/5" /><Skeleton className="h-6 w-1/2" /></div>
  </Loading>
);

const PAGE_SIZE = 20;
const NOT_USED = "Not used: ";
const PROMPT_KEY = "college-explorer:prompt-dismissed";

/** Phrases already read, so the back button is instant. */
const readings = new Map<string, InterpretResponse>();

function useReading(q: string) {
  const [, rerender] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const known = !q || readings.has(q);
  useEffect(() => {
    if (known || failed === q) return;
    const controller = new AbortController();
    interpretQuery(q, controller.signal).then(
      (reading) => { readings.set(q, reading); rerender((n) => n + 1); },
      () => { if (!controller.signal.aborted) setFailed(q); },
    );
    return () => controller.abort();
  }, [q, known, failed]);
  return { reading: readings.get(q) ?? null, waiting: !known, failed: !known && failed === q, retry: () => setFailed(null) };
}

/** The search in the address right now. Two changes can land before the next render, so handlers read this. */
const address = () => readUrl(new URLSearchParams(window.location.search));

export function Explore({ meta }: { meta: Meta | null }) {
  const params = useSearchParams();
  const url = useMemo(() => readUrl(new URLSearchParams(params)), [params]);
  const student = useWorkspaceValue((ws) => ws.student);
  const hydrated = useHydrated();
  // A phrase with a score or an income in it works like `q` but stays out of the address, which gets
  // only the filters it turned into. Null until the address has been checked for one.
  const [phrase, setPhrase] = useState<string | null>(null);
  const { reading, waiting, failed, retry: retryReading } = useReading(phrase || url.q);
  const ready = hydrated && phrase !== null && !waiting;

  useEffect(() => {
    const now = address();
    const sent = new URLSearchParams(window.location.hash.slice(1)).get("q")?.trim().slice(0, 200);
    const personal = sent || (isPersonal(now.q) ? now.q : "");
    // Keeps the router's own state on this entry: it may not be listening yet on a first load.
    if (personal) window.history.replaceState(window.history.state, "", writeUrl({ ...now, q: "" }));
    setPhrase((known) => known || personal);
  }, []);
  useEffect(() => {
    if (phrase && reading) window.history.replaceState(null, "", writeUrl({ ...address(), q: "", filters: withFilters({}, reading.filters), sort: reading.sort ?? null }));
  }, [phrase, reading]);

  const filters = useMemo(() => withFilters(reading?.filters ?? {}, url.filters), [reading, url.filters]);
  const majorLabel = useCallback((slug: string) => meta?.majors.find((major) => major.slug === slug)?.label ?? slug.replaceAll("-", " "), [meta]);
  const chips = useMemo(() => chipsFor(filters, majorLabel), [filters, majorLabel]);

  // Someone looking for a name wants the main campus first. Without answers, "fit" ranks for a student
  // who skipped every question: price, graduation, and pay at their usual weights.
  const usual: SortKey = filters.name ? "size" : "fit";
  const wantedSort = url.sort ?? reading?.sort ?? usual;
  const needsZip = hydrated && !student?.home_zip3 && (Boolean(filters.max_distance_miles) || wantedSort === "distance");
  const sort: SortKey = wantedSort === "distance" && !student?.home_zip3 ? usual : wantedSort;

  // A major in the filters is the one being looked at, so prices, pay, and fit follow it.
  const viewer = useMemo<StudentProfile | null>(
    () => student && (filters.major ? { ...student, major: filters.major } : student), [student, filters.major],
  );
  const mapped = url.view === "map";
  const request = useMemo<SearchRequest>(() => ({
    // Without a home ZIP every distance is unknown and nothing would match.
    filters: student?.home_zip3 ? filters : withFilters(filters, { max_distance_miles: null }),
    student: viewer ?? {}, sort,
    ...(mapped ? { page: 1, page_size: 1, include_points: true } : { page: url.page, page_size: PAGE_SIZE }),
  }), [filters, student?.home_zip3, viewer, sort, mapped, url.page]);
  // Nothing is asked until the student's answers are read, or an unranked list would flash first.
  const { data, loading, error, retry } = useSearch(ready ? request : null);

  const filterKey = JSON.stringify(filters);
  useEffect(() => {
    if (ready && filterKey !== "{}") track("search");
  }, [filterKey, ready]);

  /* ---------- Changing the search ---------- */

  const results = useRef<HTMLHeadingElement>(null);
  // Everything done in one menu or sheet is one step for the back button.
  const editing = useRef(false);
  const startEditing = useCallback(() => { editing.current = false; }, []);

  const go = (next: Partial<ExploreState>, replace = false) => {
    window.history[replace ? "replaceState" : "pushState"](null, "", writeUrl({ ...address(), page: 1, ...next }));
  };
  /** Changes some filters and keeps the others. Null clears them all. */
  const change = (patch: Partial<Filters> | null, replace = false) => {
    const now = address();
    const read = readings.get(now.q);
    const next = patch ? withFilters({ ...read?.filters, ...now.filters }, patch) : {};
    setPhrase("");
    go({ q: "", filters: next, sort: now.sort ?? read?.sort ?? null }, replace);
  };
  const changeInPanel = (patch: Partial<Filters> | null) => {
    change(patch, editing.current);
    editing.current = true;
  };
  const search = (q: string) => {
    if (q && q === phrase) return;
    const personal = isPersonal(q);
    go({ q: personal ? "" : q, filters: {}, sort: null });
    setPhrase(personal ? q : "");
  };
  const turnPage = (page: number) => {
    go({ page });
    results.current?.focus({ preventScroll: true });
    results.current?.scrollIntoView({ block: "start" });
  };

  /* ---------- Panels ---------- */

  const [sheet, setSheet] = useState(false);
  const [weighing, setWeighing] = useState<boolean | null>(null);
  // Open to begin with where there is room for the sliders and the list together.
  const showWeights = weighing ?? (hydrated && student !== null && !mapped && window.matchMedia("(min-width: 768px)").matches);
  useEffect(() => {
    const onBack = () => { setSheet(false); setPhrase(""); };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);

  const adjusted = CATEGORIES.some(({ key }) => (student?.weights?.[key] ?? DEFAULT_WEIGHTS[key]) !== DEFAULT_WEIGHTS[key]);

  const sliders = useRef<HTMLElement>(null);
  const openSliders = () => {
    setWeighing(!showWeights);
    // Next frame, once the panel is there to scroll to.
    if (!showWeights) requestAnimationFrame(() => sliders.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  const here = writeUrl(url).replace(/^\//, "");
  const stepHref = (step: StepKey) => `/start?step=${step}&back=${encodeURIComponent(here)}`;
  const total = data?.total ?? null;
  const totalText = total === null ? "Colleges" : `${count(total)} ${total === 1 ? "college" : "colleges"}`;
  const panel = { filters, onChange: changeInPanel, student, meta, stepHref };
  // Safari 16 has no popovers, so its wide screens get the sheet that phones use.
  const menus = !hydrated || "popover" in HTMLElement.prototype;

  return (
    <>
      <div className="grid gap-x-10 gap-y-4 lg:grid-cols-[auto_minmax(0,1fr)]">
        <h1 className="text-3xl md:text-3xl lg:pt-2">Explore colleges</h1>
        <div>
          <SchoolSearch
            size="lg" label="Search by name or describe what you want" placeholder="A college, or what you want" defaultValue={phrase || url.q}
            onSearch={search}
          />
          <div role="status">{reading && <NotUsed reading={reading} />}</div>
          {ready && reading && <OfferAnswers profile={reading.profile} student={student} onUse={() => results.current?.focus({ preventScroll: true })} />}
        </div>
      </div>

      <div className={cn("mt-5 hidden", menus && "md:block")}><FilterBar {...panel} onOpen={startEditing} /></div>
      <div className={cn("mt-4 flex gap-2", menus && "md:hidden")}>
        <Button className="flex-1 px-3" onClick={() => { startEditing(); setSheet(true); }}>
          <ListFilter aria-hidden className="size-4" />Filters{chips.length > 0 && <span className="tabular-nums text-pen">{chips.length}<span className="sr-only"> on</span></span>}
        </Button>
        <Button className="flex-1 px-3" aria-expanded={showWeights} onClick={openSliders}>
          <SlidersHorizontal aria-hidden className="size-4" />What matters
        </Button>
      </div>
      <Dialog
        open={sheet} onClose={() => setSheet(false)} title="Filters"
        footer={
          <>
            {chips.length > 0 && <Button variant="quiet" onClick={() => changeInPanel(null)}>Clear all</Button>}
            <Button variant="primary" className="flex-1" onClick={() => setSheet(false)}>
              {total === null || needsZip ? "Show colleges" : total === 0 ? "No colleges match" : `Show ${totalText}`}
            </Button>
          </>
        }
      >
        {sheet && <FilterForm {...panel} />}
      </Dialog>

      {chips.length > 0 && (
        <ul aria-label="Filters that are on" className="mt-4 flex flex-wrap items-center gap-2">
          {chips.map((chip) => (
            <li key={chip.id}>
              {chip.miles
                ? <MilesChip chip={chip} onRemove={() => change(chip.off)} onMiles={(miles) => change({ [chip.miles!.key]: miles })} />
                : <RemovableChip onRemove={() => change(chip.off)}>{chip.label}</RemovableChip>}
            </li>
          ))}
          {chips.length > 1 && <li><Button variant="quiet" size="sm" onClick={() => change(null)}>Clear all</Button></li>}
        </ul>
      )}

      <ZipPrompt
        needed={needsZip} className="mt-5 border-l-4 border-pen bg-wash px-4 py-4"
        title={<p className="mb-3 font-semibold">Where is home? We need it to measure distance.</p>}
      />

      {ready && (student || showWeights) && (
        // On phones the open sliders stay put while the list scrolls under them, so the reordering can be seen.
        <section ref={sliders} aria-labelledby="matters" className={cn("mt-5 scroll-mt-14 border-y border-rule bg-paper py-3", showWeights && "max-md:z-20 max-md:-mx-4 max-md:px-4 max-md:pb-1 max-md:[@media(min-height:500px)]:sticky max-md:[@media(min-height:500px)]:top-14")}>
          <div className="flex flex-wrap items-center justify-between gap-x-6">
            <h2 id="matters" className={cn("text-base md:text-base", !showWeights && "max-md:sr-only")}>What matters to you</h2>
            <Answers student={student} majorLabel={majorLabel} stepHref={stepHref} className={showWeights ? "max-md:hidden" : undefined} />
            <div className={cn("-mr-3 flex", !showWeights && "max-md:hidden")}>
              {showWeights && adjusted && <Button variant="quiet" size="sm" onClick={() => answer({ weights: { ...DEFAULT_WEIGHTS } })}>Reset</Button>}
              <Button variant="quiet" size="sm" aria-expanded={showWeights} onClick={() => setWeighing(!showWeights)}>
                {showWeights ? "Hide sliders" : "Show sliders"}
              </Button>
            </div>
          </div>
          {showWeights && <WeightSliders stepHref={stepHref} className="mt-1 grid grid-cols-2 gap-x-4 text-sm md:grid-cols-3 md:gap-x-6 xl:grid-cols-6" />}
        </section>
      )}
      {/* In the server's page too, so it does not push the list down when it arrives. The layout's script
          marks a returning student before the first paint, who should not see it flash by. */}
      {!student && !showWeights && <QuestionsPrompt className={ready ? undefined : "[html[data-returning]_&]:invisible"} />}

      <div className="mb-3 mt-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h2 id="results" ref={results} tabIndex={-1} className="scroll-mt-20 text-xl outline-none md:text-xl">{ready ? totalText : "Colleges"}</h2>
          {!student && sort === "fit" && !mapped && total !== 0 && <p className="mt-1 max-w-[60ch] text-sm text-ink-soft">Best overall value first: price, graduation, and pay, counted together.</p>}
          {data && data.excluded_for_missing_data > 0 && <LeftOut missing={data.excluded_for_missing_data} chips={chips} />}
        </div>
        <div className="flex items-end gap-3 max-sm:w-full">
          {!mapped && (
            <Select label={<span className="sr-only">Sort by</span>} className="flex-1 sm:w-60 [&_label]:mb-0" value={sort} onChange={(event) => go({ sort: event.target.value as SortKey })}>
              {(Object.keys(SORT_LABEL) as SortKey[])
                .filter((key) => key !== "distance" || student?.home_zip3)
                .map((key) => <option key={key} value={key}>{key === "fit" && !student ? "Best overall value" : SORT_LABEL[key]}</option>)}
            </Select>
          )}
          <SegmentedControl<View>
            legend="View" hideLegend options={[{ value: "list", label: "List" }, { value: "map", label: "Map" }]} value={url.view}
            onChange={(view) => go({ view })} className="w-32 max-sm:ml-auto"
          />
        </div>
      </div>
      <p role="status" className="sr-only">{ready && !loading && data ? `${totalText}.${student && data.results[0]?.fit && sort === "fit" ? ` Best fit: ${data.results[0].name}, ${data.results[0].fit.score} out of 100.` : ""}` : ""}</p>

      {failed ? <SearchError error={null} onRetry={retryReading} />
        : error ? <SearchError error={error} onRetry={retry} />
        : !ready || !data ? mapped ? <MapSkeleton /> : <ResultsSkeleton />
        : data.total === 0 ? <NothingFound chips={chips} request={request} onChoose={(chip) => change(chip.off)} onClear={() => change(null)} />
        : mapped ? data.points ? <CollegeMap points={data.points} total={data.total} home={data.home} student={viewer} /> : <MapSkeleton />
        : data.results.length === 0 ? <PastTheEnd onBack={() => turnPage(1)} loading={loading} />
        : (
          <>
            <Results
              schools={data.results} student={viewer} major={viewer?.major ?? filters.major ? majorLabel((filters.major ?? viewer?.major)!) : null}
              sort={sort} onSort={(next) => go({ sort: next })} stale={loading}
            />
            <Pages page={data.page} pages={Math.ceil(data.total / PAGE_SIZE)} onTurn={turnPage} />
          </>
        )}
    </>
  );
}

/* ---------- Pieces ---------- */

/** Words in the phrase that did nothing. The ones that did are the chips. */
function NotUsed({ reading: { terms, sort, profile } }: { reading: InterpretResponse }) {
  // A score or income we can read has its own line, which offers to use it.
  const offered = ({ text, label }: InterpretResponse["terms"][number]) =>
    (/\bsat\b/i.test(text) ? profile.sat : /\bact\b/i.test(text) ? profile.act : label.includes("income") ? profile.income : null) != null;
  const skipped = terms.filter((term) => term.label.startsWith(NOT_USED) && !offered(term));
  if (!skipped.length) return null;
  const why = (label: string) => (label.endsWith("did not understand this") ? "" : ` (${label.slice(NOT_USED.length)})`);
  return (
    <p className="mt-2 text-sm text-ink-soft">
      We didn’t use: {skipped.map((term) => term.text + why(term.label)).join(", ")}.
      {skipped.length === terms.length && !sort && " So these are all the colleges. Try a name, a major, a state, or a price."}
    </p>
  );
}

/** What the phrase said about the student. It changes the ranking only if they add it to their answers. */
function OfferAnswers({ profile, student, onUse }: { profile: InterpretResponse["profile"]; student: StudentProfile | null; onUse: () => void }) {
  const fresh = (["sat", "act", "income"] as const).filter((key) => profile[key] != null && profile[key] !== student?.[key]);
  if (!fresh.length) return null;
  const pick = (from: Partial<StudentProfile> | null) => Object.fromEntries(fresh.map((key) => [key, from?.[key] ?? null])) as Partial<StudentProfile>;
  const said = (["scores", "money"] as const).flatMap((step) => answersFor(step, pick(profile), String));
  return (
    <Button
      variant="quiet" size="sm" className="-ml-3 mt-1 text-left text-pen"
      onClick={() => {
        const before = pick(student);
        answer(pick(profile));
        // This button is about to go, so the keyboard needs somewhere to be.
        onUse();
        toast("Added to your answers", { undo: () => answer(before) });
      }}
    >
      Use {said.join(" and ").replace("Income", "income")} in my answers
    </Button>
  );
}

function MilesChip({ chip, onRemove, onMiles }: { chip: Chip; onRemove: () => void; onMiles: (miles: number) => void }) {
  const { value, from, key } = chip.miles!;
  return (
    <span className="inline-flex min-h-[36px] items-center gap-1 rounded border border-pen bg-pen-tint pl-3 text-sm font-medium text-pen">
      Within <MilesSelect value={value} label={`Miles from ${from}`} max={key === "near_miles" ? 500 : 6000} onChange={onMiles} /> miles of {from}
      <IconButton label={`Remove ${chip.label}`} className="-my-1 size-9 text-pen hover:bg-transparent hover:text-pen" onClick={onRemove}><X aria-hidden className="size-4" /></IconButton>
    </span>
  );
}

/** Which answers the ranking uses, each a way to change it, and what is still missing. */
function Answers({ student, majorLabel, stepHref, className }: { student: StudentProfile | null; majorLabel: (slug: string) => string; stepHref: (step: StepKey) => string; className?: string }) {
  const used = (step: StepKey) => answersFor(step, student, majorLabel).length > 0;
  // The money answers are named and not shown: this line is on screen whenever a phone is passed around.
  const said: [StepKey, ReactNode][] = STEPS.filter(({ key }) => used(key) && key !== "priorities")
    .map(({ key }) => [key, key === "money" ? (student?.income ? "family income" : "budget") : key === "campus" ? "campus wishes" : answersFor(key, student, majorLabel)[0]]);
  const unsaid = ([["major", "a major"], ["home", "your state"], ["money", "family income"], ["scores", "test scores"]] as [StepKey, string][])
    .filter(([key]) => (key === "money" ? !student?.income : !used(key)));
  return (
    <p className={cn("mr-auto text-sm text-ink-soft", className)}>
      {said.length > 0 && <>Ranked with {said.map(([key, label], index) => <span key={key}>{index > 0 && ", "}<Answer href={stepHref(key)}>{label}</Answer></span>)}. </>}
      {unsaid.length > 0 && <>Not counted yet: {unsaid.map(([key, label], index) => <span key={key}>{index > 0 && ", "}<Answer href={stepHref(key)}>{label}</Answer></span>)}.</>}
    </p>
  );
}

const Answer = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="link inline-block py-1 max-md:py-2">{children}</Link>
);

/** One quiet way in for someone who has not answered anything. Stays away once dismissed. */
function QuestionsPrompt({ className }: { className?: string }) {
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(PROMPT_KEY) !== null);
    } catch {
      // Storage is blocked, so nothing was remembered.
    }
  }, []);
  if (dismissed) return null;
  return (
    <aside aria-label="Rank these for you" className={cn("mt-5 flex items-start gap-3 border-y border-rule py-3 sm:items-center", className)}>
      <p className="min-w-0 flex-1 text-sm">
        <strong className="font-semibold">Prices here are averages, and yours could be very different.</strong>{" "}
        <span className="text-ink-soft">Answer a few questions to see your own, and every college ranked for you.</span>
        <LinkButton href="/start" variant="primary" size="sm" className="mt-3 flex w-fit sm:hidden">Answer questions</LinkButton>
      </p>
      <LinkButton href="/start" variant="primary" size="sm" className="max-sm:hidden">Answer questions</LinkButton>
      <IconButton
        label="Dismiss" className="-mr-3 -mt-2 sm:mt-0"
        onClick={() => {
          setDismissed(true);
          try {
            localStorage.setItem(PROMPT_KEY, "1");
          } catch {
            // Storage is blocked: it stays away until the next visit.
          }
        }}
      >
        <X aria-hidden className="size-5" />
      </IconButton>
    </aside>
  );
}

/** A filter can only check what a college publishes. Say so instead of quietly dropping schools. */
function LeftOut({ missing, chips }: { missing: number; chips: Chip[] }) {
  const needs = [...new Set(chips.flatMap((chip) => chip.needs ?? []))];
  const list = needs.length > 1 ? `${needs.slice(0, -1).join(", ")} or ${needs.at(-1)}` : needs[0] ?? "what you filtered on";
  return (
    <p className="mt-1 max-w-[60ch] text-sm text-ink-soft">
      {count(missing)} more {missing === 1 ? "is" : "are"} left out because {missing === 1 ? "it doesn’t" : "they don’t"} publish {list}. Take off that filter to see {missing === 1 ? "it" : "them"}.
    </p>
  );
}

/** Tries the search again without each filter, and offers the ones that would bring back the most. */
function NothingFound({ chips, request, onChoose, onClear }: { chips: Chip[]; request: SearchRequest; onChoose: (chip: Chip) => void; onClear: () => void }) {
  const [found, setFound] = useState<{ chip: Chip; total: number }[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all(chips.slice(0, 8).map(async (chip) => {
      const { total } = await searchSchools({ ...request, filters: withFilters(request.filters ?? {}, chip.off), page: 1, page_size: 1, include_points: false }, { signal: controller.signal });
      return { chip, total };
    })).then(
      (all) => setFound(all.filter(({ total }) => total > 0).sort((a, b) => b.total - a.total).slice(0, 3)),
      () => { if (!controller.signal.aborted) setFound([]); },
    );
    return () => controller.abort();
  }, [chips, request]);
  return (
    <EmptyState
      title="No college matches all of that"
      action={
        <>
          {found?.map(({ chip, total }) => (
            <Button key={chip.id} onClick={() => onChoose(chip)}>Drop “{chip.label}”: {count(total)} {total === 1 ? "college" : "colleges"}</Button>
          ))}
          <Button variant="quiet" onClick={onClear}>Clear all filters</Button>
        </>
      }
    >
      {found?.length === 0 ? "No single filter is the cause, so start over with fewer of them." : "Taking off one filter would bring some back."}
    </EmptyState>
  );
}

const PastTheEnd = ({ onBack, loading }: { onBack: () => void; loading: boolean }) =>
  loading ? <ResultsSkeleton /> : (
    <EmptyState title="There is no page that far on" action={<Button onClick={onBack}>Go to the first page</Button>} />
  );

function SearchError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const refused = error instanceof ApiError && error.status === 422;
  if (!refused) return <ErrorState title="The colleges didn’t load" onRetry={onRetry}>We couldn’t reach our server. Your answers and list are safe on this device. Check your connection and try again.</ErrorState>;
  // Only possible if a saved answer is one the API no longer accepts.
  return (
    <div role="alert">
      <EmptyState title="One of your saved answers isn’t working" action={<><LinkButton href="/start">Check my answers</LinkButton><Button variant="quiet" onClick={() => updateWorkspace((ws) => setStudent(ws, null))}>Search without them</Button></>}>
        Your list is not affected.
      </EmptyState>
    </div>
  );
}

function Pages({ page, pages, onTurn }: { page: number; pages: number; onTurn: (page: number) => void }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-4 sm:justify-center sm:gap-6">
      <Button disabled={page <= 1} onClick={() => onTurn(page - 1)}>Previous</Button>
      <p className="text-sm tabular-nums text-ink-soft">Page {page} of {count(pages)}</p>
      <Button disabled={page >= pages} onClick={() => onTurn(page + 1)}>Next</Button>
    </nav>
  );
}
