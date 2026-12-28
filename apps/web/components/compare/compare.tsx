"use client";

import { Check, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { best, shortName, tradeoffs } from "@/components/compare/logic";
import { useSchools } from "@/components/compare/use-schools";
import { Marked } from "@/components/compare/marked";
import { SchoolSearch } from "@/components/school-search";
import { Button, IconButton, LinkButton } from "@/components/ui/button";
import { BandBadge, RangeBar } from "@/components/ui/data";
import { FitMark } from "@/components/ui/fit-mark";
import { ImportanceSlider } from "@/components/ui/form";
import { ErrorState, Loading, Skeleton } from "@/components/ui/states";
import { Term } from "@/components/ui/term";
import { toast } from "@/components/ui/toast";
import { track } from "@/lib/api";
import { CATEGORY_LABEL, count, miles, money, percent, residentsOnly, schoolHref, SETTING_LABEL, CONTROL_LABEL, UNKNOWN } from "@/lib/format";
import { cn, replaceAddress } from "@/lib/utils";
import {
  getWorkspace, MAX_COMPARE, setCompare, setStudent, toggleCompare, updateWorkspace, useHydrated, useWorkspace,
} from "@/lib/workspace";
import type { Category, SchoolCard, SchoolProfile, StudentProfile, Weights } from "@/types/api";

const DEFAULT_WEIGHTS: Weights = { cost: 3, academics: 3, outcomes: 2, admissions: 2, location: 2, campus: 1 };
const CATEGORIES = Object.keys(DEFAULT_WEIGHTS) as Category[];

let counted = false;

const parseIds = (param: string) =>
  param.split(",").map(Number).filter((id) => Number.isInteger(id) && id > 0);

/**
 * The URL and the saved compare set stay in step. On arrival a ?schools= list wins and is written to
 * the workspace (with an undo if that replaced something); after that the workspace is the source and
 * the URL follows it. A URL without ids just gets the saved ones.
 *
 * Every entry this page has seen is marked in history.state, so coming back to it with Back or a
 * reload is not an arrival: its ids may be out of date, and the saved set wins.
 */
function useCompareIds(hydrated: boolean, compare: number[]) {
  const param = useSearchParams().get("schools");
  const written = useRef<string | null>(null);
  const saved = compare.join(",");

  useEffect(() => {
    if (!hydrated) return;
    const seen = window.history.state?.compareSeen === true;
    if (param !== null && param !== written.current && !seen) {
      const ids = parseIds(param);
      const before = getWorkspace().compare;
      if (ids.length) {
        updateWorkspace((ws) => setCompare(ws, ids));
        if (before.some((id) => !ids.includes(id))) {
          toast("Showing the colleges from this link.", { undo: () => updateWorkspace((ws) => setCompare(ws, before)) });
        }
      }
    }
    const next = getWorkspace().compare.join(",");
    written.current = next;
    // A fresh object: Next adds its own keys to it and picks up the new URL.
    if ((param ?? "") !== next || !seen) return replaceAddress(next ? `/compare?schools=${next}` : "/compare", { compareSeen: true });
  }, [hydrated, param, saved]);
}

export function Compare() {
  const hydrated = useHydrated();
  const workspace = useWorkspace();
  const { compare, student, list } = workspace;
  useCompareIds(hydrated, compare);

  const [draft, setDraft] = useState<Weights | null>(null);
  const savedWeights = { ...DEFAULT_WEIGHTS, ...student?.weights };
  const weights = draft ?? savedWeights;
  const { cards, cardsKey, profiles, error, retry } = useSchools(compare, draft ? { ...student, weights: draft } : student);

  // Drop ids the server does not know, so they do not hold one of the four places.
  useEffect(() => {
    if (cardsKey && cardsKey === compare.join(",") && compare.some((id) => !cards.has(id))) {
      updateWorkspace((ws) => setCompare(ws, ws.compare.filter((id) => cards.has(id))));
    }
  }, [cards, cardsKey, compare]);

  const shown = compare.flatMap((id) => {
    const card = cards.get(id);
    return card ? [{ card, profile: profiles[id] as SchoolProfile | undefined }] : [];
  });

  useEffect(() => {
    if (shown.length >= 2 && !counted) {
      counted = true;
      track("schools_compared");
    }
  }, [shown.length]);

  function remove(card: SchoolCard) {
    const before = getWorkspace().compare;
    updateWorkspace((ws) => toggleCompare(ws, card.school_id));
    toast(`Removed ${shortName(card.name)} from the comparison`, { undo: () => updateWorkspace((ws) => setCompare(ws, before)) });
  }

  const add = (id: number) => updateWorkspace((ws) => (ws.compare.includes(id) ? ws : toggleCompare(ws, id)));
  const suggestions = list.filter((item) => !compare.includes(item.school_id)).slice(0, 6);
  const loading = !hydrated || (compare.length > 0 && shown.length === 0 && !error);

  return (
    <>
      <h1>Compare</h1>
      {loading ? (
        <Loading label="Loading your comparison…" className="mt-6 space-y-4">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-72 w-full" />
        </Loading>
      ) : (
        <>
          {error && (
            <ErrorState className="mt-6" title="We couldn’t load these colleges" onRetry={retry}>{error.message}</ErrorState>
          )}

          {compare.length < 2 ? (
            <p className="mt-3 max-w-prose text-ink-soft">
              {compare.length === 0
                ? "Put two to four colleges side by side: what you’d pay, whether you can get in, and how graduates do."
                : "Add one more college to see how they differ."}
            </p>
          ) : (
            <Tradeoffs shown={shown} />
          )}

          {compare.length < MAX_COMPARE ? (
            <div className="mt-6 max-w-xl">
              <SchoolSearch label="Add a college to compare" placeholder="Add a college by name" onPick={(school) => add(school.school_id)} />
              {suggestions.length > 0 && (
                <div className="mt-3">
                  <p className="text-sm text-ink-soft" id="from-list">From your list</p>
                  <ul aria-labelledby="from-list" className="mt-1.5 flex flex-wrap gap-2">
                    {suggestions.map((item) => (
                      <li key={item.school_id}>
                        <Button size="sm" onClick={() => add(item.school_id)}>
                          <span className="sr-only">Add </span>{shortName(item.name)}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {compare.length === 0 && suggestions.length === 0 && (
                <LinkButton href="/explore" variant="primary" className="mt-4">Find colleges to compare</LinkButton>
              )}
            </div>
          ) : (
            <p className="mt-6 text-sm text-ink-soft">Four is the most you can compare. Remove one to add another.</p>
          )}

          {shown.length > 0 && (
            <>
              <Table shown={shown} remove={remove} student={student} />
              <WhatIf
                shown={shown}
                weights={weights}
                changed={draft !== null && CATEGORIES.some((key) => draft[key] !== savedWeights[key])}
                answered={student !== null}
                onChange={(category, value) => setDraft({ ...weights, [category]: value })}
                onReset={() => setDraft(null)}
                onKeep={() => {
                  updateWorkspace((ws) => setStudent(ws, { ...ws.student, weights }));
                  setDraft(null);
                  toast("Saved. Your fit scores use these everywhere now.");
                }}
              />
            </>
          )}
        </>
      )}
    </>
  );
}

type Shown = { card: SchoolCard; profile: SchoolProfile | undefined }[];

function Tradeoffs({ shown }: { shown: Shown }) {
  const lines = tradeoffs(shown.map(({ card }) => ({
    name: card.name, cost: card.cost.amount ?? null, graduation: card.graduation_rate,
    earnings: card.median_earnings, major: card.major,
  })));
  return lines.length ? <p className="mt-3 max-w-[46rem] font-display text-xl font-semibold"><Marked>{lines.join(" ")}</Marked></p> : null;
}

type Row = { label: ReactNode; cells: ReactNode[]; wins?: boolean[]; word?: "Lowest" | "Highest" };

const testRange = (profile: SchoolProfile, sat: boolean) => {
  const { sat_reading: reading, sat_math: math, act } = profile.admissions;
  if (!sat) return act;
  return reading && math ? { low: reading.low + math.low, high: reading.high + math.high } : null;
};

const basis = (card: SchoolCard, student: StudentProfile | null) => {
  if (card.cost.amount === null) return null;
  const from = card.cost.basis === "income" ? "For your family income" : "Average of students with aid";
  if (card.cost.out_of_state_added) return `${from}, plus ${money(card.cost.out_of_state_added)} out of state`;
  return residentsOnly(card, student) ? `${from}, in-state only` : from;
};

const Note = ({ children }: { children: ReactNode }) => <span className="mt-0.5 block text-xs text-ink-soft">{children}</span>;
const Value = ({ children }: { children: string }) =>
  children === UNKNOWN ? <span className="text-ink-soft">{UNKNOWN}</span> : <span className="font-display text-lg font-bold tabular-nums">{children}</span>;

function Table({ shown, remove, student }: { shown: Shown; remove: (card: SchoolCard) => void; student: StudentProfile | null }) {
  const sat = student?.sat ?? null;
  const act = student?.act ?? null;
  const budget = student?.max_annual_cost ?? null;
  const hasScore = sat ?? act;
  const hasZip = !!student?.home_zip3;
  const hasMajor = !!student?.major;
  const cards = shown.map((s) => s.card);
  /** A cell that needs the profile shows a placeholder until it arrives. */
  const fromProfile = (render: (profile: SchoolProfile, card: SchoolCard) => ReactNode) =>
    shown.map(({ card, profile }) => (profile ? render(profile, card) : <Skeleton key={card.school_id} className="h-6 w-16" />));
  const values = (pick: (card: SchoolCard) => number | null | undefined) => cards.map(pick);
  const profileValues = (pick: (profile: SchoolProfile) => number | null) => shown.map((s) => (s.profile ? pick(s.profile) : null));
  const number = (list: (number | null | undefined)[], format: (v: number | null | undefined) => string) =>
    list.map((v, i) => <Value key={cards[i].school_id}>{format(v)}</Value>);

  const cost = values((c) => c.cost.amount);
  const debt = profileValues((p) => p.costs.median_debt);
  const graduation = values((c) => c.graduation_rate);
  const graduation4 = profileValues((p) => p.outcomes.graduation_rate_4yr);
  const retention = profileValues((p) => p.outcomes.retention_rate);
  const earnings = values((c) => c.median_earnings);
  const majorPay = values((c) => (c.major?.offered ? c.major.earnings : null));
  const major = cards[0]?.major;
  const useSat = sat !== null || act === null;

  const sections: { title: string; note?: ReactNode; rows: Row[] }[] = [
    {
      title: "What would you pay?",
      rows: [
        {
          label: <>Estimated cost for one year, <Term k="net_price">after grants</Term></>,
          cells: cards.map((c) => <span key={c.school_id}><Value>{money(c.cost.amount)}</Value><Note>{basis(c, student)}</Note></span>),
          wins: best(cost, 1000, true), word: "Lowest",
        },
        {
          label: <>Four years, roughly<Note>This year’s estimate times four</Note></>,
          cells: number(cost.map((v) => (v == null ? null : v * 4)), money),
          wins: best(cost, 1000, true), word: "Lowest",
        },
        ...(budget === null ? [] : [{
          label: <>Against your budget of {money(budget)} a year</>,
          cells: cards.map((c) => {
            const diff = c.cost.budget_difference;
            return <span key={c.school_id}>{diff == null ? <Value>{UNKNOWN}</Value> : diff >= 0 ? `${money(diff)} under` : <span className="text-reach">{money(-diff)} over</span>}</span>;
          }),
        }]),
        {
          label: "Typical federal debt at graduation",
          cells: fromProfile((p) => <Value>{money(p.costs.median_debt)}</Value>),
          wins: best(debt, 2000, true), word: "Lowest",
        },
      ],
    },
    {
      title: "Can you get in?",
      note: hasScore === null ? <><Link className="link" href="/start">Add your SAT or ACT score</Link> to see where you stand.</> : null,
      rows: [
        { label: <><Term k="bands">For you</Term></>, cells: cards.map((c) => <BandBadge key={c.school_id} band={c.chance.band} />) },
        { label: <Term k="admit_rate">Admit rate</Term>, cells: number(values((c) => c.admission_rate), percent) },
        {
          label: <>{useSat ? "SAT" : "ACT"}, <Term k="middle_half">middle half</Term></>,
          cells: fromProfile((p) => {
            if (p.admissions.test_policy === "not_considered") return <span className="text-ink-soft">Doesn’t look at scores</span>;
            const range = testRange(p, useSat);
            return <RangeBar label={useSat ? "SAT" : "ACT"} low={range?.low ?? null} high={range?.high ?? null} min={useSat ? 600 : 10} max={useSat ? 1600 : 36} you={useSat ? sat : act} />;
          }),
        },
      ],
    },
    {
      title: "Does it pay off?",
      note: hasMajor ? null : <><Link className="link" href="/start">Choose a major</Link> to compare pay and debt for what you want to study.</>,
      rows: [
        ...(major ? [
          {
            label: `${major.label} offered`,
            cells: cards.map((c) => <span key={c.school_id}>{c.major?.offered ? "Yes" : <span className="font-semibold text-reach">None reported</span>}</span>),
          },
          {
            label: <>Median pay in {major.label}<Note>Four years after finishing</Note></>,
            cells: cards.map((c) => {
              const m = c.major;
              if (!m?.offered) return <span key={c.school_id} className="text-ink-soft">None reported</span>;
              const diff = m.earnings != null && m.earnings_national != null ? m.earnings - m.earnings_national : null;
              return (
                <span key={c.school_id}>
                  <Value>{money(m.earnings)}</Value>
                  <Note>{diff === null ? null : `${money(Math.abs(diff))} ${diff >= 0 ? "above" : "below"} national median`}</Note>
                </span>
              );
            }),
            wins: best(majorPay, 3000), word: "Highest" as const,
          },
          {
            label: `Typical debt for ${major.label}`,
            cells: cards.map((c) => <Value key={c.school_id}>{c.major?.offered ? money(c.major.debt) : UNKNOWN}</Value>),
            wins: best(values((c) => (c.major?.offered ? c.major.debt : null)), 2000, true), word: "Lowest" as const,
          },
        ] : []),
        {
          label: <>Median pay, all majors<Note>Ten years after starting</Note></>,
          cells: number(earnings, money),
          wins: best(earnings, 3000), word: "Highest",
        },
      ],
    },
    {
      title: "Do students finish?",
      rows: [
        { label: <Term k="graduation_rate">Graduate within six years</Term>, cells: number(graduation, percent), wins: best(graduation, 0.05), word: "Highest" },
        { label: "Graduate within four years", cells: fromProfile((p) => <Value>{percent(p.outcomes.graduation_rate_4yr)}</Value>), wins: best(graduation4, 0.05), word: "Highest" },
        { label: <Term k="retention_rate">Come back for year two</Term>, cells: fromProfile((p) => <Value>{percent(p.outcomes.retention_rate)}</Value>), wins: best(retention, 0.03), word: "Highest" },
      ],
    },
    {
      title: "What is it like there?",
      note: hasZip ? null : <><Link className="link" href="/start">Add your ZIP code</Link> to see how far each one is.</>,
      rows: [
        { label: "Undergraduates", cells: number(values((c) => c.undergraduates), count) },
        { label: "Setting", cells: cards.map((c) => <span key={c.school_id}>{c.setting ? SETTING_LABEL[c.setting] : UNKNOWN}</span>) },
        { label: "Type", cells: cards.map((c) => <span key={c.school_id}>{CONTROL_LABEL[c.control]}</span>) },
        { label: "Students per faculty member", cells: fromProfile((p) => <Value>{p.campus.student_faculty_ratio === null ? UNKNOWN : `${p.campus.student_faculty_ratio} to 1`}</Value>) },
        ...(hasZip ? [{ label: "Distance from home", cells: number(values((c) => c.distance_miles), miles) }] : []),
      ],
    },
    {
      title: "How well does each fit you?",
      rows: [
        {
          label: <Term k="fit">Fit score</Term>,
          cells: cards.map((c) => (c.fit ? <FitMark key={c.school_id} fit={c.fit} className="max-sm:flex-col max-sm:items-start" /> : <Value key={c.school_id}>{UNKNOWN}</Value>)),
          wins: best(values((c) => c.fit?.score), 5), word: "Highest",
        },
        ...CATEGORIES.map((category) => ({
          label: `${CATEGORY_LABEL[category]}, out of 100`,
          cells: cards.map((c) => {
            const score = c.fit?.categories.find((entry) => entry.category === category)?.score;
            return <span key={c.school_id} className={cn(score == null && "text-ink-soft")}>{score == null ? "No data" : Math.round(score)}</span>;
          }),
        })),
      ],
    },
  ];

  const columns = "grid grid-cols-[repeat(var(--n),minmax(0,1fr))] gap-x-3 md:grid-cols-[14rem_repeat(var(--n),minmax(0,1fr))] md:gap-x-6";
  // Phones: each measure is its label on a full line with the colleges side by side under it, so nothing scrolls sideways.
  return (
    <div role="table" aria-label="Side by side comparison" style={{ "--n": shown.length } as CSSProperties} className="mt-8">
      <div role="row" className={cn(columns, "sticky top-14 z-20 border-b border-ink bg-paper py-2 md:top-16")}>
        <div role="columnheader" className="hidden md:block"><span className="sr-only">Measure</span></div>
        {cards.map((card) => (
          <div key={card.school_id} role="columnheader" className="min-w-0">
            <Link href={schoolHref(card)} className="line-clamp-3 text-sm font-semibold leading-tight underline-offset-4 hover:underline md:text-base">
              {shortName(card.name)}
            </Link>
            <span className="flex flex-wrap items-center justify-between gap-x-2">
              <span className="text-xs text-ink-soft">{card.state}</span>
              <IconButton label={`Remove ${shortName(card.name)} from the comparison`} className="-mr-2" onClick={() => remove(card)}>
                <X aria-hidden className="size-4" />
              </IconButton>
            </span>
          </div>
        ))}
      </div>
      {sections.map((section) => (
        <div key={section.title} role="rowgroup">
          <div role="row">
            <div role="cell" className="pb-1 pt-8">
              <h2 className="text-xl">{section.title}</h2>
              {section.note && <p className="mt-1 text-sm text-ink-soft">{section.note}</p>}
            </div>
          </div>
          {section.rows.map((row, i) => (
            <div key={i} role="row" className={cn(columns, "gap-y-1.5 border-b border-rule py-3")}>
              <div role="rowheader" className="col-span-full text-sm font-semibold text-ink-soft md:col-span-1">{row.label}</div>
              {row.cells.map((cell, column) => (
                <div key={cards[column].school_id} role="cell" className="min-w-0 text-sm md:text-base">
                  {cell}
                  {row.wins?.[column] && (
                    <span className="mt-0.5 flex items-center gap-1 text-xs font-bold">
                      <Check aria-hidden strokeWidth={3} className="size-3.5" />
                      {row.word}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function WhatIf({ shown, weights, changed, answered, onChange, onReset, onKeep }: {
  shown: Shown; weights: Weights; changed: boolean; answered: boolean;
  onChange: (category: Category, value: number) => void; onReset: () => void; onKeep: () => void;
}) {
  return (
    <section aria-labelledby="what-if" className="mt-12 border-t border-ink pt-8">
      <h2 id="what-if">What if something else mattered more?</h2>
      <p className="mt-2 max-w-prose text-ink-soft">
        Move a slider and the fit scores change for these colleges. {answered ? "Your saved answers stay as they are unless you keep the change." : "You have not answered the questions yet, so these start from even-handed settings."}
      </p>
      <ul className="mt-5 flex flex-wrap gap-x-10 gap-y-4">
        {shown.map(({ card }) => (
          <li key={card.school_id} className="min-w-0">
            <p className="mb-2 max-w-[11rem] text-sm font-semibold leading-tight">{shortName(card.name)}</p>
            {card.fit && <FitMark fit={card.fit} size="md" />}
          </li>
        ))}
      </ul>
      <p role="status" className="sr-only">
        {shown.map(({ card }) => `${shortName(card.name)} fit ${card.fit?.score ?? "not available"}`).join(", ")}
      </p>
      <div className="mt-6 grid max-w-3xl gap-x-10 gap-y-3 sm:grid-cols-2">
        {CATEGORIES.map((category) => (
          <ImportanceSlider key={category} label={CATEGORY_LABEL[category]} value={weights[category]} onChange={(value) => onChange(category, value)} />
        ))}
      </div>
      <div className="mt-5 flex flex-wrap gap-3">
        <Button variant="primary" disabled={!changed} onClick={onKeep}>Keep these</Button>
        <Button disabled={!changed} onClick={onReset}>Reset</Button>
      </div>
    </section>
  );
}
