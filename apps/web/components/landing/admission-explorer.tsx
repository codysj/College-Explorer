"use client";

import Link from "next/link";
import { useState } from "react";

import { BandBadge, RangeBar } from "@/components/ui/data";
import { SegmentedControl } from "@/components/ui/form";
import { percent, schoolHref } from "@/lib/format";
import type { Band, ScoreRange } from "@/types/api";

export type AdmissionRow = {
  school_id: number;
  slug: string;
  name: string;
  admission_rate: number | null;
  act: ScoreRange | null;
  /** The API’s band for each score on offer. */
  bands: Record<string, Band>;
};

/** Real colleges, and how the same three words land for three different scores. */
export function AdmissionExplorer({ rows, scores }: { rows: AdmissionRow[]; scores: string[] }) {
  const [score, setScore] = useState(scores[1]);
  return (
    <div>
      <SegmentedControl
        legend="A student with an ACT score of"
        options={scores.map((value) => ({ value, label: value }))}
        value={score}
        onChange={setScore}
        className="max-w-xs"
      />
      <ul className="mt-5 border-t border-ink">
        {rows.map((row) => (
          <li key={row.school_id} className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-3 border-b border-rule py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem]">
            <div className="min-w-0">
              <Link href={schoolHref(row)} className="font-semibold underline-offset-4 hover:underline">{row.name}</Link>
              <p className="text-sm text-ink-soft">Admits {percent(row.admission_rate)}</p>
            </div>
            <RangeBar label="ACT" low={row.act?.low ?? null} high={row.act?.high ?? null} min={12} max={36} you={Number(score)} className="order-last col-span-2 sm:order-none sm:col-span-1" />
            <BandBadge band={row.bands[score] ?? "unknown"} className="justify-self-end" />
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-ink-soft">Grey bars show the middle half of enrolled students who sent ACT scores.</p>
    </div>
  );
}
