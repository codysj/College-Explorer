"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { Button, LinkButton } from "@/components/ui/button";
import { BandBadge } from "@/components/ui/data";
import { Dialog } from "@/components/ui/dialog";
import { FitBreakdown, FitMark } from "@/components/ui/fit-mark";
import { Skeleton } from "@/components/ui/states";
import { Term } from "@/components/ui/term";
import { toast } from "@/components/ui/toast";
import { searchSchools, track } from "@/lib/api";
import { money, miles, percent, STATE_NAME, UNKNOWN } from "@/lib/format";
import { cn } from "@/lib/utils";
import { setStudent, updateWorkspace, useWorkspaceValue } from "@/lib/workspace";
import type { Fit, SchoolCard, SchoolProfile, StudentProfile } from "@/types/api";

type Draft = Partial<Pick<StudentProfile, "income" | "home_state" | "sat" | "act">>;

type Personal = {
  /** Saved answers with anything tried on this page on top, or null when there are neither. */
  student: StudentProfile | null;
  /** The student has answered questions before, so a fit score means something. */
  saved: boolean;
  /** This school for this student. Keeps the last answer while a new one loads. */
  card: SchoolCard | null;
  failed: boolean;
  retry: () => void;
  /** Answers tried here and not saved yet. */
  trying: boolean;
  tryOut: (answers: Draft) => void;
  keep: () => void;
};

const Context = createContext<Personal | null>(null);

export function usePersonal() {
  const value = useContext(Context);
  if (!value) throw new Error("usePersonal needs a PersonalProvider above it");
  return value;
}

/** The page is the same for everyone and cached. This adds the student's own layer in the browser. */
export function PersonalProvider({ schoolId, children }: { schoolId: number; children: ReactNode }) {
  const saved = useWorkspaceValue((ws) => ws.student);
  const [tried, setTried] = useState<Draft>({});
  const [result, setResult] = useState<{ key: string; card: SchoolCard | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Only what differs from the saved answers. Picking the saved one again leaves nothing to save.
  const draft: Draft = Object.fromEntries(
    Object.entries(tried).filter(([field, answer]) => answer !== (saved?.[field as keyof Draft] ?? null)),
  );
  const trying = Object.keys(draft).length > 0;
  const key = saved || trying ? JSON.stringify({ ...saved, ...draft }) : null;
  const student = useMemo(() => (key ? (JSON.parse(key) as StudentProfile) : null), [key]);

  useEffect(() => {
    // Effects run twice in development. The timer keeps one visit one event.
    const timer = setTimeout(() => track("school_viewed", schoolId));
    return () => clearTimeout(timer);
  }, [schoolId]);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    searchSchools({ filters: { school_ids: [schoolId] }, student: JSON.parse(key) }, { signal: controller.signal })
      .then((response) => setResult({ key, card: response.results[0] ?? null }))
      .catch(() => { if (!controller.signal.aborted) setResult({ key, card: null }); });
    return () => controller.abort();
  }, [key, schoolId, attempt]);

  const value: Personal = {
    student,
    saved: saved !== null,
    card: key ? (result?.card ?? null) : null,
    failed: result !== null && result.key === key && result.card === null,
    retry: () => { setResult(null); setAttempt((count) => count + 1); },
    trying,
    tryOut: (answers) => setTried((current) => ({ ...current, ...answers })),
    keep: () => {
      const next = { ...saved, ...draft };
      // The saved ZIP belongs to the old state.
      if (draft.home_state && draft.home_state !== saved?.home_state) delete next.home_zip3;
      updateWorkspace((ws) => setStudent(ws, next));
      setTried({});
      toast("Saved. Every college now uses these answers.", { undo: () => updateWorkspace((ws) => setStudent(ws, saved)) });
    },
  };
  return <Context value={value}>{children}</Context>;
}

/** Offers to save what was tried here, wherever it was tried. Takes no space until then. */
export function KeepAnswers({ className }: { className?: string }) {
  const { trying, saved, keep } = usePersonal();
  if (!trying) return null;
  return (
    <p className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 text-sm", className)}>
      <Button size="sm" onClick={keep}>{saved ? "Update my answers" : "Use this for every college"}</Button>
      <span className="text-ink-soft">For now this only changes this page.</span>
    </p>
  );
}

type Facts = Pick<SchoolProfile, "state" | "control" | "national" | "admissions" | "costs" | "outcomes">;

