"use client";

import { Printer } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { shortName } from "@/components/compare/logic";
import { useSchools } from "@/components/compare/use-schools";
import { aidQuestions } from "@/components/offers/questions";
import { SchoolSearch } from "@/components/school-search";
import { Button } from "@/components/ui/button";
import { Stat } from "@/components/ui/data";
import { Input, NumberInput, SegmentedControl } from "@/components/ui/form";
import { ErrorState, Loading, Skeleton } from "@/components/ui/states";
import { Term } from "@/components/ui/term";
import { toast } from "@/components/ui/toast";
import { track } from "@/lib/api";
import { money, percent, schoolHref } from "@/lib/format";
import { DEFAULT_COST_GROWTH, FEDERAL_LOAN_RATE, PAYOFF_YEARS, summarizeOffer, type OfferSummary } from "@/lib/offers";
import { cn } from "@/lib/utils";
import {
  addItems, EMPTY_OFFER, getWorkspace, isListed, MAX_LIST, newItem, setOffer, updateWorkspace, useHydrated, useWorkspace,
  type ListItem, type Offer,
} from "@/lib/workspace";
import type { SchoolCard, SchoolProfile, StudentProfile } from "@/types/api";

let counted = false;

type Estimate = { amount: number; note: string } | null;

/** Our published yearly cost, moved to out-of-state tuition where that applies. */
function estimateCost(profile: SchoolProfile | undefined, student: StudentProfile | null): Estimate {
  if (!profile) return null;
  const { cost_of_attendance: cost, tuition_in_state: inState, tuition_out_of_state: outState } = profile.costs;
  if (cost === null) return null;
  const year = profile.reporting_years.cost ? ` for ${profile.reporting_years.cost}` : "";
  if (profile.control === "private") return { amount: cost, note: `published cost${year}` };
  const home = student?.home_state;
  if (!home) return { amount: cost, note: `published in-state cost${year}. Out of state costs more; tell us your home state` };
  if (home === profile.state) return { amount: cost, note: `published in-state cost${year}` };
  if (inState === null || outState === null) return null;
  return { amount: cost + Math.max(0, outState - inState), note: `published cost${year}, with out-of-state tuition added` };
}

type Entry = {
  item: ListItem;
  name: string;
  offer: Offer;
  /** The offer with our estimate standing in for a blank cost. */
  effective: Offer;
  estimate: Estimate;
  summary: OfferSummary;
  salary: { amount: number; what: string } | null;
  complete: boolean;
};

function salaryFor(card: SchoolCard | undefined, profile: SchoolProfile | undefined): Entry["salary"] {
  if (card?.major?.earnings != null) {
    return { amount: card.major.earnings, what: `${card.major.label} graduates of this college, four years after finishing` };
  }
  const all = profile?.outcomes.median_earnings ?? card?.median_earnings;
  return all == null ? null : { amount: all, what: "all graduates of this college, ten years after starting" };
}

const hasLetter = (item: ListItem) => item.offer !== null || item.status === "accepted" || item.status === "committed";

