"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { costBasis } from "@/components/list/export";
import { useSchools } from "@/components/list/use-schools";
import { Button, LinkButton } from "@/components/ui/button";
import { BandBadge } from "@/components/ui/data";
import { EmptyState, ErrorState, Loading, Skeleton } from "@/components/ui/states";
import { toast } from "@/components/ui/toast";
import { day, money, schoolHref, UNKNOWN } from "@/lib/format";
import { decodeShare, itemFromShare, type SharedList, type SharedSchool } from "@/lib/share";
import {
  addItems, getWorkspace, MAX_LIST, PLAN_LABEL, removeItem, STATUS_LABEL, updateWorkspace, useWorkspace,
} from "@/lib/workspace";
import type { SchoolCard } from "@/types/api";

export function SharedView() {
  /** undefined while reading the link, null when it is not a list. */
  const [shared, setShared] = useState<SharedList | null | undefined>(undefined);

  useEffect(() => {
    // The fragment stays in the browser: it is decoded here and never sent (docs/decisions.md D11).
    const read = () => decodeShare(window.location.hash).then(setShared);
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  if (shared === undefined) {
    return <Loading label="Opening the list…"><Skeleton className="h-10 w-56" /><Skeleton className="mt-6 h-64" /></Loading>;
  }
  if (shared === null) {
    return (
      <EmptyState
        as="h1"
        title="There’s no list in this link"
        action={<><LinkButton href="/list" variant="primary">Go to my list</LinkButton><LinkButton href="/explore">Browse colleges</LinkButton></>}
      >
        Part of the link may have been cut off when it was sent. Ask for it again, and copy all of it.
      </EmptyState>
    );
  }
  return <Schools shared={shared} />;
}

function Schools({ shared }: { shared: SharedList }) {
  const ws = useWorkspace();
  const { cards, loading, failed, retry } = useSchools(shared.schools.map((school) => school.school_id), ws.student);
  const listed = new Set(ws.list.map((item) => item.school_id));
  // Ids that match no college are dropped once we know.
  const schools = loading || failed ? shared.schools : shared.schools.filter((school) => cards.has(school.school_id));
  const missing = schools.filter((school) => !listed.has(school.school_id) && cards.has(school.school_id));

  function add(picked: SharedSchool[]) {
    const room = MAX_LIST - getWorkspace().list.length;
    if (room <= 0) return toast(`Your list is full at ${MAX_LIST} colleges.`);
    // Status is the sharer's progress, not the viewer's.
    const items = picked.slice(0, room).map((school) => ({ ...itemFromShare(school, cards.get(school.school_id)!.name), status: "considering" as const }));
    updateWorkspace((next) => addItems(next, items));
    toast(items.length === 1 ? `Added ${items[0].name} to your list` : `Added ${items.length} colleges to your list`, {
      undo: () => updateWorkspace((next) => items.reduce((acc, item) => removeItem(acc, item.school_id), next)),
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1>{shared.title || "A shared college list"}</h1>
          <p className="mt-2 max-w-[40rem] text-ink-soft">
            {schools.length} {schools.length === 1 ? "college" : "colleges"}, shared with you. {ws.student
              ? "Prices and chances below are yours, worked out from your answers, not the sender’s."
              : "Prices and chances below are general, not personal to you or the sender."}
          </p>
          {!ws.student && <p className="mt-1 text-sm"><Link href="/start" className="link">Answer a few questions to see your own</Link></p>}
        </div>
        {missing.length > 0 ? (
          <Button variant="primary" onClick={() => add(missing)}>Add all to my list</Button>
        ) : !loading && !failed && schools.length > 0 ? (
          <LinkButton href="/list">Open my list</LinkButton>
        ) : null}
      </div>

      {failed && <ErrorState title="We couldn’t load these colleges" onRetry={retry} className="mt-6" />}
      {!failed && !loading && !schools.length && (
        <EmptyState title="These colleges are no longer in our data" className="mt-6" action={<LinkButton href="/explore">Browse colleges</LinkButton>} />
      )}
      {loading && !cards.size ? (
        <Loading label="Loading colleges…" className="mt-6"><Skeleton className="h-64" /></Loading>
      ) : (
        <ul className="mt-6 border-t border-ink">
          {schools.map((school) => {
            const card: SchoolCard | undefined = cards.get(school.school_id);
            if (!card) return null;
            return (
              <li key={school.school_id} aria-label={card.name} className="grid items-center gap-x-8 gap-y-3 border-b border-rule py-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_9rem]">
                <div className="min-w-0">
                  <h2 className="text-lg"><Link href={schoolHref(card)} className="underline-offset-4 hover:underline">{card.name}</Link></h2>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
                    <BandBadge band={card.chance.band} />
                    {card.city}, {card.state}
                  </p>
                  <p className="mt-1.5 text-sm">
                    {card.cost.amount === null ? <span className="text-ink-soft">Cost: {UNKNOWN}</span> : (
                      <><strong className="font-display text-lg tabular-nums">{money(card.cost.amount)}</strong> a year<span className="text-ink-soft"> after grants, for {costBasis(card)}</span></>
                    )}
                  </p>
                </div>
                <p className="text-sm">
                  <strong className="font-semibold">{STATUS_LABEL[school.status]}</strong>
                  <span className="block text-ink-soft">
                    {school.plan ? PLAN_LABEL[school.plan] : "No plan set"}
                    {school.deadline && ` · due ${day(school.deadline)}`}
                  </span>
                </p>
                {listed.has(school.school_id) ? (
                  <p className="flex min-h-touch items-center gap-1.5 text-sm font-semibold text-pen md:justify-end"><Check aria-hidden className="size-4" />On your list</p>
                ) : (
                  <Button onClick={() => add([school])} aria-label={`Add ${card.name} to my list`} className="justify-self-start md:justify-self-end">Add</Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
