"use client";

import { CalendarPlus, Download, Ellipsis, Printer, Share2, Smartphone } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";

import { balanceAdvice } from "@/components/list/balance";
import { listCsvRows } from "@/components/list/export";
import { COLUMNS, dueText, SchoolRow } from "@/components/list/school-row";
import { ShareDialog } from "@/components/list/share-dialog";
import { SYNC_LABEL, SyncDialog } from "@/components/list/sync-dialog";
import { StorageWarning } from "@/components/list/storage-warning";
import { useSchools } from "@/components/list/use-schools";
import { SchoolSearch } from "@/components/school-search";
import { Button, LinkButton } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { ErrorState, Loading, Skeleton } from "@/components/ui/states";
import { Term } from "@/components/ui/term";
import { toast } from "@/components/ui/toast";
import { track } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { BAND_LABEL, day, daysUntil, money, UNKNOWN } from "@/lib/format";
import { deadlinesToIcs } from "@/lib/ics";
import { useSyncStatus } from "@/lib/sync";
import { cn, download } from "@/lib/utils";
import {
  addItems, getWorkspace, isListed, MAX_LIST, newItem, PLAN_LABEL, removeItem, STATUS_LABEL, STATUSES, TASKS,
  updateItem, updateWorkspace, useHydrated, useStorageFailed, useWorkspace, type ListItem, type Status, TASK_LABEL,
} from "@/lib/workspace";
import type { Band, SchoolCard, SchoolSuggestion } from "@/types/api";

function add(school: SchoolSuggestion) {
  const ws = getWorkspace();
  if (isListed(ws, school.school_id)) return toast(`${school.name} is already on your list`);
  if (ws.list.length >= MAX_LIST) return toast(`Your list is full at ${MAX_LIST} colleges. Remove one to add another.`);
  updateWorkspace((next) => addItems(next, [newItem(school)]));
  track("school_saved", school.school_id);
  toast(`Added ${school.name} to your list`, { undo: () => updateWorkspace((next) => removeItem(next, school.school_id)) });
}

/** Upcoming deadlines first, soonest on top, then everything else by how far along it is. */
function sortForReading(list: ListItem[]) {
  const next = (item: ListItem) =>
    item.deadline && PENDING.includes(item.status) && daysUntil(item.deadline) >= 0 ? item.deadline : "9999";
  return [...list].sort((a, b) => next(a).localeCompare(next(b)) || STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status));
}

