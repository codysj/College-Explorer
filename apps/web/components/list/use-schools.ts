import { useEffect, useState } from "react";

import { searchSchools } from "@/lib/api";
import type { SchoolCard, StudentProfile } from "@/types/api";

/** Current facts for these ids, personalized when there is a profile. Old answers stay up while new ones load. */
export function useSchools(ids: number[], student: StudentProfile | null) {
  const [cards, setCards] = useState<Map<number, SchoolCard>>(new Map());
  const [loaded, setLoaded] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([[...ids].sort((a, b) => a - b), student]);

  useEffect(() => {
    const [wanted, profile] = JSON.parse(key) as [number[], StudentProfile | null];
    if (!wanted.length) return;
    const controller = new AbortController();
    setFailed(false);
    searchSchools(
      { filters: { school_ids: wanted }, student: profile, page_size: 60, sort: "name" },
      { signal: controller.signal },
    ).then(
      (response) => {
        setCards(new Map(response.results.map((card) => [card.school_id, card])));
        setLoaded(key);
      },
      () => !controller.signal.aborted && setFailed(true),
    );
    return () => controller.abort();
  }, [key, attempt]);

  return { cards, loading: ids.length > 0 && loaded !== key && !failed, failed, retry: () => setAttempt((n) => n + 1) };
}
