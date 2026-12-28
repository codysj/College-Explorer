"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { usePersonal } from "@/components/school/personal";
import { SaveButton } from "@/components/list-actions";
import { BandBadge } from "@/components/ui/data";
import { SegmentedControl } from "@/components/ui/form";
import { ErrorState, Loading, Skeleton } from "@/components/ui/states";
import { getSimilarSchools, searchSchools } from "@/lib/api";
import { money, percent, schoolHref, STATE_NAME } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SchoolCard, SimilarSchool, SimilarVariant } from "@/types/api";

export const SIMILAR_LIMIT = 5;

const VARIANTS: { value: SimilarVariant; label: string; none: string }[] = [
  { value: "overall", label: "Most alike", none: "No other college is close enough on size, results, and subjects to call similar." },
  { value: "cheaper", label: "Cheaper", none: "None of the colleges most like this one is clearly cheaper." },
  { value: "easier_to_get_into", label: "Easier to get into", none: "None of the colleges most like this one is clearly easier to get into." },
  { value: "higher_graduation", label: "More graduate", none: "None of the colleges most like this one graduates clearly more of its students." },
];

export function Similar({ schoolId, initial }: { schoolId: number; /** The "overall" list from the server, or null if it could not be loaded. */ initial: SimilarSchool[] | null }) {
  const { student } = usePersonal();
  const [variant, setVariant] = useState<SimilarVariant>("overall");
  // What is on screen. It stays there while the next list loads.
  const [shown, setShown] = useState({ variant: "overall" as SimilarVariant, schools: initial });
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const lists = useRef<Partial<Record<SimilarVariant, SimilarSchool[]>>>(initial ? { overall: initial } : {});
  const [cards, setCards] = useState<Map<number, SchoolCard>>(new Map());

  useEffect(() => {
    const controller = new AbortController();
    const cached = lists.current[variant];
    (cached ? Promise.resolve(cached) : getSimilarSchools(schoolId, variant, SIMILAR_LIMIT, controller.signal).then((response) => response.results))
      .then((schools) => {
        if (controller.signal.aborted) return;
        lists.current[variant] = schools;
        setFailed(false);
        setShown((before) => (before.variant === variant && before.schools === schools ? before : { variant, schools }));
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [variant, schoolId, attempt]);

  // An average price would mislead someone from another state, so ask for this student's own.
  const { schools } = shown;
  useEffect(() => {
    if (!student || !schools?.length) return;
    const controller = new AbortController();
    searchSchools({ filters: { school_ids: schools.map((school) => school.school_id) }, student }, { signal: controller.signal })
      .then(({ results }) => setCards(new Map(results.map((card) => [card.school_id, card]))))
      .catch(() => { if (!controller.signal.aborted) setCards(new Map()); });
    return () => controller.abort();
  }, [student, schools]);

  return (
    <>
      <SegmentedControl legend="Colleges like this one that are" hideLegend options={VARIANTS} value={variant} onChange={setVariant} className="max-w-xl" />
      {failed ? (
        <ErrorState className="mt-6" as="h3" title="Those colleges didn’t load" onRetry={() => { setFailed(false); setAttempt((count) => count + 1); }} />
      ) : schools === null ? (
        <Loading label="Loading similar colleges" className="mt-6 space-y-6 border-t border-ink pt-5">
          {Array.from({ length: SIMILAR_LIMIT }, (_, index) => <Skeleton key={index} className="h-20" />)}
        </Loading>
      ) : (
        <div aria-live="polite" aria-busy={shown.variant !== variant}>
          {schools.length === 0 && (
            <p className="mt-6 border-y border-rule py-8">{VARIANTS.find(({ value }) => value === shown.variant)!.none}</p>
          )}
          <ul className={cn("mt-6", schools.length > 0 && "border-t border-ink", shown.variant !== variant && "opacity-60")}>
            {schools.map((school) => <Item key={school.school_id} school={school} card={student ? cards.get(school.school_id) : undefined} />)}
          </ul>
        </div>
      )}
    </>
  );
}

function Item({ school, card }: { school: SimilarSchool; card?: SchoolCard }) {
  const facts = [
    card?.cost.amount != null ? <strong key="price" className="font-semibold text-pen">{money(card.cost.amount)} a year for you</strong> : school.net_price !== null && `${money(school.net_price)} a year on average`,
    school.admission_rate !== null && `admits ${percent(school.admission_rate)}`,
    school.graduation_rate !== null && `${percent(school.graduation_rate)} graduate`,
  ].filter(Boolean);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-b border-rule py-4">
      <div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link href={schoolHref(school)} className="font-semibold underline-offset-4 hover:underline">{school.name}</Link>
          {card && card.chance.band !== "unknown" && <BandBadge band={card.chance.band} />}
        </p>
        <p className="text-sm text-ink-soft">{school.city}, {STATE_NAME[school.state]}</p>
        <ul className="mt-2 text-sm">{school.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        <p className="mt-2 text-sm text-ink-soft">
          {facts.map((fact, index) => <span key={index}>{index > 0 && " · "}{fact}</span>)}
        </p>
      </div>
      <SaveButton school={school} compact />
    </li>
  );
}