export function ListView() {
  const ws = useWorkspace();
  const hydrated = useHydrated();
  const { list, student } = ws;
  const { cards, loading, failed, retry } = useSchools(list.map((item) => item.school_id), student);
  const [shown, setShown] = useState<Status | "all">("all");
  const [dialog, setDialog] = useState<"share" | "sync" | null>(null);
  const status = useSyncStatus();
  const unsaved = useStorageFailed();
  // Sorted when colleges come or go, not on every edit, so a row never jumps away while it is being filled in.
  const members = list.map((item) => item.school_id).sort().join();
  const order = useMemo(() => sortForReading(getWorkspace().list).map((item) => item.school_id), [members]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!hydrated) {
    return (
      <Loading label="Loading your list…">
        <Skeleton className="h-10 w-40" />
        <Skeleton className="mt-6 h-40" />
      </Loading>
    );
  }

  const present = STATUSES.filter((value) => list.some((item) => item.status === value));
  const filter = shown !== "all" && present.includes(shown) ? shown : "all";
  const rows = list
    .filter((item) => filter === "all" || item.status === filter)
    .sort((a, b) => order.indexOf(a.school_id) - order.indexOf(b.school_id));
  const exportCsv = () => download("my-college-list.csv", toCsv(listCsvRows(list, cards, student)), "text/csv;charset=utf-8");

  return (
    <>
      <div className="print:hidden">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <h1>My list</h1>
          <div className="flex flex-wrap items-center gap-2">
            {ws.sync && <span role="status" aria-label="Sync status" className="text-sm text-ink-soft max-sm:order-last max-sm:w-full sm:mr-1">{SYNC_LABEL[status]}</span>}
            {list.length > 0 && (
              <>
                <Button size="sm" onClick={() => setDialog("share")}><Share2 aria-hidden className="size-4 max-sm:hidden" />Share</Button>
                <Button size="sm" className="max-sm:hidden" onClick={exportCsv}><Download aria-hidden className="size-4" />Export CSV</Button>
                <Button size="sm" className="max-sm:hidden" onClick={() => window.print()}><Printer aria-hidden className="size-4" />Print</Button>
              </>
            )}
            <Button size="sm" onClick={() => setDialog("sync")}><Smartphone aria-hidden className="size-4 max-sm:hidden" />Use on another device</Button>
            {list.length > 0 && (
              <More>
                <Button variant="quiet" className="justify-start" onClick={exportCsv}><Download aria-hidden className="size-4" />Export CSV</Button>
                <Button variant="quiet" className="justify-start" onClick={() => window.print()}><Printer aria-hidden className="size-4" />Print</Button>
              </More>
            )}
          </div>
        </div>

        <StorageWarning className="mt-4" />

        <SchoolSearch onPick={add} size="lg" label="Add a college" placeholder="Add a college by name" className="mt-6 max-w-[36rem]" />

        {!list.length ? (
          <Starter />
        ) : (
          <>
            {failed && (
              <ErrorState title="We couldn’t load the latest numbers" onRetry={retry} className="mt-8">
                Your list and notes are safe on this device. Check your connection and try again.
              </ErrorState>
            )}
            <div className="mt-10 grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <Balance list={list} cards={cards} loading={loading} failed={failed} noScores={!student?.sat && !student?.act} />
              <ComingUp list={list.map((item) => ({ ...item, name: cards.get(item.school_id)?.name ?? item.name }))} />
            </div>

            <section aria-labelledby="colleges-heading" className="mt-12">
              <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink pb-3">
                <h2 id="colleges-heading">Your colleges</h2>
                {present.length > 1 && (
                  <Select label="Show" value={filter} onChange={(event) => setShown(event.target.value as Status | "all")} className="w-52">
                    <option value="all">All ({list.length})</option>
                    {present.map((value) => (
                      <option key={value} value={value}>{STATUS_LABEL[value]} ({list.filter((item) => item.status === value).length})</option>
                    ))}
                  </Select>
                )}
              </div>
              <div aria-hidden className={cn("hidden border-b border-rule py-1.5 text-xs text-ink-soft", COLUMNS)}>
                <span>College</span><span>Chance</span><span>Estimated cost</span><span>Fit</span><span>Due and checklist</span><span>Status</span>
              </div>
              <ul>
                {rows.map((item) => <SchoolRow key={item.school_id} item={item} card={cards.get(item.school_id)} loading={loading} />)}
              </ul>
              <p className="mt-3 text-sm text-ink-soft">
                {!unsaved && "Saved in this browser as you type."}
                {!student && <> <Link href="/start" className="link">Answer a few questions</Link> to see your own prices and fit.</>}
              </p>
            </section>
          </>
        )}
      </div>

      <PrintList list={list} cards={cards} />
      <ShareDialog open={dialog === "share"} onClose={() => setDialog(null)} list={list} />
      <SyncDialog open={dialog === "sync"} onClose={() => setDialog(null)} />
    </>
  );
}

/** The two less-used actions, tucked away on phones. */
function More({ children }: { children: ReactNode }) {
  return (
    <details
      className="relative sm:hidden"
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}
      onKeyDown={(event) => { if (event.key === "Escape") event.currentTarget.open = false; }}
    >
      <summary aria-label="More" title="More" className="flex size-11 list-none items-center justify-center rounded border border-line [&::-webkit-details-marker]:hidden">
        <Ellipsis aria-hidden className="size-5" />
      </summary>
      <div
        className="absolute right-0 top-full z-20 mt-1 flex w-44 flex-col rounded-lg border border-rule bg-paper p-1 shadow-float"
        onClick={(event) => { event.currentTarget.closest("details")!.open = false; }}
      >
        {children}
      </div>
    </details>
  );
}

const SLOTS = [
  ["One you’d love", "Even if getting in is a long shot."],
  ["One you feel good about", "Your scores fit what they usually admit."],
  ["One you’re likely to get into", "And would be happy to attend."],
];