export function Offers() {
  const hydrated = useHydrated();
  const { list, student, sync } = useWorkspace();
  const [rate, setRate] = useState((FEDERAL_LOAN_RATE.rate * 100).toFixed(2));
  const [growth, setGrowth] = useState(String(DEFAULT_COST_GROWTH * 100));

  const letters = list.filter(hasLetter);
  const { cards, profiles, error, retry } = useSchools(letters.map((item) => item.school_id), student);

  const number = (text: string, fallback: number) => {
    const value = Number(text);
    return text.trim() !== "" && Number.isFinite(value) && value >= 0 && value <= 30 ? value / 100 : fallback;
  };
  const assumptions = { loan_rate: number(rate, FEDERAL_LOAN_RATE.rate), cost_growth: number(growth, DEFAULT_COST_GROWTH) };

  const entries: Entry[] = letters.map((item) => {
    const profile = profiles[item.school_id];
    const card = cards.get(item.school_id);
    const offer = item.offer ?? EMPTY_OFFER;
    const estimate = estimateCost(profile, student);
    const effective = { ...offer, cost_of_attendance: offer.cost_of_attendance ?? estimate?.amount ?? null };
    const salary = salaryFor(card, profile);
    const summary = summarizeOffer(effective, { ...assumptions, salary: salary?.amount });
    const entered = [offer.grants, offer.work_study, offer.federal_loans, offer.parent_loans, offer.private_loans].some((v) => v !== null);
    return {
      item, offer, effective, estimate, summary, salary,
      name: shortName(profile?.name ?? item.name),
      complete: entered && effective.cost_of_attendance !== null,
    };
  });

  const complete = entries.filter((entry) => entry.complete);
  useEffect(() => {
    if (complete.length >= 2 && !counted) {
      counted = true;
      track("offers_compared");
    }
  }, [complete.length]);

  function addSchool(school: { school_id: number; name: string }) {
    const ws = getWorkspace();
    if (!isListed(ws, school.school_id) && ws.list.length >= MAX_LIST) {
      return toast(`Your list is full at ${MAX_LIST} colleges. Remove one to add another.`);
    }
    updateWorkspace((current) =>
      setOffer(addItems(current, [{ ...newItem(school), status: "accepted" }]), school.school_id, {}),
    );
  }

  const others = list.filter((item) => !hasLetter(item)).slice(0, 8);

  return (
    <>
      <h1>Compare your aid offers</h1>
      <p className="hidden text-sm print:block">Printed from College Explorer. Figures come from what you typed; check them against each letter.</p>
      <p className="mt-3 max-w-prose text-ink-soft print:hidden">
        Award letters mix money you keep with money you borrow. Type in the lines from each letter and see what each college
        really costs.
      </p>
      <p className="mt-2 max-w-prose text-sm text-ink-soft print:hidden">
        <strong className="font-semibold text-ink">What you type stays on this device.</strong>{" "}
        {sync ? "Your sync code is on, so it is also saved to your synced copy. It is never put in a share link." : "It is only copied elsewhere if you turn on a sync code, and it is never put in a share link."}
      </p>

      {!hydrated ? (
        <Loading label="Loading your letters…" className="mt-8"><Skeleton className="h-48 w-full" /></Loading>
      ) : (
        <>
          {error && <ErrorState className="mt-6" title="We couldn’t load college data" onRetry={retry}>{error.message} You can still type in your letters.</ErrorState>}

          {entries.length === 0 && (
            <p className="mt-8 border-t border-rule pt-6 font-display text-xl font-semibold">
              Add each college that sent you an offer. Two is enough to start comparing.
            </p>
          )}

          <div className="mt-8 space-y-4 print:hidden">
            {entries.map((entry) => <Letter key={entry.item.school_id} entry={entry} />)}
          </div>

          <div className="mt-6 max-w-xl print:hidden">
            <SchoolSearch label="Add a college that sent an offer" placeholder="Add a college by name" onPick={addSchool} />
            {others.length > 0 && (
              <ul aria-label="Add from your list" className="mt-3 flex flex-wrap gap-2">
                {others.map((item) => (
                  <li key={item.school_id}>
                    <Button size="sm" onClick={() => addSchool(item)}><span className="sr-only">Add letter for </span>{shortName(item.name)}</Button>
                  </li>
                ))}
              </ul>
            )}
            {list.length === 0 && (
              <p className="mt-3 text-sm text-ink-soft">
                Mark colleges as Accepted on <Link className="link" href="/list">your list</Link> and they show up here.
              </p>
            )}
          </div>

          {complete.length > 0 && (
            <Results entries={complete} budget={student?.max_annual_cost ?? null}>
              <Assumptions rate={rate} growth={growth} onRate={setRate} onGrowth={setGrowth} />
            </Results>
          )}
        </>
      )}
    </>
  );
}

const LINES: { key: Exclude<keyof Offer, "renewable_years">; label: string; hint: string }[] = [
  { key: "cost_of_attendance", label: "Cost of attendance, one year", hint: "Often called “Cost of Attendance” or “estimated budget”. Include housing and food." },
  { key: "grants", label: "Grants and scholarships", hint: "Add them all: “Pell Grant”, “institutional grant”, “merit scholarship”, state grants." },
  { key: "work_study", label: "Work-study", hint: "Called “Federal Work-Study” or “student employment”." },
  { key: "federal_loans", label: "Federal student loans", hint: "“Direct Subsidized” and “Direct Unsubsidized” loans." },
  { key: "parent_loans", label: "Parent loans", hint: "Called “Parent PLUS” or “Direct PLUS”. The parent owes these." },
  { key: "private_loans", label: "Private or other loans", hint: "“Alternative”, “private”, or a loan from the college or a bank." },
];