/** The answers at the top of the page: general numbers for everyone, the student's own when they exist. */
export function Summary({ school }: { school: Facts }) {
  const { saved, student, card, failed, retry } = usePersonal();
  const { costs, admissions, outcomes, national } = school;
  const residents = school.control === "public" ? `, for ${STATE_NAME[school.state]} residents` : "";

  return (
    <section aria-label="This college at a glance" className="border-y border-ink">
      <div className="flex min-h-[7.5rem] items-center sm:min-h-[6.5rem]">
        {!saved ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
            <p className="max-w-[15rem] text-sm">See your own price, your chances, and how well it fits you.</p>
            <LinkButton href="/start" variant="primary">Answer a few questions</LinkButton>
          </div>
        ) : card?.fit ? (
          <FitSummary fit={card.fit} />
        ) : failed ? (
          <p role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4 text-sm">
            We couldn’t work out your numbers, so these are everyone’s.
            <Button size="sm" onClick={retry}>Try again</Button>
          </p>
        ) : (
          <span className="flex items-end gap-3"><Skeleton className="h-11 w-16" /><Skeleton className="h-14 w-36" /></span>
        )}
      </div>
      <dl>
        {card && student ? (
          <Row label="You’d pay" context={priceContext(card, school)}>
            {card.cost.amount === null ? UNKNOWN : <><span className="mark">{money(card.cost.amount)}</span> <Unit>a year</Unit></>}
          </Row>
        ) : (
          <Row
            label={<Term k="net_price">A year here costs</Term>}
            context={costs.net_price === null ? `National median ${money(national.net_price)}` : `Average after grants${residents}. National median ${money(national.net_price)}`}
          >
            {costs.net_price === null ? UNKNOWN : <><span className="mark">{money(costs.net_price)}</span> <Unit>a year</Unit></>}
          </Row>
        )}
        <Row
          label="Getting in"
          context={admissions.open_admission ? "It accepts nearly everyone who finished high school" : `National median ${percent(national.admission_rate)}`}
        >
          {admissions.open_admission ? "Open admission"
            : admissions.admission_rate === null ? <span className="font-sans text-base font-normal tracking-normal text-ink-soft">{UNKNOWN}</span>
            : <>{percent(admissions.admission_rate)} <Unit>admitted</Unit></>}
          {card && card.chance.band !== "unknown" && <BandBadge band={card.chance.band} className="ml-3 -translate-y-0.5 font-sans tracking-normal" />}
        </Row>
        {card && card.distance_miles !== null ? (
          <Row label="From home" context={STATE_NAME[school.state] + (student?.home_state === school.state ? ", your home state" : "")}>
            {miles(card.distance_miles)}
          </Row>
        ) : (
          <Row label={<Term k="graduation_rate">Finish a degree</Term>} context={`Within six years. National median ${percent(national.graduation_rate)}`}>
            {percent(outcomes.graduation_rate)}
          </Row>
        )}
      </dl>
    </section>
  );
}

const Unit = ({ children }: { children: ReactNode }) => <span className="font-sans text-sm font-normal tracking-normal text-ink-soft">{children}</span>;

function Row({ label, context, children }: { label: ReactNode; context: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-[5.5rem] grid-cols-[7.5rem_minmax(0,1fr)] content-center items-baseline gap-x-4 gap-y-0.5 border-t border-rule py-3">
      <dt className="text-sm font-medium">{label}</dt>
      <dd className={cn(children === UNKNOWN ? "text-ink-soft" : "font-display text-xl font-bold tabular-nums tracking-tight")}>{children}</dd>
      <dd className="col-start-2 text-xs text-ink-soft">{context}</dd>
    </div>
  );
}

function priceContext({ cost }: SchoolCard, { state }: Facts) {
  const difference = cost.budget_difference ?? null;
  const added = cost.out_of_state_added ?? 0;
  const parts = [
    cost.basis === "income" ? "Average for your family’s income" : cost.basis === "average" ? "Average for every family" : null,
    added > 0 && `with ${money(added)} added for living outside ${STATE_NAME[state]}`,
  ].filter(Boolean).join(", ");
  const budget = difference === null ? null
    : difference < 0 ? `${money(-difference)} over your budget` : `${money(difference)} under your budget`;
  return <>{parts && `${parts}. `}{budget && <span className={cn("font-semibold", difference! < 0 ? "text-reach" : "text-ink")}>{budget}</span>}</>;
}

function FitSummary({ fit }: { fit: Fit }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex w-full items-end justify-between gap-4 py-4">
      <div>
        <p className="mb-3 text-sm font-medium"><Term k="fit">Your fit</Term></p>
        <FitMark fit={fit} size="lg" />
      </div>
      <Button size="sm" onClick={() => setOpen(true)}>Why {fit.score}?</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Why this college scores ${fit.score}`}>
        <Insights title="In its favor" items={fit.reasons} />
        <Insights title="Think about" items={fit.tradeoffs} />
        <h3 className="mb-3">Category by category</h3>
        <FitBreakdown fit={fit} />
        <p className="mt-4 text-sm text-ink-soft">
          {fit.coverage < 0.995 && `Published data covers ${percent(fit.coverage)} of what this score looks at. Gaps count as average. `}
          <Link className="link" href="/methodology">How the score works</Link>
          {" or "}
          <Link className="link" href="/start">change your answers</Link>.
        </p>
      </Dialog>
    </div>
  );
}

function Insights({ title, items }: { title: string; items: Fit["reasons"] }) {
  if (!items.length) return null;
  return (
    <div className="mb-6">
      <h3>{title}</h3>
      <ul className="mt-2 list-disc space-y-1.5 pl-5">{items.map((item) => <li key={item.text}>{item.text}</li>)}</ul>
    </div>
  );
}
