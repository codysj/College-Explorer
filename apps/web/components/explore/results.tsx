"use client";

import { Minus, Plus } from "lucide-react";
import Link from "next/link";
import { useRef, type ReactNode } from "react";

import { CompareButton, SaveButton } from "@/components/list-actions";
import { BandBadge } from "@/components/ui/data";
import { FitMark } from "@/components/ui/fit-mark";
import { Loading, Skeleton } from "@/components/ui/states";
import { CONTROL_LABEL, miles, money, percent, schoolHref, UNKNOWN } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SchoolCard, SortKey, StudentProfile } from "@/types/api";

import { useReorderAnimation } from "./hooks";

/**
 * What the price is based on, in the fewest words that are still true (docs/decisions.md D2). The
 * caveat is the part that changes how to read the number, so it stays when space is short.
 */
export function priceBasis({ cost, control }: SchoolCard, student: StudentProfile | null): { text: string; caveat?: string } {
  const personal = cost.basis === "income";
  if (cost.out_of_state_added) {
    return { text: personal ? "with out-of-state tuition" : "average, out-of-state", caveat: "out-of-state price" };
  }
  // A public college publishes its price for residents, and this student has not said where home is.
  if (control === "public" && !student?.home_state) {
    return { text: personal ? "your income, in-state" : "in-state average", caveat: "in-state price" };
  }
  if (personal) return { text: "for your income" };
  return { text: "average family", caveat: student?.income ? "average price" : undefined };
}

/** The small line under a price: how far it is from the budget when there is one, or its basis. */
function priceNote(school: SchoolCard, student: StudentProfile | null): string[] {
  const { amount, budget_difference: left } = school.cost;
  if (amount === null) return [];
  const { text, caveat } = priceBasis(school, student);
  if (left === null || left === undefined) return [text];
  return [`${money(Math.abs(left))} ${left < 0 ? "over" : "under"} budget`, ...(caveat ? [caveat] : [])];
}

/** The major's own pay when one is chosen, or what all graduates earn. */
function pay({ major, median_earnings }: SchoolCard, majorChosen: boolean) {
  if (!majorChosen) return money(median_earnings);
  return major && !major.offered ? "Not offered" : money(major?.earnings);
}

const COLUMNS = "lg:grid lg:grid-cols-[minmax(0,1fr)_9.5rem_7.75rem_4.5rem_6.5rem_6rem] lg:gap-x-5";
const WITH_FIT = "lg:grid-cols-[minmax(0,1fr)_9.5rem_7.75rem_4.5rem_6.5rem_6.75rem_6rem]";

export function Results({ schools, student, major, sort, onSort, stale }: {
  schools: SchoolCard[];
  student: StudentProfile | null;
  /** Name of the major whose pay is shown. Null shows pay for all graduates. */
  major: string | null;
  sort: SortKey;
  onSort: (sort: SortKey) => void;
  /** A newer search is on its way. */
  stale: boolean;
}) {
  const list = useRef<HTMLOListElement>(null);
  useReorderAnimation(list, schools);
  // Without answers the order is the same for everyone, so a score would only look personal.
  const ranked = student !== null;
  const payLabel = major && major.length <= 16 ? `${major} pay` : major ? "Pay in this major" : "Typical pay";

  return (
    <div aria-busy={stale} className={cn("transition-opacity", stale && "opacity-60 delay-300")}>
      <div className={cn("hidden items-end border-b border-ink pb-2 text-xs text-ink-soft", COLUMNS, ranked && WITH_FIT)}>
        <Column by="name" {...{ sort, onSort }}>College</Column>
        <Column by="cost" {...{ sort, onSort }}>You’d pay a year</Column>
        <Column by="admission_rate" {...{ sort, onSort }}>Getting in</Column>
        <Column by="graduation_rate" {...{ sort, onSort }}>Graduate</Column>
        <Column by="earnings" {...{ sort, onSort }}>{payLabel}</Column>
        {ranked && <Column by="fit" {...{ sort, onSort }}>Fit</Column>}
      </div>
      <ol ref={list} aria-label="Colleges" className="border-t border-ink lg:border-t-0">
        {schools.map((school) => (
          <Row key={school.school_id} school={school} note={priceNote(school, student)} payText={pay(school, major !== null)} payLabel={payLabel} ranked={ranked} />
        ))}
      </ol>
    </div>
  );
}

function Column({ by, sort, onSort, children }: { by: SortKey; sort: SortKey; onSort: (sort: SortKey) => void; children: ReactNode }) {
  const current = by === sort;
  return (
    <button
      type="button"
      aria-pressed={current}
      title="Sort by this"
      onClick={() => onSort(by)}
      className={cn("relative text-left underline-offset-4 after:absolute after:-inset-y-3 after:inset-x-0 hover:text-ink hover:underline", current && "font-semibold text-ink")}
    >
      <span className="sr-only">Sort by: </span>{children}
    </button>
  );
}