function Starter() {
  return (
    <section className="mt-10 max-w-[42rem]">
      <h2>Start with three colleges</h2>
      <p className="mt-2 text-ink-soft">
        Type a name above. Your list keeps deadlines, checklists, and notes in one place, and tells you whether it is balanced.
      </p>
      <ol className="mt-5 border-t border-ink">
        {SLOTS.map(([title, note], index) => (
          <li key={title} className="flex items-baseline gap-4 border-b border-rule py-3">
            <span aria-hidden className="w-6 shrink-0 font-display text-2xl font-bold text-pen">{index + 1}</span>
            <span><strong className="font-semibold">{title}.</strong> <span className="text-ink-soft">{note}</span></span>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-sm font-semibold">No names in mind yet?</p>
      <div className="mt-2 flex flex-wrap gap-3">
        <LinkButton href="/start" variant="primary">Answer a few questions</LinkButton>
        <LinkButton href="/explore">Browse all colleges</LinkButton>
      </div>
    </section>
  );
}

/** A column of the balance check: a band, or "in" once a college has said yes. */
type Column = Band | "in";
const BANDS: Column[] = ["reach", "target", "likely"];
const FILL: Record<Column, string> = { in: "bg-pen", reach: "bg-reach", target: "bg-target", likely: "bg-likely", unknown: "hatch border border-line" };
const INK: Record<Column, string> = { in: "text-pen", reach: "text-reach", target: "text-target", likely: "text-likely", unknown: "text-ink-soft" };
const HEADING: Record<Column, string> = { ...BAND_LABEL, in: "In", unknown: "Unplaced" };
const isIn = (item: ListItem) => item.status === "accepted" || item.status === "committed";

function Balance({ list, cards, loading, failed, noScores }: { list: ListItem[]; cards: Map<number, SchoolCard>; loading: boolean; failed: boolean; noScores: boolean }) {
  const placed = list.filter((item) => item.status !== "denied").flatMap((item) => {
    const card = cards.get(item.school_id);
    return card ? [{ id: item.school_id, name: card.name, column: (isIn(item) ? "in" : card.chance.band) as Column }] : [];
  });
  const has = (column: Column) => placed.some((school) => school.column === column);
  const columns: Column[] = [...(has("in") ? ["in" as const] : []), ...BANDS, ...(has("unknown") ? ["unknown" as const] : [])];
  const ordered = columns.flatMap((column) => placed.filter((school) => school.column === column));
  const committed = list.find((item) => item.status === "committed");
  const accepted = list.filter((item) => item.status === "accepted").length;
  const advice = balanceAdvice(placed.flatMap((school) => (school.column === "in" ? [] : [school.column])));

  return (
    <section aria-labelledby="balance-heading">
      <h2 id="balance-heading">Balance check</h2>
      {!placed.length ? (
        loading ? <Loading label="Checking your list…"><Skeleton className="mt-4 h-28" /></Loading>
          : <p className="mt-3 text-ink-soft">{failed ? "The balance check needs a connection." : "Every college here says not admitted. Add a few more."}</p>
      ) : (
        <>
          <p className="mt-3 text-lg" aria-live="polite">
            {committed ? `You’re committed to ${committed.name}. Congratulations.`
              : accepted ? `You’re in at ${accepted === 1 ? "one college" : `${accepted} colleges`}. Compare what they offer before you choose.`
              : advice.text}
          </p>
          <div aria-hidden className="mt-4 flex gap-[3px]">
            {ordered.map((school) => <span key={school.id} title={school.name} className={cn("h-8 min-w-0 flex-1 rounded-sm", FILL[school.column])} />)}
          </div>
          <div className={cn("mt-3 grid gap-x-3", columns.length > 3 ? "grid-cols-2 gap-y-4 sm:grid-cols-4" : "grid-cols-3")}>
            {columns.map((column) => {
              const schools = placed.filter((school) => school.column === column);
              return (
                <div key={column} className="min-w-0">
                  <h3 className={cn("flex items-baseline gap-2 text-base", INK[column])}>
                    <span className="font-display text-3xl tabular-nums">{schools.length}</span>
                    {HEADING[column]}
                  </h3>
                  <ul className="mt-1 text-sm">
                    {schools.map((school) => (
                      <li key={school.id}>
                        <a href={`#school-${school.id}`} className="block py-1.5 underline-offset-4 hover:underline">{school.name}</a>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-rule pt-4">
            {!committed && !accepted && advice.add && <LinkButton href={`/explore?chances=${advice.add}`} variant="primary">Find {advice.add} colleges</LinkButton>}
            <p className="min-w-0 flex-1 basis-60 text-sm text-ink-soft">
              <Term k="bands">Reach, target, and likely</Term> come from each college’s admit rate
              {noScores ? <> only, because you haven’t added test scores. <a className="link" href="/start">Add a score</a>.</> : " and where your score falls."}
            </p>
          </div>
        </>
      )}
    </section>
  );
}

const PENDING: Status[] = ["considering", "applying"];
const SHOWN = 5;

function ComingUp({ list }: { list: ListItem[] }) {
  const [all, setAll] = useState(false);
  const dated = list
    .filter((item) => item.deadline && PENDING.includes(item.status))
    .sort((a, b) => a.deadline!.localeCompare(b.deadline!));
  const passed = dated.filter((item) => daysUntil(item.deadline!) < 0);
  const ahead = dated.filter((item) => daysUntil(item.deadline!) >= 0);
  // Sent, so never overdue, but a transcript or aid form can still be owed.
  const owed = list.filter((item) => item.status === "submitted" && TASKS.some((key) => !item.tasks[key]));

  return (
    <section aria-labelledby="upcoming-heading">
      <h2 id="upcoming-heading">Coming up</h2>
      {!dated.length && !owed.length && (
        <p className="mt-3 text-ink-soft">
          No deadlines yet. Open a college below and add its date, and the next ones show here in order.
        </p>
      )}
      {ahead.length > 0 && (
        <>
          <ol className="mt-3 border-t border-ink">
            {(all ? ahead : ahead.slice(0, SHOWN)).map((item) => {
              const days = daysUntil(item.deadline!);
              return (
                <li key={item.school_id} className="flex items-baseline justify-between gap-4 border-b border-rule py-2.5">
                  <span className="min-w-0">
                    <a href={`#school-${item.school_id}`} className="block font-semibold underline-offset-4 hover:underline">{item.name}</a>
                    <span className="text-sm text-ink-soft">{day(item.deadline)}{item.plan && ` · ${PLAN_LABEL[item.plan]}`}</span>
                  </span>
                  <span className={cn("shrink-0 font-display font-bold tabular-nums", days <= 7 && "mark")}>{dueText(days)}</span>
                </li>
              );
            })}
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => download("college-deadlines.ics", deadlinesToIcs(ahead), "text/calendar;charset=utf-8")}>
              <CalendarPlus aria-hidden className="size-4" />Add to calendar
            </Button>
            {ahead.length > SHOWN && (
              <Button size="sm" variant="quiet" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? "Show fewer" : `Show all ${ahead.length}`}
              </Button>
            )}
          </div>
        </>
      )}
      {owed.length > 0 && (
        <div className="mt-5">
          <h3 className="text-base">Sent, with items still open</h3>
          <ul className="mt-2 border-t border-rule">
            {owed.map((item) => (
              <li key={item.school_id} className="border-b border-rule py-2.5 text-sm">
                <a href={`#school-${item.school_id}`} className="block font-semibold underline-offset-4 hover:underline">{item.name}</a>
                <span className="text-ink-soft">Not checked off: {TASKS.filter((key) => !item.tasks[key]).map((key) => TASK_LABEL[key]).join(", ")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {passed.length > 0 && (
        <div className="mt-5">
          <h3 className="text-base">Dates that have passed</h3>
          <p className="mt-1 text-sm text-ink-soft">If you sent it, mark it submitted. If not, ask the college whether it still takes applications.</p>
          <ul className="mt-2 border-t border-rule">
            {passed.map((item) => (
              <li key={item.school_id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-rule py-2.5">
                <span className="min-w-0 text-sm">
                  <span className="block font-semibold">{item.name}</span>
                  <span className="text-ink-soft">{day(item.deadline)}</span>
                </span>
                <Button size="sm" aria-label={`Mark ${item.name} submitted`} onClick={() => updateWorkspace((ws) => updateItem(ws, item.school_id, { status: "submitted" }))}>
                  Mark submitted
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** What comes out of the printer: one table, with none of the controls. */
function PrintList({ list, cards }: { list: ListItem[]; cards: Map<number, SchoolCard> }) {
  return (
    <div className="hidden print:block">
      <h1>My college list</h1>
      <table className="mt-4 w-full text-left text-xs">
        <thead className="border-b border-ink">
          <tr>{["College", "Chance", "Cost a year", "Status", "Plan", "Deadline", "Checklist"].map((head) => <th key={head} scope="col" className="py-1 pr-2">{head}</th>)}</tr>
        </thead>
        <tbody>
          {list.map((item) => {
            const card = cards.get(item.school_id);
            return (
              <tr key={item.school_id} className="border-b border-rule">
                <th scope="row" className="py-1.5 pr-2 font-semibold">{card?.name ?? item.name}</th>
                <td className="pr-2">{card ? BAND_LABEL[card.chance.band] : ""}</td>
                <td className="pr-2">{card ? (card.cost.amount === null ? UNKNOWN : money(card.cost.amount)) : ""}</td>
                <td className="pr-2">{STATUS_LABEL[item.status]}</td>
                <td className="pr-2">{item.plan ? PLAN_LABEL[item.plan] : ""}</td>
                <td className="pr-2">{day(item.deadline) ?? ""}</td>
                <td>{TASKS.filter((key) => item.tasks[key]).length} of {TASKS.length}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 text-xs">
        Cost is an estimate for one year after grants, before loans. Check prices and deadlines with each college.
      </p>
    </div>
  );
}