function Letter({ entry }: { entry: Entry }) {
  const { item, offer, estimate, summary, name } = entry;
  const [open] = useState(() => !LINES.slice(1).some(({ key }) => offer[key] !== null));
  const change = (patch: Partial<Offer>) => updateWorkspace((ws) => setOffer(ws, item.school_id, patch));

  function clear() {
    const before = item.offer;
    updateWorkspace((ws) => setOffer(ws, item.school_id, null));
    toast(`Cleared the letter from ${name}`, { undo: () => updateWorkspace((ws) => setOffer(ws, item.school_id, before)) });
  }

  return (
    <details open={open} className="rounded-lg border border-rule">
      <summary className="flex min-h-touch flex-wrap items-baseline justify-between gap-x-4 px-4 py-3">
        <h2 className="text-lg">{name}</h2>
        <span className="text-sm text-ink-soft">
          {entry.complete ? `${money(summary.net_cost)} a year after grants` : "Letter not filled in yet"}
        </span>
      </summary>
      <div role="group" aria-label={`Letter from ${name}`} className="border-t border-rule px-4 py-4">
        <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
          {LINES.map(({ key, label, hint }) => (
            <NumberInput
              key={key}
              label={label}
              prefix="$"
              value={offer[key]}
              onValue={(value) => change({ [key]: value })}
              placeholder={key === "cost_of_attendance" && estimate ? estimate.amount.toLocaleString("en-US") : undefined}
              hint={
                key === "cost_of_attendance" && offer[key] === null
                  ? estimate
                    ? `Not from your letter. We are using ${money(estimate.amount)}, the ${estimate.note}. Type the letter’s figure to replace it.`
                    : "We have no published figure for this one, so we need it from your letter."
                  : hint
              }
            />
          ))}
        </div>
        {(offer.grants ?? 0) > 0 && (
          <SegmentedControl
            className="mt-4 max-w-md"
            legend="How many years do the grants and scholarships last?"
            hint="Look for “renewable” or “up to four years”. If the letter does not say, choose Not sure."
            options={[..."1234"].map((n) => ({ value: n, label: n })).concat({ value: "unknown", label: "Not sure" })}
            value={offer.renewable_years === null ? "unknown" : String(offer.renewable_years)}
            onChange={(value) => change({ renewable_years: value === "unknown" ? null : Number(value) })}
          />
        )}
        <p className="mt-4 text-sm text-ink-soft">A blank line counts as $0. If the letter shows none of something, type 0 so we know you checked.</p>
        {item.offer && <Button variant="quiet" size="sm" className="mt-2 text-reach" onClick={clear}>Clear this letter</Button>}
      </div>
    </details>
  );
}

const BLANK_NAME = {
  grants: "grants", work_study: "work-study", federal_loans: "federal loans", parent_loans: "parent loans", private_loans: "private loans",
};

const costForOrder = (entries: Entry[]) =>
  entries.every((e) => e.summary.four_year_cost !== null)
    ? (e: Entry) => e.summary.four_year_cost!
    : (e: Entry) => e.summary.net_cost!;

function headline(entries: Entry[]) {
  if (entries.length < 2) return "Add one more offer to see which costs less.";
  const known = entries.filter((e) => e.summary.four_year_cost !== null).sort((a, b) => a.summary.four_year_cost! - b.summary.four_year_cost!);
  if (known.length < 2) return "Say how many years the grants last to compare four-year costs.";
  const [first, second] = known;
  const gap = second.summary.four_year_cost! - first.summary.four_year_cost!;
  return gap < 1000
    ? `${first.name} and ${second.name} cost about the same over four years.`
    : `${first.name} is the cheapest over four years, by about ${money(Math.round(gap / 1000) * 1000)} compared with ${second.name}.`;
}

