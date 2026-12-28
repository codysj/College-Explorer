"use client";

import { useEffect, useState } from "react";

import { ApiError, getSchool, searchSchools } from "@/lib/api";
import type { SchoolCard, SchoolProfile, StudentProfile } from "@/types/api";

/**
 * Cards (personal to the student) and profiles for a few schools. Earlier results stay up while new
 * ones load, and `ids` in a response tells the caller which ids the server knows.
 */
export function useSchools(ids: number[], student: StudentProfile | null) {
  const key = ids.join(",");
  const studentKey = JSON.stringify(student ?? {});
  const [cards, setCards] = useState<{ key: string; byId: Map<number, SchoolCard> }>({ key: "", byId: new Map() });
  const [profiles, setProfiles] = useState<Record<number, SchoolProfile>>({});
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    searchSchools(
      { filters: { school_ids: key.split(",").map(Number) }, student: JSON.parse(studentKey), page_size: 60 },
      { signal: controller.signal },
    ).then(
      (response) => {
        setCards({ key, byId: new Map(response.results.map((school) => [school.school_id, school])) });
        setError(null);
      },
      (reason) => { if (!controller.signal.aborted) setError(reason as ApiError); },
    );
    return () => controller.abort();
  }, [key, studentKey, attempt]);

  useEffect(() => {
    if (!key) return;
    let live = true;
    for (const id of key.split(",").map(Number)) {
      getSchool(id).then(
        (profile) => { if (live) setProfiles((all) => ({ ...all, [id]: profile })); },
        // An unknown id is dropped by the search; anything else is worth saying.
        (reason: ApiError) => { if (live && reason.status !== 404) setError(reason); },
      );
    }
    return () => { live = false; };
  }, [key, attempt]);

  return { cards: cards.byId, cardsKey: cards.key, profiles, error, retry: () => { setError(null); setAttempt((n) => n + 1); } };
}
