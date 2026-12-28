import type { ReactNode } from "react";

import { percent, UNKNOWN } from "@/lib/format";
import { cn } from "@/lib/utils";

/** One question on the left, which stays in view on wide screens, and the data that answers it on the right. */
export function Section({ id, title, body, source, children }: {
  id: string;
  title: string;
  body?: ReactNode;
  /** Which release the numbers come from. */
  source?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="border-t border-rule md:scroll-mt-8">
      <div className="wrap grid gap-x-16 gap-y-8 py-12 md:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="lg:sticky lg:top-36 lg:self-start">
          <h2 id={`${id}-title`}>{title}</h2>
          {body && <div className="mt-3 max-w-[34rem] space-y-3 text-ink-soft">{body}</div>}
          {source && <p className="mt-4 max-w-[34rem] text-xs text-ink-soft">{source}</p>}
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

/** A bar, with a tick where the national median falls. Decoration: say both numbers in text beside it. */
export function TickBar({ value, national, max, mine, className }: {
  value: number | null;
  national?: number | null;
  max: number;
  /** Drawn in pen, for the student's own row. */
  mine?: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("relative block h-3.5", className)}>
      <span className="absolute inset-x-0 top-1/2 h-px bg-rule" />
      {value !== null && (
        <span className={cn("absolute inset-y-[2px] left-0 rounded-r-sm", mine ? "bg-pen" : "bg-line")} style={{ width: `${(value / max) * 100}%` }} />
      )}
      {national != null && (
        <span className="absolute inset-y-[-3px] w-[3px] -translate-x-full bg-ink ring-1 ring-paper" style={{ left: `${(national / max) * 100}%` }} />
      )}
    </span>
  );
}

export const TickKey = ({ children }: { children: ReactNode }) => (
  <span className="inline-flex items-center gap-1.5"><i aria-hidden className="h-3.5 w-[3px] shrink-0 bg-ink" />{children}</span>
);

/** A share of students against the national median, as one row of a list. */
export function RateRow({ label, note, rate, national }: { label: ReactNode; note: ReactNode; rate: number | null; national: number }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-6 gap-y-3 border-b border-rule py-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_5rem]">
      <div>
        <p className="font-semibold">{label}</p>
        <p className="text-sm text-ink-soft">{note}</p>
      </div>
      <div className="order-last col-span-2 sm:order-none sm:col-span-1">
        {rate !== null && <TickBar value={rate} national={national} max={1} className="mb-1.5" />}
        <p className="text-xs text-ink-soft">National median {percent(national)}</p>
      </div>
      <p className={cn("text-right", rate === null ? "text-sm text-ink-soft" : "font-display text-2xl font-bold tabular-nums")}>
        {rate === null ? UNKNOWN : percent(rate)}
      </p>
    </li>
  );
}
