"use client";

import { useState } from "react";

import { SegmentedControl } from "@/components/ui/form";
import { Term } from "@/components/ui/term";
import { INCOME_LABEL, INCOMES, money, UNKNOWN } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Income } from "@/types/api";

type Residency = "in" | "out";

/** One college’s real prices, by family. Pick a row and it is marked up the way a student would. */
export function PriceExplorer({
  name, homeState, prices, sticker, outOfStateExtra, source,
}: {
  name: string;
  homeState: string;
  prices: Record<Income, number | null>;
  sticker: number | null;
  outOfStateExtra: number;
  /** Which release the numbers come from. */
  source?: string;
}) {
  const [residency, setResidency] = useState<Residency>("in");
  const [income, setIncome] = useState<Income>("0-30k");
  const extra = residency === "out" ? outOfStateExtra : 0;
  const total = (price: number | null) => (price === null ? null : Math.max(0, price) + extra);
  const scale = (sticker ?? 0) + outOfStateExtra;

  return (
    <section aria-label={`What a year at ${name} costs, by family`}>
      <SegmentedControl<Residency>
        legend={`One year at ${name}, for a student from`}
        options={[{ value: "in", label: homeState }, { value: "out", label: "Another state" }]}
        value={residency}
        onChange={setResidency}
      />
      <fieldset className="mt-5 border-t border-ink">
        <legend className="sr-only">Family income</legend>
        <div aria-hidden className="flex justify-between py-2 text-xs text-ink-soft">
          <span>Family income</span>
          <span>What they pay, on average</span>
        </div>
        {INCOMES.map((bracket) => {
          const price = total(prices[bracket] ?? null);
          const chosen = bracket === income;
          return (
            <label
              key={bracket}
              className="group relative grid min-h-[52px] cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 border-t border-rule py-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-pen"
            >
              <input type="radio" name="landing-income" checked={chosen} onChange={() => setIncome(bracket)} className="absolute inset-0 z-10 cursor-pointer opacity-0" />
              <span className={cn("text-sm", chosen ? "font-semibold text-pen" : "group-hover:text-pen")}>{INCOME_LABEL[bracket]}</span>
              <span className={cn("relative font-display text-xl font-bold tabular-nums", chosen && "text-pen")}>
                {money(price)}
                {chosen && <Loop />}
              </span>
              <span aria-hidden className="col-span-2 mt-2 block h-[5px]">
                <span
                  className={cn("block h-full origin-left transition-transform ease-out", chosen ? "bg-pen" : "bg-line")}
                  style={{ transform: `scaleX(${price === null ? 0 : price / scale})` }}
                />
              </span>
            </label>
          );
        })}
      </fieldset>
      <div className="flex items-baseline justify-between gap-4 border-y border-ink py-3 text-sm">
        <span><Term k="sticker_price">Sticker price</Term>, before any aid</span>
        <span className="font-display text-xl font-bold tabular-nums">{sticker === null ? UNKNOWN : money(sticker + extra)}</span>
      </div>
      <p className="mt-3 text-xs text-ink-soft">
        Averages after grants, for students who got federal aid.
        {residency === "out" && " Colleges publish these for state residents only, so we add the out-of-state tuition difference."}
        {source && ` Source: ${source}.`}
      </p>
    </section>
  );
}

/** A ballpoint circle around the chosen number. */
const Loop = () => (
  <svg aria-hidden viewBox="0 0 100 40" preserveAspectRatio="none" className="pointer-events-none absolute -inset-x-3 -inset-y-1 h-[calc(100%+8px)] w-[calc(100%+24px)] overflow-visible">
    <path d="M78 5C58-1 22 0 8 10-6 21 6 36 38 38c34 2 60-4 60-18C98 7 70 2 40 4" fill="none" stroke="var(--pen)" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
  </svg>
);
