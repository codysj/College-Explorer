import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { searchSchools } from "@/lib/api";
import type { SearchRequest, SearchResponse } from "@/types/api";

/** Long enough to fold a drag of a slider into one request, too short to notice. */
const SETTLE_MS = 80;
const TIMEOUT_MS = 10_000;

type Settled = { key: string; data?: SearchResponse; error?: unknown };

/**
 * Runs a search whenever the body changes, and cancels the one before it. The last good answer
 * stays in `data` while the next one loads or if it fails, so results never blink. Null waits.
 */
export function useSearch(body: SearchRequest | null) {
  const key = body && JSON.stringify(body);
  const [settled, setSettled] = useState<Settled>({ key: "" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(TIMEOUT_MS)]);
        const data = await searchSchools(JSON.parse(key) as SearchRequest, { signal });
        if (!controller.signal.aborted) setSettled({ key, data });
      } catch (error) {
        if (!controller.signal.aborted) setSettled((last) => ({ key, data: last.data, error }));
      }
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, attempt]);

  const loading = key !== null && settled.key !== key;
  return {
    data: settled.data,
    loading,
    error: loading ? undefined : settled.error,
    retry: () => {
      setSettled((last) => ({ key: "", data: last.data }));
      setAttempt((n) => n + 1);
    },
  };
}

/**
 * Slides rows from where they were to where they are after `order` changes. Rows are the elements
 * with a `data-row` id. Rows that were not on the page before fade in.
 */
export function useReorderAnimation(list: RefObject<HTMLElement | null>, order: unknown) {
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
    const before = tops.current;
    tops.current = new Map(rows.map((row) => [row.dataset.row!, row.offsetTop]));
    // A different page or a new search shares no rows, and moving nothing is calmer than fading it all.
    if (!rows.some((row) => before.has(row.dataset.row!)) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timing = { duration: 260, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };
    for (const row of rows) {
      const from = before.get(row.dataset.row!);
      const moved = from === undefined ? 0 : from - row.offsetTop;
      if (from === undefined) row.animate([{ opacity: 0 }, { opacity: 1 }], timing);
      else if (moved) row.animate([{ transform: `translateY(${moved}px)` }, { transform: "none" }], timing);
    }
  }, [list, order]);
}
