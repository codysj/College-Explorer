"use client";

import Link from "next/link";

import { ImportanceSlider } from "@/components/ui/form";
import { CATEGORY_LABEL } from "@/lib/format";
import { useWorkspaceValue } from "@/lib/workspace";
import type { Category } from "@/types/api";

import { answer, CATEGORIES, DEFAULT_WEIGHTS, missingFor, type StepKey } from "./student";

/** The six sliders, in the same order as the columns of the fit mark they change. */
export function WeightSliders({ hints, stepHref, className }: { hints?: boolean; stepHref: (step: StepKey) => string; className?: string }) {
  const student = useWorkspaceValue((ws) => ws.student);
  const weights = { ...DEFAULT_WEIGHTS, ...student?.weights };
  const change = (key: Category, value: number) => answer({ weights: { ...weights, [key]: value } });
  return (
    <div className={className}>
      {CATEGORIES.map(({ key, hint }) => {
        const missing = missingFor(key, student);
        return (
          <div key={key}>
            <ImportanceSlider label={CATEGORY_LABEL[key]} hint={hints ? hint : undefined} value={weights[key]} onChange={(value) => change(key, value)} />
            {missing && <Link href={stepHref(missing.step)} className="link -mb-1 -mt-3 block w-fit py-3 text-xs">{missing.text}</Link>}
          </div>
        );
      })}
    </div>
  );
}
