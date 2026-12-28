"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { MajorPicker } from "@/components/start/major-picker";
import { ZipPrompt } from "@/components/start/zip-input";
import { Checkbox, ChipGroup, NumberInput, optionsFrom, RemovableChip, Select } from "@/components/ui/form";
import { Term } from "@/components/ui/term";
import { BAND_LABEL, CONTROL_LABEL, percent, REGIONS, SETTING_LABEL, SIZE_LABEL, STATE_NAME } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Band, Meta, StudentProfile } from "@/types/api";

import { FOCUS_CHOICES, type Filters } from "./filters";

type Props = {
  filters: Filters;
  onChange: (patch: Partial<Filters>) => void;
  student: StudentProfile | null;
  /** Null while the API is down: the lists are then empty and the rest still works. */
  meta: Meta | null;
  stepHref: (step: "scores") => string;
};

const MILES = [10, 25, 50, 100, 150, 250, 500, 1000];

/** A list of numbers to pick from. A value from a phrase or a link that is not on it is added. */
export function NumberSelect({ options, value, format, any, onChange, label, className }: {
  label: string; options: number[]; value: number | null | undefined; format: (value: number) => string;
  /** The choice that turns it off. */
  any?: string;
  onChange: (value: number | null) => void; className?: string;
}) {
  const all = value && !options.includes(value) ? [...options, value].sort((a, b) => a - b) : options;
  return (
    <Select label={label} className={className} value={value ?? ""} onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}>
      {any && <option value="">{any}</option>}
      {all.map((option) => <option key={option} value={option}>{format(option)}</option>)}
    </Select>
  );
}

/** The radius in a distance chip, edited where it is read. */
export function MilesSelect({ value, label, max, onChange }: { value: number; label: string; max: number; onChange: (value: number) => void }) {
  const options = [...new Set([...MILES, value])].filter((miles) => miles <= max).sort((a, b) => a - b);
  return (
    <span className="relative inline-flex">
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="cursor-pointer appearance-none rounded-sm border-b border-dashed border-pen bg-transparent py-2 pl-0.5 pr-4 font-semibold tabular-nums"
      >
        {options.map((miles) => <option key={miles} value={miles}>{miles}</option>)}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-0 top-1/2 size-3.5 -translate-y-1/2" />
    </span>
  );
}

/** Searches once the typing stops, not on every digit of "20000". */
function MaxPrice({ value, onCommit }: { value: number | null; onCommit: (value: number | null) => void }) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  // A typed price on its way to the address, and the address it was typed at.
  const waiting = useRef<{ save: () => void; timer: ReturnType<typeof setTimeout>; at: string } | null>(null);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  // Closing the menu or sheet keeps the price. Back, or a link to another page, leaves it behind.
  useEffect(() => () => {
    clearTimeout(waiting.current?.timer);
    if (waiting.current?.at === window.location.href) waiting.current.save();
  }, []);
  const settle = () => {
    clearTimeout(waiting.current?.timer);
    waiting.current?.save();
    waiting.current = null;
  };
  return (
    <NumberInput
      label="Most you’d pay a year"
      prefix="$"
      placeholder="Any price"
      value={draft}
      onValue={(next) => {
        const amount = next === null ? null : Math.min(next, 200_000);
        setDraft(amount);
        clearTimeout(waiting.current?.timer);
        waiting.current = { save: () => onCommit(amount), timer: setTimeout(settle, 600), at: window.location.href };
      }}
      onBlur={settle}
      onKeyDown={(event) => { if (event.key === "Enter") settle(); }}
    />
  );
}

type Section = { key: string; label: string; on: (filters: Filters) => number; fields: (props: Props) => ReactNode };
const PANEL_WIDTH = 384;
const size = (list?: unknown[] | null) => list?.length ?? 0;
const given = (value: unknown) => (value ? 1 : 0);

