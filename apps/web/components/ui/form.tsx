"use client";

import { Check, ChevronDown, X } from "lucide-react";
import { useId, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";

import { IMPORTANCE_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";

type FieldProps = { label: ReactNode; hint?: ReactNode; error?: ReactNode; className?: string };

const CONTROL =
  "min-h-touch w-full rounded border border-line bg-paper text-base text-ink placeholder:text-ink-soft hover:border-ink aria-[invalid=true]:border-reach";

/** Label, hint, and error around one control. Input, NumberInput, and Select already include it. */
function Field({ id, label, hint, error, className, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      {children}
      {(hint || error) && (
        <p id={`${id}-note`} className={cn("mt-1.5 text-xs", error ? "font-semibold text-reach" : "text-ink-soft")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

const described = (id: string, { hint, error }: Pick<FieldProps, "hint" | "error">) => ({
  id, "aria-describedby": hint || error ? `${id}-note` : undefined, "aria-invalid": error ? true : undefined,
});

type Affixes = { /** Such as "$". */ prefix?: string; /** Such as "a year". */ suffix?: string };

export function Input({
  label, hint, error, className, prefix, suffix, ...props
}: Omit<ComponentProps<"input">, "prefix"> & FieldProps & Affixes) {
  const generated = useId();
  const id = props.id ?? generated;
  return (
    <Field {...{ id, label, hint, error, className }}>
      <span className="relative block">
        {prefix && <Affix className="left-3">{prefix}</Affix>}
        <input
          autoComplete="off"
          {...props}
          {...described(id, { hint, error })}
          className={cn(CONTROL, "px-3", prefix && "pl-7", suffix && "pr-20")}
        />
        {suffix && <Affix className="right-3">{suffix}</Affix>}
      </span>
    </Field>
  );
}

function Affix({ className, children }: { className: string; children: string }) {
  return (
    <span aria-hidden className={cn("pointer-events-none absolute inset-y-0 flex items-center text-ink-soft", className)}>
      {children}
    </span>
  );
}

/** Whole dollars from text as people and letters write it: "$12,345.00" is 12345, and "" is null. */
const wholeNumber = (text: string) => {
  const digits = text.split(".")[0].replace(/\D/g, "").slice(0, 7);
  return digits === "" ? null : Number(digits);
};

/**
 * A whole number or nothing. An empty box is null, never 0. While typing, the box keeps exactly what
 * was typed: rewriting it mid-word turns "345.00" into 34500 and drops the selection Tab made.
 */
export function NumberInput({
  value, onValue, onFocus, onBlur, ...props
}: Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type"> & {
  value: number | null;
  onValue: (value: number | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Input
      inputMode="numeric"
      {...props}
      value={draft ?? value?.toLocaleString("en-US") ?? ""}
      onFocus={(event) => { setDraft(event.target.value); onFocus?.(event); }}
      onBlur={(event) => { setDraft(null); onBlur?.(event); }}
      onChange={(event) => { setDraft(event.target.value); onValue(wholeNumber(event.target.value)); }}
    />
  );
}

export function Select({ label, hint, error, className, children, ...props }: ComponentProps<"select"> & FieldProps) {
  const generated = useId();
  const id = props.id ?? generated;
  return (
    <Field {...{ id, label, hint, error, className }}>
      <span className="relative block">
        <select {...props} {...described(id, { hint, error })} className={cn(CONTROL, "appearance-none pl-3 pr-10")}>
          {children}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-soft" />
      </span>
    </Field>
  );
}

export function Checkbox({ label, hint, className, ...props }: Omit<ComponentProps<"input">, "type"> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <label className={cn("flex min-h-touch cursor-pointer items-start gap-3 py-2.5", className)}>
      <span className="relative mt-0.5 size-5 shrink-0">
        <input
          type="checkbox"
          {...props}
          className="peer size-5 cursor-pointer appearance-none rounded-sm border border-line bg-paper checked:border-pen checked:bg-pen"
        />
        <Check aria-hidden strokeWidth={3} className="pointer-events-none absolute inset-0 m-auto hidden size-3.5 text-on-pen peer-checked:block" />
      </span>
      <span className="min-w-0">
        {label}
        {hint && <span className="block text-sm text-ink-soft">{hint}</span>}
      </span>
    </label>
  );
}

export type Option<T extends string> = { value: T; label: string };

/** `{small: "Under 3,000"}` to options. Keeps the order the record was written in. */
export const optionsFrom = <T extends string>(labels: Record<T, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label })) as Option<T>[];

type GroupProps = { legend: ReactNode; /** Keep the question for screen readers when a heading already shows it. */ hideLegend?: boolean; hint?: ReactNode; className?: string };

function Group({ legend, hideLegend, hint, className, children }: GroupProps & { children: ReactNode }) {
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className={cn("mb-1.5 text-sm font-semibold", hideLegend && "sr-only")}>{legend}</legend>
      {hint && <p className="mb-2 text-xs text-ink-soft">{hint}</p>}
      {children}
    </fieldset>
  );
}

/** Pick any number of options. Checkboxes underneath, so the group and its state are announced. */
export function ChipGroup<T extends string>({
  options, value, onChange, ...group
}: GroupProps & { options: Option<T>[]; value: T[]; onChange: (value: T[]) => void }) {
  return (
    <Group {...group}>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const checked = value.includes(option.value);
          return (
            <label
              key={option.value}
              className={cn(
                "relative inline-flex min-h-touch cursor-pointer items-center gap-1.5 rounded border px-3 text-sm font-medium",
                "transition-transform ease-out active:scale-[0.98] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pen",
                checked ? "border-pen bg-pen-tint text-pen" : "border-line bg-paper hover:border-ink",
              )}
            >
              <input
                type="checkbox"
                className="absolute inset-0 cursor-pointer opacity-0"
                checked={checked}
                onChange={() => onChange(checked ? value.filter((other) => other !== option.value) : [...value, option.value])}
              />
              {checked && <Check aria-hidden strokeWidth={3} className="size-3.5" />}
              {option.label}
            </label>
          );
        })}
      </div>
    </Group>
  );
}

