import type { ReactNode } from "react";

import { CATEGORY_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Fit } from "@/types/api";

/*
 * The fit mark. One column per category, always in the same order. A column is as wide as the
 * category matters to the student and filled as high as the school does on it, so the inked area is
 * the score itself: two schools with the same number still look different. Hatching means nothing is
 * published for that category.
 */

const SIZES = {
  sm: { number: "text-2xl", columns: "h-6 w-16 gap-px" },
  md: { number: "text-3xl", columns: "h-9 w-24 gap-[2px]" },
  lg: { number: "text-5xl", columns: "h-14 w-36 gap-[3px]" },
};

const weighted = (fit: Fit) => fit.categories.filter((category) => category.weight > 0);

const describe = (fit: Fit) =>
  `Fit ${fit.score} out of 100. ` +
  weighted(fit)
    .map(({ category, score }) => `${CATEGORY_LABEL[category]} ${score === null ? "not published" : Math.round(score)}`)
    .join(", ") + ".";

export function FitMark({ fit, size = "sm", className }: { fit: Fit; size?: keyof typeof SIZES; className?: string }) {
  const { number, columns } = SIZES[size];
  return (
    <span role="img" aria-label={describe(fit)} className={cn("inline-flex items-end gap-2", className)}>
      <span className={cn("font-display font-bold leading-[0.8] tabular-nums tracking-tight text-pen", number)}>{fit.score}</span>
      <span className={cn("flex shrink-0 items-stretch", columns)}>
        {weighted(fit).map(({ category, score, weight }) => (
          <span key={category} className="relative min-w-[3px] bg-rule" style={{ flex: `${weight} 0 0` }}>
            <span className={cn("absolute inset-x-0 bottom-0", score === null ? "hatch h-full bg-paper" : "bg-pen")} style={score === null ? undefined : { height: `${Math.max(score, 3)}%` }} />
          </span>
        ))}
      </span>
    </span>
  );
}

/** The mark laid on its side and labeled, for a school's own page. Bar thickness is the weight. */
export function FitBreakdown({ fit, className, note }: { fit: Fit; className?: string; /** Extra line under a category. */ note?: (category: Fit["categories"][number]["category"]) => ReactNode }) {
  return (
    <ul className={cn("divide-y divide-rule border-y border-rule", className)}>
      {fit.categories.map(({ category, score, weight }) => (
        <li key={category} className="grid grid-cols-[7.5rem_1fr_3rem] items-center gap-x-3 py-3">
          <span className="text-sm">
            <span className="block font-semibold">{CATEGORY_LABEL[category]}</span>
            <span className="text-xs text-ink-soft">{weight > 0 ? `${Math.round(weight * 100)}% of score` : "Not counted"}</span>
          </span>
          <span aria-hidden className={cn("relative overflow-hidden rounded-sm", score === null ? "hatch" : "bg-rule")} style={{ height: 4 + weight * 48 }}>
            {score !== null && <span className={cn("absolute inset-y-0 left-0", weight > 0 ? "bg-pen" : "bg-line")} style={{ width: `${score}%` }} />}
          </span>
          <span className="whitespace-nowrap text-right font-display font-bold tabular-nums">
            {score === null ? <span className="font-sans text-xs font-normal text-ink-soft">No data</span> : Math.round(score)}
          </span>
          {note && <span className="col-span-3 text-sm text-ink-soft empty:hidden">{note(category)}</span>}
        </li>
      ))}
    </ul>
  );
}