/** One college. A compact block on phones; from 1024px the same parts line up as columns. */
function Row({ school, note, payText, payLabel, ranked }: { school: SchoolCard; note: string[]; payText: string; payLabel: string; ranked: boolean }) {
  const { cost, chance, fit } = school;
  // The price has its own column, so lead with something the row does not already say.
  const reason = ranked ? fit?.reasons.find(({ category }) => category !== "cost") ?? fit?.reasons[0] : undefined;
  const tradeoff = ranked ? fit?.tradeoffs[0] : undefined;
  const place = [
    `${school.city}, ${school.state}`, CONTROL_LABEL[school.control].replace(" nonprofit", ""),
    school.distance_miles !== null && `${miles(school.distance_miles)} away`,
  ].filter(Boolean).join(" · ");
  const quiet = (text: string) => cn(text === UNKNOWN || text === "Not offered" ? "text-sm text-ink-soft" : "font-display text-lg font-bold leading-6");
  return (
    <li data-row={school.school_id} className={cn("relative border-b border-rule bg-paper py-4", COLUMNS, ranked && WITH_FIT)}>
      <div className="min-w-0 pr-24 lg:pr-0">
        <h3 className="font-sans text-base font-semibold leading-snug tracking-normal">
          <Link href={schoolHref(school)} className="underline-offset-4 hover:underline">{school.name}</Link>
        </h3>
        <p className="mt-0.5 text-sm text-ink-soft">{place}</p>
      </div>

      <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-x-5 lg:contents">
        <div>
          <p className={cn("tabular-nums", quiet(money(cost.amount)))}>
            <span className="sr-only">You’d pay: </span>{money(cost.amount)}
          </p>
          <p className="text-xs text-ink-soft">{note.map((part, index) => <span key={part} className="inline-block">{part}{index < note.length - 1 && <>,&nbsp;</>}</span>)}</p>
        </div>
        <div>
          <span className="sr-only">Chance of getting in: </span>
          <BandBadge band={chance.band} />
          {school.admission_rate !== null && <p className="mt-0.5 text-xs text-ink-soft">Admits {percent(school.admission_rate)}</p>}
        </div>
        {ranked && fit && <FitMark fit={fit} className="self-start pt-0.5 lg:order-1" />}
      </div>

      <div className="mt-1.5 flex flex-wrap gap-x-4 text-sm lg:contents">
        <p>
          <span className={cn("tabular-nums max-lg:font-semibold", "lg:block", school.graduation_rate === null ? "lg:text-sm lg:text-ink-soft" : "lg:font-display lg:text-lg lg:font-bold lg:leading-6")}>{percent(school.graduation_rate)}</span>
          <span className="text-ink-soft lg:sr-only"> graduate</span>
        </p>
        <p>
          <span className={cn("tabular-nums max-lg:font-semibold", "lg:block", payText.startsWith("$") ? "lg:font-display lg:text-lg lg:font-bold lg:leading-6" : "lg:text-sm lg:text-ink-soft")}>{payText}</span>
          <span className="text-ink-soft lg:sr-only"> {payLabel.toLowerCase()}</span>
        </p>
      </div>

      <div className="absolute right-0 top-3.5 flex gap-1.5 lg:static lg:order-1 lg:justify-end">
        <SaveButton school={school} compact />
        <CompareButton school={school} compact />
      </div>

      {(reason || tradeoff) && (
        <div className="mt-2 grid gap-x-8 gap-y-1 text-sm lg:order-2 lg:col-span-full lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:text-xs">
          {reason && <Insight icon={<Plus aria-hidden className="mt-[3px] size-3.5 shrink-0 text-likely lg:mt-0.5" />} spoken="For it: ">{reason.text}</Insight>}
          {tradeoff && <Insight icon={<Minus aria-hidden className="mt-[3px] size-3.5 shrink-0 text-reach lg:mt-0.5" />} spoken="Against it: ">{tradeoff.text}</Insight>}
        </div>
      )}
    </li>
  );
}

const Insight = ({ icon, spoken, children }: { icon: ReactNode; spoken: string; children: ReactNode }) => (
  <p className="flex gap-1.5 text-ink-soft">{icon}<span><span className="sr-only">{spoken}</span>{children}</span></p>
);

export const ResultsSkeleton = () => (
  <Loading label="Loading colleges…" className="border-t border-ink">
    {Array.from({ length: 6 }, (_, index) => (
      <div key={index} className="flex items-start justify-between gap-6 border-b border-rule py-4">
        <div className="flex-1 space-y-2">
          <Skeleton className="h-5 w-3/5 max-w-72" />
          <Skeleton className="h-4 w-2/5 max-w-48" />
          <Skeleton className="h-4 w-4/5 max-w-lg" />
        </div>
        <Skeleton className="h-10 w-24" />
      </div>
    ))}
  </Loading>
);