/** The filter form in parts: each is a menu on wide screens and a block of one sheet on phones. */
const SECTIONS: Section[] = [
  {
    key: "major", label: "Major", on: (f) => given(f.major),
    fields: ({ filters, onChange, meta }) => (
      <MajorPicker majors={meta?.majors ?? []} value={filters.major ?? null} none="Any major" listClassName="h-56" onChange={(major) => onChange({ major })} />
    ),
  },
  {
    key: "where", label: "Where", on: (f) => size(f.states) + size(f.regions) + given(f.near) + given(f.max_distance_miles),
    fields: ({ filters, onChange, meta, student }) => (
      <>
        <div>
          <Select label="States" value="" onChange={(event) => onChange({ states: [...(filters.states ?? []), event.target.value] })}>
            <option value="">{size(filters.states) ? "Add another state" : "Any state"}</option>
            {(meta?.states ?? []).filter((code) => !filters.states?.includes(code)).map((code) => <option key={code} value={code}>{STATE_NAME[code]}</option>)}
          </Select>
          {size(filters.states) > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {filters.states!.map((code) => (
                <RemovableChip key={code} onRemove={() => onChange({ states: filters.states!.filter((other) => other !== code) })}>{STATE_NAME[code]}</RemovableChip>
              ))}
            </div>
          )}
        </div>
        <ChipGroup legend="Regions" options={REGIONS.map((value) => ({ value, label: value }))} value={filters.regions ?? []} onChange={(regions) => onChange({ regions })} />
        <NumberSelect
          label="Distance from home" any="Any distance" options={MILES} value={filters.max_distance_miles}
          format={(miles) => `Within ${miles.toLocaleString("en-US")} miles`} onChange={(miles) => onChange({ max_distance_miles: miles })}
        />
        <ZipPrompt needed={Boolean(filters.max_distance_miles) && !student?.home_zip3} />
        {filters.near ? (
          <NumberSelect
            label={`Distance from ${filters.near}`} any="Any distance" options={MILES.filter((miles) => miles <= 500)} value={filters.near_miles ?? 25}
            format={(miles) => `Within ${miles} miles`} onChange={(miles) => onChange(miles ? { near_miles: miles } : { near: null })}
          />
        ) : (
          <p className="text-sm text-ink-soft">To look around a city, type something like “near Boston” in the search box.</p>
        )}
      </>
    ),
  },
  {
    key: "price", label: "Price", on: (f) => given(f.max_cost),
    fields: ({ filters, onChange, student }) => (
      <>
        <MaxPrice value={filters.max_cost ?? null} onCommit={(max_cost) => onChange({ max_cost })} />
        <p className="text-sm text-ink-soft">
          Compared with {student?.income ? "the estimated price for your family’s income" : "what the average family pays"}, after
          grants{student?.home_state ? ", with out-of-state tuition where it applies" : ""}.
        </p>
      </>
    ),
  },
  {
    key: "chance", label: "Getting in",
    on: (f) => size(f.chances) + given(f.min_admission_rate) + given(f.max_admission_rate) + given(f.test_optional),
    fields: ({ filters, onChange, student, stepHref }) => (
      <>
        <ChipGroup
          legend="Your chances"
          hint={student?.sat || student?.act
            ? "From each college’s admit rate and where your score falls in its range."
            : <>From each college’s admit rate. <Link className="link" href={stepHref("scores")}>Add a test score</Link> to make it about you.</>}
          options={optionsFrom<Band>(BAND_LABEL).filter(({ value }) => value !== "unknown")}
          value={filters.chances ?? []}
          onChange={(chances) => onChange({ chances })}
        />
        <div className="grid grid-cols-2 gap-3">
          <NumberSelect label="Admits at least" any="Any" options={[0.25, 0.5, 0.75]} value={filters.min_admission_rate} format={percent} onChange={(rate) => onChange({ min_admission_rate: rate })} />
          <NumberSelect label="Admits at most" any="Any" options={[0.15, 0.25, 0.5]} value={filters.max_admission_rate} format={percent} onChange={(rate) => onChange({ max_admission_rate: rate })} />
        </div>
        <Checkbox label="Test scores not required" checked={filters.test_optional ?? false} onChange={(event) => onChange({ test_optional: event.target.checked })} />
      </>
    ),
  },
  {
    key: "campus", label: "Campus", on: (f) => size(f.controls) + size(f.sizes) + size(f.settings) + size(f.focus),
    fields: ({ filters, onChange }) => (
      <>
        <ChipGroup legend="Public or private" options={optionsFrom(CONTROL_LABEL)} value={filters.controls ?? []} onChange={(controls) => onChange({ controls })} />
        <ChipGroup legend="Undergraduates" options={optionsFrom(SIZE_LABEL)} value={filters.sizes ?? []} onChange={(sizes) => onChange({ sizes })} />
        <ChipGroup legend="Setting" options={optionsFrom(SETTING_LABEL)} value={filters.settings ?? []} onChange={(settings) => onChange({ settings })} />
        <ChipGroup legend="Community" options={optionsFrom(FOCUS_CHOICES)} value={filters.focus ?? []} onChange={(focus) => onChange({ focus })} />
      </>
    ),
  },
  {
    key: "graduation", label: "Graduation", on: (f) => given(f.min_graduation_rate),
    fields: ({ filters, onChange, meta }) => (
      <>
        <NumberSelect
          label="Students who graduate" any="Any rate" options={[0.4, 0.5, 0.6, 0.7, 0.8, 0.9]} value={filters.min_graduation_rate}
          format={(rate) => `${percent(rate)} or more`} onChange={(rate) => onChange({ min_graduation_rate: rate })}
        />
        <p className="text-sm text-ink-soft">The <Term k="graduation_rate">graduation rate</Term> counts who finishes within six years.{meta && ` At the typical college it is ${percent(meta.national.graduation_rate)}.`}</p>
      </>
    ),
  },
];

