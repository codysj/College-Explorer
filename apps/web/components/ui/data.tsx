import type { ReactNode } from "react";

import { BAND_LABEL, UNKNOWN } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Band } from "@/types/api";

const BAND_COLOR: Record<Band, string> = {
  likely: "bg-likely-tint text-likely",
  target: "bg-target-tint text-target",
  reach: "bg-reach-tint text-reach",
  unknown: "bg-wash text-ink-soft",
};

export const BandBadge = ({ band, className }: { band: Band; className?: string }) => (
  <span className={cn("inline-flex min-h-[26px] items-center whitespace-nowrap rounded-sm px-2 text-sm font-semibold", BAND_COLOR[band], className)}>
    {BAND_LABEL[band]}
  </span>
);

/** One number with what it is, how to read it, and how old it is. Pass a formatted value, or null when unpublished. */
export function Stat({
  label, value, context, year, size = "md", className,
}: {
  label: ReactNode;
  value: string | null;
  /** Such as "National median 64%". */
  context?: ReactNode;
  year?: string;
  size?: "md" | "lg";
  className?: string;
}) {
  const missing = value === null || value === UNKNOWN;
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-sm font-medium text-ink-soft">{label}</p>
      <p
        className={cn(
          "mt-0.5",
          missing
            ? "py-1 text-base text-ink-soft"
            : cn("font-display font-bold tabular-nums tracking-tight", size === "lg" ? "text-4xl" : "text-2xl"),
        )}
      >
        {missing ? UNKNOWN : value}
      </p>
      {(context || year) && (
        <p className="mt-0.5 text-xs text-ink-soft">
          {context}
          {context && year && " · "}
          {year}
        </p>
      )}
    </div>
  );
}

const place = (value: number, min: number, max: number) => Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

/**
 * The middle half of enrolled students' scores, with the student's own marked in pen. Labels slide
 * back from the edges by their own width, so they never leave the scale.
 */
export function RangeBar({
  label, low, high, min, max, you = null, format = String, className,
}: {
  /** Names the scale for screen readers, such as "ACT". */
  label: string;
  low: number | null;
  high: number | null;
  min: number;
  max: number;
  you?: number | null;
  format?: (value: number) => string;
  className?: string;
}) {
  if (low === null || high === null) return <p className={cn("text-sm text-ink-soft", className)}>{UNKNOWN}</p>;
  const from = place(low, min, max);
  const to = place(high, min, max);
  const middle = (from + to) / 2;
  const mark = you === null ? null : place(you, min, max);
  const spoken = `${label}: middle half ${format(low)} to ${format(high)}.${you === null ? "" : ` You: ${format(you)}.`}`;
  return (
    <div role="img" aria-label={spoken} className={cn("relative text-xs tabular-nums", mark === null ? "h-9" : "h-14", className)}>
      <span className="absolute inset-x-0 bottom-[27px] h-px bg-line" />
      <span className="absolute bottom-[23px] h-[9px] rounded-sm bg-ink-soft" style={{ left: `${from}%`, width: `${Math.max(to - from, 1)}%` }} />
      <span className="absolute bottom-0 whitespace-nowrap text-ink-soft" style={{ left: `${middle}%`, transform: `translateX(-${middle}%)` }}>
        {format(low)} to {format(high)}
      </span>
      {mark !== null && you !== null && (
        <>
          <span className="absolute bottom-[17px] h-[21px] w-[3px] -translate-x-1/2 rounded-full bg-pen ring-2 ring-paper" style={{ left: `${mark}%` }} />
          <span className="absolute top-0 whitespace-nowrap font-semibold text-pen" style={{ left: `${mark}%`, transform: `translateX(-${mark}%)` }}>
            You {format(you)}
          </span>
        </>
      )}
    </div>
  );
}

/** A ballpoint circle around the one number the student picked. The parent must be `relative`. */
export const PenLoop = () => (
  <svg aria-hidden viewBox="0 0 100 40" preserveAspectRatio="none" className="pointer-events-none absolute -inset-x-3 -inset-y-1 h-[calc(100%+8px)] w-[calc(100%+24px)] overflow-visible">
    <path d="M78 5C58-1 22 0 8 10-6 21 6 36 38 38c34 2 60-4 60-18C98 7 70 2 40 4" fill="none" stroke="var(--pen)" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
  </svg>
);
