"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { suggestSchools } from "@/lib/api";
import { schoolHref } from "@/lib/format";
import { cn, exploreHref } from "@/lib/utils";
import type { SchoolSuggestion } from "@/types/api";

/** As many as fit above a phone keyboard with a little scrolling. */
const MAX_OPTIONS = 6;

type Found = { query: string; schools: SchoolSuggestion[]; failed?: boolean };

/**
 * School typeahead, following the ARIA combobox pattern. By default a pick opens the school and
 * Enter on anything else searches Explore for the phrase. Pass `onPick` to add a school to
 * something instead; free text is then off, because only a real school is an answer.
 */
export function SchoolSearch({
  onPick, onNavigate, onSearch, size = "md", label = "Search colleges", placeholder, defaultValue = "", autoFocus, className,
}: {
  onPick?: (school: SchoolSuggestion) => void;
  /** Runs when the search leaves for another page, for a parent that should close. */
  onNavigate?: () => void;
  /** Takes a typed phrase instead of opening Explore for it. Picking a school still opens the school. */
  onSearch?: (phrase: string) => void;
  size?: "md" | "lg";
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  /** Take focus when the surrounding Dialog opens. */
  autoFocus?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(defaultValue);
  const [givenText, setGivenText] = useState(defaultValue);
  if (givenText !== defaultValue) {
    // The page changed the search (a chip removed, the back button), so show what it is now.
    setGivenText(defaultValue);
    setText(defaultValue);
  }
  const [found, setFound] = useState<Found>({ query: "", schools: [] });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const query = text.trim();
  // No college has a digit in its name, and this may be a score or an income half typed. Suggestions
  // are asked for in an address, so such a phrase never is.
  const hasDigit = /\d/.test(query);
  useEffect(() => {
    if (!open || query.length < 2 || hasDigit) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const schools = await suggestSchools(query, controller.signal, MAX_OPTIONS);
        setFound({ query, schools });
      } catch {
        if (!controller.signal.aborted) setFound({ query, schools: [], failed: true });
      }
      setActive(-1);
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, open, hasDigit]);

  useEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  // Earlier results stay up while the next ones load, so the list does not blink on every key.
  const ready = query.length >= 2 && !hasDigit && found.query !== "";
  const schools = ready ? found.schools : [];
  const searchesText = !onPick && query.length >= 2;
  const optionCount = schools.length + (searchesText ? 1 : 0);
  const settled = hasDigit || found.query === query;
  const message = settled && !schools.length
    ? found.failed && !hasDigit ? "Suggestions aren’t loading right now." : onPick ? `No college matches “${query}”.` : null
    : null;
  const expanded = open && query.length >= 2 && (optionCount > 0 || message !== null);

  function leave(href: string) {
    setOpen(false);
    router.push(href);
    onNavigate?.();
  }

  function choose(index: number) {
    const school = schools[index];
    if (!school && onSearch) {
      setOpen(false);
      return onSearch(query);
    }
    if (!school) return leave(exploreHref(query));
    if (!onPick) return leave(schoolHref(school));
    onPick(school);
    setText("");
    setOpen(false);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!expanded) return setOpen(true);
      if (!optionCount) return;
      // -1 is the text box itself, so the arrows loop through it.
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => ((index + 1 + step + optionCount + 1) % (optionCount + 1)) - 1);
    } else if (event.key === "Enter" && expanded && active >= 0) {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Enter" && onPick) {
      event.preventDefault();
      if (settled && schools.length) choose(0);
    } else if (event.key === "Escape" && expanded) {
      // Inside a dialog, the first Esc closes the list and the second closes the dialog.
      event.preventDefault();
      setOpen(false);
    }
  }

  const field = (
    <div
      ref={root}
      className="relative"
      onBlur={(event) => { if (!root.current?.contains(event.relatedTarget)) setOpen(false); }}
    >
      <Search aria-hidden className={cn("pointer-events-none absolute text-ink-soft", size === "lg" ? "left-4 top-[18px] size-5 max-sm:hidden" : "left-3 top-[14px] size-4")} />
      <input
        name="q"
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint={onPick ? "done" : "search"}
        maxLength={200}
        data-autofocus={autoFocus || undefined}
        placeholder={placeholder ?? "College name"}
        value={text}
        onChange={(event) => { setText(event.target.value); setActive(-1); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className={cn(
          "w-full rounded border border-line bg-paper text-ink placeholder:text-ink-soft hover:border-ink",
          size === "lg" ? "h-14 border-2 border-ink pl-4 pr-16 text-lg sm:pl-12 sm:pr-28" : "h-11 pl-9 pr-3 text-base",
        )}
      />
      {expanded && (
        <div className="absolute inset-x-0 top-full z-40 mt-1.5 overflow-hidden rounded-lg border border-rule bg-paper shadow-float">
          <ul id={listId} role="listbox" aria-label={label}>
            {schools.map((school, index) => (
              <Item key={school.school_id} id={`${listId}-${index}`} active={index === active} onHover={() => setActive(index)} onChoose={() => choose(index)}>
                <span className="block truncate font-medium">{school.name}</span>
                <span className="block text-sm text-ink-soft">{school.city}, {school.state}</span>
              </Item>
            ))}
            {searchesText && (
              <Item id={`${listId}-${schools.length}`} active={active === schools.length} onHover={() => setActive(schools.length)} onChoose={() => choose(schools.length)} className={schools.length ? "border-t border-rule" : ""}>
                <span className="block truncate">Search all colleges for <strong className="font-semibold">“{query}”</strong></span>
              </Item>
            )}
          </ul>
          {message && <p className="px-4 py-3 text-sm text-ink-soft">{message}</p>}
        </div>
      )}
      <span role="status" className="sr-only">
        {expanded && settled ? message ?? `${schools.length} ${schools.length === 1 ? "college" : "colleges"} found` : ""}
      </span>
    </div>
  );

  if (onPick) return <div className={className}>{field}</div>;
  return (
    // A real form, so it still searches before the script has loaded.
    <Form action="/explore" role="search" className={cn("relative", className)} onSubmit={(event) => {
      event.preventDefault();
      setOpen(false);
      if (onSearch) onSearch(query);
      else leave(exploreHref(query));
    }}>
      {field}
      {size === "lg" && (
        <Button type="submit" variant="primary" className="absolute right-1.5 top-1.5 max-sm:w-11 max-sm:px-0">
          <Search aria-hidden className="size-5 sm:hidden" />
          <span className="max-sm:sr-only">Search</span>
        </Button>
      )}
    </Form>
  );
}

function Item({ id, active, onHover, onChoose, className, children }: {
  id: string; active: boolean; onHover: () => void; onChoose: () => void; className?: string; children: React.ReactNode;
}) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      onPointerMove={onHover}
      // Keeps focus in the text box, so the list does not close before the click lands.
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onChoose}
      className={cn("min-h-touch cursor-pointer px-4 py-2.5", active && "bg-pen-tint", className)}
    >
      {children}
    </li>
  );
}
