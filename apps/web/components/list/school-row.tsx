"use client";

import { ChevronDown, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState } from "react";

import { CompareButton } from "@/components/list-actions";
import { Button } from "@/components/ui/button";
import { BandBadge } from "@/components/ui/data";
import { FitMark } from "@/components/ui/fit-mark";
import { Checkbox, Input, Select } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/states";
import { Term } from "@/components/ui/term";
import { toast } from "@/components/ui/toast";
import { getSchool } from "@/lib/api";
import { day, daysUntil, money, priceBasis, schoolHref, UNKNOWN } from "@/lib/format";
import { estimateCost, summarizeOffer } from "@/lib/offers";
import { cn } from "@/lib/utils";
import {
  addItems, getWorkspace, PLAN_LABEL, PLANS, removeItem, setTask, STATUS_LABEL, STATUSES, TASK_LABEL, TASKS,
  updateItem, updateWorkspace, useWorkspaceValue, type ListItem, type Plan, type Status,
} from "@/lib/workspace";
import type { SchoolCard, SchoolProfile } from "@/types/api";

/** The next time a month and day comes round, today included. */
function upcoming(monthDay: string) {
  const year = new Date().getFullYear();
  return daysUntil(`${year}-${monthDay}`) >= 0 ? `${year}-${monthDay}` : `${year + 1}-${monthDay}`;
}

export function dueText(days: number) {
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return days > 0 ? `${days} days left` : `${-days} ${days === -1 ? "day" : "days"} ago`;
}

/** The column widths, shared with the headings above the rows. */
export const COLUMNS = "lg:grid lg:grid-cols-[minmax(0,1fr)_5.5rem_8.5rem_6rem_9rem_10rem] lg:gap-x-4";

/** What an admitted student's letter comes to, by the same rule as /offers: a cost and at least one aid line. */
function LetterLine({ item }: { item: ListItem }) {
  const student = useWorkspaceValue((ws) => ws.student);
  const [profile, setProfile] = useState<SchoolProfile>();
  const offer = item.offer;
  const hasAid = !!offer && [offer.grants, offer.work_study, offer.federal_loans, offer.parent_loans, offer.private_loans].some((v) => v !== null);
  const needsPublished = hasAid && offer.cost_of_attendance === null;

  useEffect(() => {
    if (!needsPublished) return;
    const controller = new AbortController();
    // Without it the line falls back to asking for the letter, and /offers says what is missing.
    getSchool(item.school_id, controller.signal).then(setProfile, () => {});
    return () => controller.abort();
  }, [needsPublished, item.school_id]);

  const cost = offer?.cost_of_attendance ?? estimateCost(profile, student)?.amount ?? null;
  const net = hasAid ? summarizeOffer({ ...offer, cost_of_attendance: cost }).net_cost : null;

  return (
    <p className="mt-1 text-sm">
      {net === null ? (
        <>You’re in. <Link href="/offers" className="link inline-block py-1">Add your award letter</Link></>
      ) : (
        <>
          Your letter: <strong className="font-semibold tabular-nums">{money(net)}</strong> a year after grants
          {needsPublished && ", using the published cost"}. <Link href="/offers" className="link inline-block py-1">See the comparison</Link>
        </>
      )}
    </p>
  );
}

