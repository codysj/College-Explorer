"use client";

import { ChevronDown, Trash2 } from "lucide-react";
import Link from "next/link";

import { costBasis } from "@/components/list/export";
import { CompareButton } from "@/components/list-actions";
import { Button, LinkButton } from "@/components/ui/button";
import { BandBadge } from "@/components/ui/data";
import { FitMark } from "@/components/ui/fit-mark";
import { Checkbox, Input, Select } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/states";
import { toast } from "@/components/ui/toast";
import { day, daysUntil, money, schoolHref, UNKNOWN } from "@/lib/format";
import {
  addItems, getWorkspace, PLAN_LABEL, PLANS, removeItem, setTask, STATUS_LABEL, STATUSES, TASK_LABEL, TASKS,
  updateItem, updateWorkspace, type ListItem, type Plan, type Status,
} from "@/lib/workspace";
import type { SchoolCard } from "@/types/api";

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

export function SchoolRow({ item, card, loading }: { item: ListItem; card?: SchoolCard; loading: boolean }) {
  const id = item.school_id;
  const name = card?.name ?? item.name;
  const done = TASKS.filter((key) => item.tasks[key]).length;
  const change = (patch: Partial<ListItem>) => updateWorkspace((ws) => updateItem(ws, id, patch));
  const early = item.plan === null || item.plan === "ED" || item.plan === "EA" || item.plan === "REA";
  const regular = item.plan === null || item.plan === "RD";

  function remove() {
    const index = getWorkspace().list.findIndex((other) => other.school_id === id);
    updateWorkspace((ws) => removeItem(ws, id));
    toast(`Removed ${name}`, { undo: () => updateWorkspace((ws) => addItems(ws, [item], index)) });
  }

  return (
    <li id={`school-${id}`} aria-label={name} className="border-b border-rule py-4">
      <div className="grid items-start gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto_11rem]">
        <div className="min-w-0">
          <h3>
            <Link href={card ? schoolHref(card) : `/schools/${id}`} className="underline-offset-4 hover:underline">{name}</Link>
          </h3>
          {card ? (
            <>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
                <BandBadge band={card.chance.band} />
                {card.city}, {card.state}
              </p>
              <p className="mt-1.5 text-sm">
                {card.cost.amount === null ? (
                  <span className="text-ink-soft">Cost: {UNKNOWN}</span>
                ) : (
                  <>
                    <strong className="font-display text-lg tabular-nums">{money(card.cost.amount)}</strong> a year
                    <span className="text-ink-soft"> after grants, for {costBasis(card)}</span>
                  </>
                )}
              </p>
            </>
          ) : loading ? (
            <Skeleton className="mt-2 h-12 w-56" />
          ) : null}
        </div>
        <div className="max-sm:hidden sm:pt-1">{card?.fit && <FitMark fit={card.fit} />}</div>
        <Select label="Status" className="max-sm:w-52" value={item.status} onChange={(event) => change({ status: event.target.value as Status })}>
          {STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
        </Select>
      </div>

      {item.status === "accepted" && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded bg-pen-tint px-4 py-3 text-sm">
          <p><strong className="font-semibold">You’re in.</strong> When the award letter arrives, see what it really costs.</p>
          <LinkButton href="/offers" size="sm">Compare the award letter</LinkButton>
        </div>
      )}

      <details className="group mt-2">
        <summary className="flex min-h-touch list-none items-center gap-2 text-sm font-semibold text-pen [&::-webkit-details-marker]:hidden">
          <ChevronDown aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-180" />
          Plan, checklist, and notes
          <span className="ml-auto text-right font-normal tabular-nums text-ink-soft">
            {done} of {TASKS.length} done
            {item.deadline && ` · due ${day(item.deadline)!.replace(/, \d{4}$/, "")}`}
          </span>
        </summary>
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
                Federal data has no deadlines. <Link href={card ? schoolHref(card) : `/schools/${id}`} className="link">Check the date on the college’s site</Link>.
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
      </details>
    </li>
  );
}
