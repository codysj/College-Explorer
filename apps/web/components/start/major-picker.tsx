"use client";

import { Check, Search } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { interpretQuery } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Major } from "@/types/api";

/**
 * A searchable list of majors. The boxes underneath are radio buttons, so arrows and screen readers
 * work. A word that matches no name ("premed", "cs") is looked up in the API's synonyms.
 */
export function MajorPicker({
  majors, value, onChange, none, listClassName = "h-[min(20rem,42dvh)]",
}: {
  majors: Major[];
  value: string | null;
  onChange: (slug: string | null) => void;
  /** What picking nothing is called here. */
  none: string;
  /** Height of the list, which scrolls. */
  listClassName?: string;
}) {
  const name = useId();
  const [text, setText] = useState("");
  // The choice they came in with goes first. Later picks stay where they were tapped.
  const [pinned] = useState(value);
  const [synonym, setSynonym] = useState<{ query: string; slug: string | null } | null>(null);

  const families = [...new Set(majors.map((major) => major.family))];
  const ordered = [...majors].sort((a, b) => families.indexOf(a.family) - families.indexOf(b.family));

  const query = text.trim().toLowerCase();
  const starts = (label: string) => label.toLowerCase().split(/[\s(]+/).some((_, i, words) => words.slice(i).join(" ").startsWith(query));
  const named = query ? ordered.filter((major) => starts(major.label)) : ordered.filter((major) => major.slug !== pinned);
  const unnamed = query.length >= 2 && named.length === 0;

  useEffect(() => {
    if (!unnamed) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      interpretQuery(query, controller.signal).then(
        ({ filters }) => setSynonym({ query, slug: filters.major ?? null }),
        () => { if (!controller.signal.aborted) setSynonym({ query, slug: null }); },
      );
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, unnamed]);

  const looked = unnamed && synonym?.query === query ? synonym : null;
  const shown = looked?.slug ? majors.filter((major) => major.slug === looked.slug) : named;
  const pinnedMajor = query ? undefined : majors.find((major) => major.slug === pinned);

  const row = (slug: string | null, label: string) => {
    const checked = slug === value;
    return (
      <label
        key={slug ?? "none"}
        className={cn(
          "relative flex min-h-touch cursor-pointer items-center gap-3 px-3 py-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-pen",
          checked ? "bg-pen-tint font-semibold text-pen" : "hover:bg-wash",
        )}
      >
        <input type="radio" name={name} className="absolute inset-0 cursor-pointer opacity-0" checked={checked} onChange={() => onChange(slug)} />
        <span className="min-w-0 flex-1">{label}</span>
        {checked && <Check aria-hidden strokeWidth={3} className="size-4 shrink-0" />}
      </label>
    );
  };

  return (
    <div className="overflow-hidden rounded border border-line">
      <div className="relative border-b border-line">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-[14px] size-4 text-ink-soft" />
        <input
          type="text"
          aria-label="Search majors"
          placeholder="Try psychology, or premed"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          maxLength={60}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // Enter takes the first match. With nothing typed, it belongs to the form around this.
            if (event.key !== "Enter" || !query) return;
            event.preventDefault();
            if (shown[0]) onChange(shown[0].slug);
          }}
          className="h-11 w-full bg-paper pl-9 pr-3 text-base placeholder:text-ink-soft focus-visible:-outline-offset-2"
        />
      </div>
      <fieldset className={cn("min-w-0 overflow-y-auto overscroll-contain", listClassName)}>
        <legend className="sr-only">Major</legend>
        {!query && pinnedMajor && row(pinnedMajor.slug, pinnedMajor.label)}
        {!query && row(null, none)}
        {shown.map((major, index) => (
          <div key={major.slug}>
            {!query && major.family !== shown[index - 1]?.family && (
              <p className="border-t border-rule bg-wash px-3 py-1.5 text-xs font-semibold text-ink-soft">{major.family}</p>
            )}
            {row(major.slug, major.label)}
          </div>
        ))}
        <p role="status" className={cn("px-3 text-sm text-ink-soft", (looked || !majors.length) && "py-3")}>
          {!majors.length && "The list of majors isn’t loading right now. You can skip this and come back."}
          {looked?.slug && `We file “${text.trim()}” under this one.`}
          {majors.length > 0 && looked && !looked.slug && `Nothing matches “${text.trim()}”. Try a broader word, such as “business” or “art”.`}
        </p>
      </fieldset>
    </div>
  );
}