/** Every filter at once, for the sheet on phones. */
export function FilterForm(props: Props) {
  return (
    <div className="divide-y divide-rule">
      {SECTIONS.map(({ key, label, fields }) => (
        <section key={key} aria-label={label} className="space-y-5 py-6 first:pt-0 last:pb-0">
          <h3>{label}</h3>
          {fields(props)}
        </section>
      ))}
    </div>
  );
}

/** One menu per section, for wide screens. */
export function FilterBar({ onOpen, ...props }: Props & { onOpen: () => void }) {
  return (
    <div role="group" aria-label="Filters" className="flex flex-wrap gap-2">
      {SECTIONS.map(({ key, label, on, fields }) => (
        <FilterMenu key={key} label={label} on={on(props.filters)} onOpen={onOpen}>{() => fields(props)}</FilterMenu>
      ))}
    </div>
  );
}

/**
 * A button with a panel under it. The native popover closes on Esc and on a press elsewhere, and
 * puts its contents next in the tab order.
 */
function FilterMenu({ label, on, onOpen, children }: { label: string; on: number; onOpen: () => void; children: () => ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const place = () => {
      const anchor = button.current!.getBoundingClientRect();
      // In page coordinates, so the panel scrolls with its button.
      element.style.top = `${anchor.bottom + window.scrollY + 6}px`;
      element.style.left = `${Math.min(anchor.left, document.documentElement.clientWidth - PANEL_WIDTH - 16) + window.scrollX}px`;
    };
    const onToggle = (event: Event) => {
      const isOpen = (event as ToggleEvent).newState === "open";
      setOpen(isOpen);
      if (!isOpen) return;
      // Before it shows, so it never appears in the wrong place first.
      place();
      onOpen();
    };
    element.addEventListener("beforetoggle", onToggle);
    window.addEventListener("resize", place);
    return () => {
      element.removeEventListener("beforetoggle", onToggle);
      window.removeEventListener("resize", place);
    };
  }, [onOpen]);

  return (
    <div>
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        aria-expanded={open}
        className={cn(
          "inline-flex min-h-touch items-center gap-1.5 rounded border px-3 text-sm font-semibold transition-transform ease-out active:scale-[0.98]",
          on ? "border-pen bg-pen-tint text-pen" : "border-line bg-paper hover:border-ink", open && !on && "border-ink",
        )}
      >
        {label}
        {on > 0 && <span className="tabular-nums"><span className="sr-only">, </span>{on}<span className="sr-only"> on</span></span>}
        <ChevronDown aria-hidden className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
      <div ref={panel} id={id} popover="auto" role="group" aria-label={label} style={{ width: PANEL_WIDTH }} className="pop absolute inset-auto m-0 rounded-lg border border-rule bg-paper text-ink shadow-float">
        {open && <div className="space-y-5 p-5">{children()}</div>}
      </div>
    </div>
  );
}