export function SchoolRow({ item, card, loading }: { item: ListItem; card?: SchoolCard; loading: boolean }) {
  const student = useWorkspaceValue((ws) => ws.student);
  const id = item.school_id;
  const name = card?.name ?? item.name;
  const done = TASKS.filter((key) => item.tasks[key]).length;
  const change = (patch: Partial<ListItem>) => updateWorkspace((ws) => updateItem(ws, id, patch));
  const early = item.plan === null || item.plan === "ED" || item.plan === "EA" || item.plan === "REA";
  const regular = item.plan === null || item.plan === "RD";
  const [open, setOpen] = useState(false);
  const panel = useId();
  const due = item.deadline && (item.status === "considering" || item.status === "applying") ? item.deadline : null;
  const href = card ? schoolHref(card) : `/schools/${id}`;

  function remove() {
    const index = getWorkspace().list.findIndex((other) => other.school_id === id);
    updateWorkspace((ws) => removeItem(ws, id));
    toast(`Removed ${name}`, { undo: () => updateWorkspace((ws) => addItems(ws, [item], index)) });
  }

  return (
    <li id={`school-${id}`} aria-label={name} className="border-b border-rule py-3">
      <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5", COLUMNS)}>
        <div className="order-1 w-full min-w-0 lg:order-none">
          <h3 className="text-base leading-snug">
            <Link href={href} className="underline-offset-4 hover:underline">{name}</Link>
          </h3>
          {card && <p className="text-sm text-ink-soft">{card.city}, {card.state}</p>}
          {(item.status === "accepted" || item.status === "committed") && <LetterLine item={item} />}
        </div>
        <div className="order-2 lg:order-none">
          {card ? <BandBadge band={card.chance.band} /> : loading && <Skeleton className="h-6 w-16" />}
        </div>
        <p className="order-3 text-sm lg:order-none lg:leading-tight">
          {card && (card.cost.amount === null ? (
            <span className="text-ink-soft">Cost: {UNKNOWN}</span>
          ) : (
            <>
              <strong className="font-display text-lg tabular-nums">{money(card.cost.amount)}</strong>
              <span className="text-ink-soft lg:block lg:text-xs"> a year, {priceBasis(card, student).text}</span>
            </>
          ))}
        </p>
        <div className="order-5 lg:order-none">{card?.fit && <FitMark fit={card.fit} />}</div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => setOpen(!open)}
          className="order-6 flex min-h-touch w-full items-center gap-2 rounded text-left text-sm hover:text-pen lg:order-none lg:w-auto"
        >
          <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-pen transition-transform", open && "rotate-180")} />
          <span className="sr-only">Plan, checklist, and notes. </span>
          <span className="flex gap-x-2 whitespace-nowrap tabular-nums lg:flex-col">
            {due && <span className="font-semibold">Due {day(due)!.replace(/, \d{4}$/, "")}</span>}
            <span className="text-ink-soft">{done} of {TASKS.length} done</span>
          </span>
        </button>
        <Select
          label={<span className="sr-only">Status</span>}
          className="order-4 w-40 lg:order-none lg:w-auto [&>label]:mb-0"
          value={item.status}
          onChange={(event) => change({ status: event.target.value as Status })}
        >
          {STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
        </Select>
      </div>

      <div id={panel} hidden={!open}>
        <div className="grid gap-x-10 gap-y-6 pt-3 md:grid-cols-2">
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
              <Select label="Application plan" value={item.plan ?? ""} onChange={(event) => change({ plan: (event.target.value || null) as Plan | null })}>
                <option value="">Not decided</option>
                {PLANS.map((plan) => <option key={plan} value={plan}>{PLAN_LABEL[plan]}</option>)}
              </Select>
              <Input label="Deadline" type="date" value={item.deadline ?? ""} onChange={(event) => change({ deadline: event.target.value || null })} />
            </div>
            <div className="text-sm">
              <p className="text-ink-soft">
                Federal data has no deadlines. <Link href={href} className="link">Check the date on the college’s site</Link>.
              </p>
              {item.plan !== "rolling" && (
                <p className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-ink-soft">Common dates:</span>
                  {early && <Button size="sm" onClick={() => change({ deadline: upcoming("11-01") })}>Nov 1, early</Button>}
                  {regular && <Button size="sm" onClick={() => change({ deadline: upcoming("01-01") })}>Jan 1, regular</Button>}
                </p>
              )}
            </div>
            <fieldset>
              <legend className="text-sm font-semibold">Checklist, {done} of {TASKS.length} done</legend>
              <div className="grid grid-cols-1 gap-x-4 min-[420px]:grid-cols-2">
                {TASKS.map((key) => (
                  <Checkbox key={key} label={TASK_LABEL[key]} checked={item.tasks[key]}
                    onChange={(event) => updateWorkspace((ws) => setTask(ws, id, key, event.target.checked))} />
                ))}
              </div>
            </fieldset>
            <p className="text-sm text-ink-soft">
              The <Term k="fafsa">FAFSA</Term> is how you ask for federal aid. Some colleges also want the{" "}
              <Term k="css_profile">CSS Profile</Term>. Send them as early as you can.{" "}
              <a className="link" href="https://studentaid.gov/h/apply-for-aid/fafsa" target="_blank" rel="noopener">Start the FAFSA</a>
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <label className="flex flex-1 flex-col text-sm font-semibold">
              Notes
              <textarea
                value={item.notes}
                onChange={(event) => change({ notes: event.target.value })}
                maxLength={2000}
                rows={5}
                placeholder="Visit dates, essay prompts, who to ask"
                className="mt-1.5 flex-1 rounded border border-line bg-paper px-3 py-2 text-base font-normal text-ink placeholder:text-ink-soft hover:border-ink"
              />
            </label>
            <div className="flex flex-wrap justify-between gap-2">
              <CompareButton school={{ school_id: id, name }} />
              <Button size="sm" variant="danger" onClick={remove} aria-label={`Remove ${name}`}>
                <Trash2 aria-hidden className="size-4" />
                Remove
              </Button>
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}