/** Pick exactly one of a few short options. Radio buttons underneath, so arrow keys work. */
export function SegmentedControl<T extends string>({
  options, value, onChange, ...group
}: GroupProps & { options: Option<T>[]; value: T | null; onChange: (value: T) => void }) {
  const name = useId();
  return (
    <Group {...group}>
      <div className="flex overflow-hidden rounded border border-line bg-paper has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pen">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              "relative flex min-h-touch min-w-0 flex-1 cursor-pointer items-center justify-center border-l border-line px-2.5 text-center text-sm font-semibold leading-tight first:border-l-0",
              option.value === value ? "bg-pen text-on-pen" : "hover:bg-wash",
            )}
          >
            <input
              type="radio"
              name={name}
              className="absolute inset-0 cursor-pointer opacity-0"
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </Group>
  );
}

/** How much something matters, 0 to 4, always shown as a word. */
export function ImportanceSlider({
  label, hint, value, onChange, className,
}: FieldProps & { value: number; onChange: (value: number) => void }) {
  const id = useId();
  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="font-semibold">{label}</label>
        <output htmlFor={id} className={cn("text-sm font-semibold", value ? "text-pen" : "text-ink-soft")}>{IMPORTANCE_LABEL[value]}</output>
      </div>
      {hint && <p id={`${id}-note`} className="text-sm text-ink-soft">{hint}</p>}
      <input
        id={id}
        type="range"
        min={0}
        max={4}
        step={1}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-valuetext={IMPORTANCE_LABEL[value]}
        aria-describedby={hint ? `${id}-note` : undefined}
        className="range"
        style={{ "--fill": `${value * 25}%` } as CSSProperties}
      />
    </div>
  );
}

/** A filter that is on, with a way to take it off. */
export function RemovableChip({ children, onRemove }: { children: string; onRemove: () => void }) {
  return (
    <button
      type="button"
      onClick={onRemove}
      className="relative inline-flex min-h-[36px] items-center gap-1.5 rounded border border-pen bg-pen-tint pl-3 pr-2 text-sm font-medium text-pen transition-transform ease-out after:absolute after:inset-x-0 after:-inset-y-1 active:scale-[0.98]"
    >
      <span className="sr-only">Remove </span>
      {children}
      <X aria-hidden className="size-4" />
    </button>
  );
}