const SEGMENTS = [
  { key: "grants", label: "Grants", note: "yours to keep", bar: "bg-ink" },
  { key: "work", label: "Work-study", note: "earned at a job", bar: "bg-line" },
  { key: "loans", label: "Loans", note: "paid back", bar: "hatch border border-line" },
  { key: "family", label: "Left for the family", note: "savings and pay", bar: "bg-pen" },
] as const;

/** Splits one year's cost into the four segments, never past the total. */
function split({ effective, summary }: Entry) {
  let rest = effective.cost_of_attendance ?? 0;
  const take = (amount: number) => {
    const part = Math.min(rest, amount);
    rest -= part;
    return part;
  };
  return { grants: take(effective.grants ?? 0), loans: take(summary.loans ?? 0), work: take(effective.work_study ?? 0), family: rest };
}

function Results({ entries, budget, children }: { entries: Entry[]; budget: number | null; children: React.ReactNode }) {
  const order = costForOrder(entries);
  const sorted = [...entries].sort((a, b) => order(a) - order(b));
  const scale = Math.max(...entries.map((e) => e.effective.cost_of_attendance!));
  const unknownRenewal = entries.filter((e) => e.summary.four_year_cost === null);

  return (
    <section aria-labelledby="results" className="mt-12 border-t border-ink pt-8">
      <h2 id="results" className="max-w-[40rem]" aria-live="polite">{headline(entries)}</h2>
      {unknownRenewal.length > 0 && entries.length > 1 && (
        <p className="mt-2 text-sm text-ink-soft">
          Not counted over four years yet: {unknownRenewal.map((e) => e.name).join(", ")}. Choose how many years the grants last. Until then, colleges are ordered by year one.
        </p>
      )}
      <Button className="mt-4 print:hidden" onClick={() => window.print()}>
        <Printer aria-hidden className="size-4" /> Print the comparison
      </Button>

      <ol className="mt-6">
        {sorted.map((entry) => {
          const { summary, effective, salary, name } = entry;
          const parts = split(entry);
          return (
            <li key={entry.item.school_id} aria-label={name} className="border-t border-rule py-6">
              <h3>
                <Link href={schoolHref({ school_id: entry.item.school_id })} className="underline-offset-4 hover:underline">{name}</Link>
              </h3>
              <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 sm:gap-x-8">
                <Stat size="lg" label="Year one, after grants" value={money(summary.net_cost)} context={`Cost of ${money(effective.cost_of_attendance)}${entry.offer.cost_of_attendance === null ? " (our figure)" : ""}`} />
                <Stat size="lg" label="Four years, after grants" value={summary.four_year_cost === null ? "Unknown" : money(summary.four_year_cost)} context={summary.four_year_cost === null ? "Say how many years the grants last" : "With costs rising each year"} />
                <Stat size="lg" label="Due from savings and pay, year one" value={money(summary.out_of_pocket)} context="After grants and loans" />
              </div>

              <div
                role="img"
                aria-label={`Year one: ${SEGMENTS.map((s) => `${s.label} ${money(parts[s.key])}`).join(", ")}.`}
                className="mt-5 flex h-8 gap-px"
                style={{ width: `${((effective.cost_of_attendance ?? 0) / scale) * 100}%` }}
              >
                {SEGMENTS.filter((s) => parts[s.key] > 0).map((s) => (
                  <span key={s.key} className={cn("block rounded-sm", s.bar)} style={{ flex: `${parts[s.key]} 1 0` }} />
                ))}
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                {SEGMENTS.map((s) => (
                  <li key={s.key} className="flex items-center gap-1.5">
                    <span aria-hidden className={cn("size-3 rounded-sm", s.bar)} />
                    <span>{s.label} <strong className="font-semibold tabular-nums">{money(parts[s.key])}</strong> <span className="text-ink-soft">{s.note}</span></span>
                  </li>
                ))}
              </ul>
              {(effective.work_study ?? 0) > 0 && (
                <p className="mt-2 text-sm text-ink-soft">Work-study is paid as it is earned, so it does not lower the bill up front. That is why the amount due is higher than what is left after it.</p>
              )}

              <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 sm:gap-x-8">
                <Stat label="Student debt at graduation" value={money(summary.debt_at_graduation)} context={`Borrowed ${money(summary.borrowed)}, plus interest`} />
                <Stat
                  label={<>Student’s monthly payment</>}
                  value={money(summary.monthly_payment)}
                  context={
                    salary
                      ? `${summary.payment_share === null ? "" : `${percent(summary.payment_share)} of monthly pay. `}Typical pay ${money(salary.amount)}: ${salary.what}`
                      : "This college publishes no typical pay to set it against"
                  }
                />
                <Stat label={<Term k="parent_plus">Parent loans, four years</Term>} value={money(summary.parent_borrowed)} context={summary.parent_borrowed ? "Owed by the parent, not included in the payment" : undefined} />
              </div>

              {(summary.flags.length > 0 || summary.blanks.length > 0) && (
                <ul className="mt-4 space-y-1.5 text-sm">
                  {summary.flags.map((flag) => <li key={flag.kind} className="text-reach">{flag.message}</li>)}
                  {summary.blanks.length > 0 && (
                    <li className="text-ink-soft">
                      Left blank, counted as $0: {summary.blanks.map((line) => BLANK_NAME[line]).join(", ")}. If the letter shows none, type 0.
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      <h3 className="mt-6">The letters, line by line</h3>
      <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="The letters, line by line">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-ink">
              <th scope="col" className="py-2 pr-3 font-normal text-ink-soft">One year</th>
              {sorted.map((e) => <th key={e.item.school_id} scope="col" className="py-2 pr-3 align-bottom">{e.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {LINES.map(({ key, label }) => (
              <tr key={key} className="border-b border-rule">
                <th scope="row" className="py-2 pr-3 font-semibold">{label.replace(", one year", "")}</th>
                {sorted.map((e) => <td key={e.item.school_id} className="py-2 pr-3">{e.effective[key] === null ? "Blank" : money(e.effective[key])}</td>)}
              </tr>
            ))}
            <tr className="border-b border-rule">
              <th scope="row" className="py-2 pr-3 font-semibold">Years the grants last</th>
              {sorted.map((e) => <td key={e.item.school_id} className="py-2 pr-3">{e.offer.renewable_years ?? "Not sure"}</td>)}
            </tr>
          </tbody>
        </table>
      </div>

      <h3 className="mt-10">Ask the aid office</h3>
      <p className="mt-1 text-sm text-ink-soft">Call or email each one. Ask them to answer in writing.</p>
      <div className="mt-4 grid gap-x-10 gap-y-6 md:grid-cols-2">
        {sorted.map((e) => (
          <div key={e.item.school_id}>
            <h4 className="font-semibold">{e.name}</h4>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
              {aidQuestions(e.offer, e.summary, budget).map((q) => <li key={q}>{q}</li>)}
            </ul>
          </div>
        ))}
      </div>
      {children}
    </section>
  );
}

function Assumptions({ rate, growth, onRate, onGrowth }: { rate: string; growth: string; onRate: (v: string) => void; onGrowth: (v: string) => void }) {
  return (
    <div className="mt-10 border-t border-rule pt-6">
      <h3>What we assumed</h3>
      <div className="mt-3 grid max-w-xl gap-4 sm:grid-cols-2 print:hidden">
        <Input label="Student loan interest, a year" suffix="%" inputMode="decimal" value={rate} onChange={(e) => onRate(e.target.value)} />
        <Input label="Cost goes up each year by" suffix="%" inputMode="decimal" value={growth} onChange={(e) => onGrowth(e.target.value)} />
      </div>
      <ul className="mt-3 max-w-prose list-disc space-y-1 pl-5 text-sm text-ink-soft">
        <li>
          Interest of {rate || FEDERAL_LOAN_RATE.rate * 100}% and cost growth of {growth || DEFAULT_COST_GROWTH * 100}% a year. The starting rate is{" "}
          {FEDERAL_LOAN_RATE.label} (<a className="link" href={FEDERAL_LOAN_RATE.source}>Department of Education</a>). Cost growth is our assumption, not a forecast.
        </li>
        <li>Grants stay the same in dollars and stop after the years you chose. The same loans are taken every year for four years.</li>
        <li>Student loans gather simple interest during college and are repaid over {PAYOFF_YEARS} years. Subsidized federal loans gather none while in school, so debt may be a little lower.</li>
      </ul>
    </div>
  );
}
