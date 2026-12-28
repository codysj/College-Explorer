import { useSyncExternalStore } from "react";

import type { StudentProfile } from "@/types/api";

/*
 * Everything a student saves, in one versioned localStorage document. School facts are never
 * stored: pages refetch them by id, so a saved list cannot show last year's numbers.
 */

export const STORAGE_KEY = "college-explorer";
export const MAX_COMPARE = 4;
/** One POST /search returns at most 60 schools, so a longer list could not be loaded at once. */
export const MAX_LIST = 60;

export const STATUSES = ["considering", "applying", "submitted", "accepted", "waitlisted", "denied", "committed"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = {
  considering: "Considering", applying: "Applying", submitted: "Submitted", accepted: "Accepted",
  waitlisted: "Waitlisted", denied: "Not admitted", committed: "Committed",
};

export const PLANS = ["ED", "EA", "REA", "RD", "rolling"] as const;
export type Plan = (typeof PLANS)[number];
export const PLAN_LABEL: Record<Plan, string> = {
  ED: "Early decision", EA: "Early action", REA: "Restrictive early action", RD: "Regular decision", rolling: "Rolling",
};

export const TASKS = ["essays", "recommendations", "transcript", "test_scores", "aid_forms", "fee"] as const;
export type TaskKey = (typeof TASKS)[number];
export const TASK_LABEL: Record<TaskKey, string> = {
  essays: "Essays", recommendations: "Recommendations", transcript: "Transcript",
  test_scores: "Test scores", aid_forms: "FAFSA and aid forms", fee: "Fee or waiver",
};

export const OFFER_FIELDS = [
  "cost_of_attendance", "grants", "work_study", "federal_loans", "parent_loans", "private_loans", "renewable_years",
] as const;
/** An award letter. A blank line is null, never 0. */
export type Offer = Record<(typeof OFFER_FIELDS)[number], number | null>;

export type ListItem = {
  school_id: number;
  /** A label to show while the real record loads. */
  name: string;
  added_at: string;
  status: Status;
  plan: Plan | null;
  deadline: string | null;
  tasks: Record<TaskKey, boolean>;
  notes: string;
  offer: Offer | null;
};

export type Workspace = {
  v: 2;
  student: StudentProfile | null;
  list: ListItem[];
  compare: number[];
  sync?: { code: string; version: number };
};

export const EMPTY_WORKSPACE: Workspace = { v: 2, student: null, list: [], compare: [] };
export const EMPTY_OFFER = Object.fromEntries(OFFER_FIELDS.map((key) => [key, null])) as Offer;

/* ---------- Changes. Pure: each takes a workspace and returns the next one. ---------- */

export const isListed = (ws: Workspace, id: number) => ws.list.some((item) => item.school_id === id);

export function newItem(school: { school_id: number; name: string }, now = new Date()): ListItem {
  return {
    school_id: school.school_id, name: school.name, added_at: now.toISOString(), status: "considering",
    plan: null, deadline: null, notes: "", offer: null,
    tasks: Object.fromEntries(TASKS.map((key) => [key, false])) as ListItem["tasks"],
  };
}

/** Adds items that are not already listed, up to MAX_LIST. `at` puts one back where it was. */
export function addItems(ws: Workspace, items: ListItem[], at = ws.list.length): Workspace {
  const fresh = items.filter((item) => !isListed(ws, item.school_id)).slice(0, MAX_LIST - ws.list.length);
  return fresh.length ? { ...ws, list: [...ws.list.slice(0, at), ...fresh, ...ws.list.slice(at)] } : ws;
}

export function removeItem(ws: Workspace, id: number): Workspace {
  return { ...ws, list: ws.list.filter((item) => item.school_id !== id) };
}

export function updateItem(ws: Workspace, id: number, patch: Partial<Omit<ListItem, "school_id">>): Workspace {
  return { ...ws, list: ws.list.map((item) => (item.school_id === id ? { ...item, ...patch } : item)) };
}

export function setTask(ws: Workspace, id: number, task: TaskKey, done: boolean): Workspace {
  const item = ws.list.find((entry) => entry.school_id === id);
  return item ? updateItem(ws, id, { tasks: { ...item.tasks, [task]: done } }) : ws;
}

export function setOffer(ws: Workspace, id: number, patch: Partial<Offer> | null): Workspace {
  const item = ws.list.find((entry) => entry.school_id === id);
  return item ? updateItem(ws, id, { offer: patch && { ...EMPTY_OFFER, ...item.offer, ...patch } }) : ws;
}

/** Adding a fifth school changes nothing; the caller says so. */
export function toggleCompare(ws: Workspace, id: number): Workspace {
  if (ws.compare.includes(id)) return { ...ws, compare: ws.compare.filter((other) => other !== id) };
  return ws.compare.length < MAX_COMPARE ? { ...ws, compare: [...ws.compare, id] } : ws;
}

export const setCompare = (ws: Workspace, ids: number[]): Workspace => ({
  ...ws, compare: [...new Set(ids)].slice(0, MAX_COMPARE),
});

export const setStudent = (ws: Workspace, student: StudentProfile | null): Workspace => ({ ...ws, student });

export function setSync(ws: Workspace, sync: Workspace["sync"] | null): Workspace {
  const rest = withoutSync(ws);
  return sync ? { ...rest, sync } : rest;
}

/** What gets uploaded: everything except the code itself. */
export const withoutSync = ({ v, student, list, compare }: Workspace): Workspace => ({ v, student, list, compare });

/* ---------- Reading. Salvages what is valid and drops the rest, never throws. ---------- */

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const oneOf = <T extends string>(options: readonly T[], value: unknown): T | null =>
  options.includes(value as T) ? (value as T) : null;
const isId = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;

export function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function parseOffer(value: unknown): Offer | null {
  if (!isObject(value)) return null;
  const amount = (key: string) => {
    const raw = value[key];
    return typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? raw : null;
  };
  return Object.fromEntries(OFFER_FIELDS.map((key) => [key, amount(key)])) as Offer;
}

function parseItem(value: unknown): ListItem | null {
  if (!isObject(value) || !isId(value.school_id)) return null;
  const tasks = isObject(value.tasks) ? value.tasks : {};
  const school = { school_id: value.school_id, name: typeof value.name === "string" ? value.name : "" };
  return {
    ...newItem(school, new Date(0)),
    ...(typeof value.added_at === "string" ? { added_at: value.added_at } : {}),
    status: oneOf(STATUSES, value.status) ?? "considering",
    plan: oneOf(PLANS, value.plan),
    deadline: isDate(value.deadline) ? value.deadline : null,
    tasks: Object.fromEntries(TASKS.map((key) => [key, tasks[key] === true])) as ListItem["tasks"],
    notes: typeof value.notes === "string" ? value.notes : "",
    offer: parseOffer(value.offer),
  };
}

/*
 * The API rejects unknown or invalid profile fields outright, so one bad value saved long ago
 * would fail every search. Check each field and drop only the bad ones.
 */
const integerIn = (low: number, high: number) => (value: unknown) =>
  Number.isInteger(value) && (value as number) >= low && (value as number) <= high;
const matches = (pattern: RegExp) => (value: unknown) => typeof value === "string" && pattern.test(value);
const listOf = (...options: string[]) => (value: unknown) =>
  Array.isArray(value) && value.length <= options.length && value.every((entry) => options.includes(entry));

const STUDENT_FIELDS: Record<keyof StudentProfile, (value: unknown) => boolean> = {
  major: matches(/^[a-z0-9-]{1,60}$/),
  home_state: matches(/^[A-Z]{2}$/),
  home_zip3: matches(/^\d{3}$/),
  income: matches(/^(0-30k|30-48k|48-75k|75-110k|110k\+)$/),
  max_annual_cost: integerIn(0, 200_000),
  sat: integerIn(400, 1600),
  act: integerIn(1, 36),
  regions: listOf("Northeast", "Southeast", "Midwest", "Southwest", "Mountain", "West", "Territories"),
  max_distance_miles: integerIn(1, 6000),
  settings: listOf("city", "suburb", "town", "rural"),
  sizes: listOf("small", "medium", "large"),
  controls: listOf("public", "private"),
  wants: listOf("small_classes", "housing", "division_1", "research", "graduates_on_time", "low_debt"),
  strategy: matches(/^(safer|balanced|ambitious)$/),
  weights: (value) =>
    isObject(value) &&
    Object.entries(value).every(
      ([key, weight]) =>
        ["cost", "academics", "outcomes", "admissions", "location", "campus"].includes(key) && integerIn(0, 4)(weight),
    ),
};

export function parseStudent(value: unknown): StudentProfile | null {
  if (!isObject(value)) return null;
  const valid = Object.entries(STUDENT_FIELDS).filter(([key, check]) => check(value[key]));
  return valid.length ? (Object.fromEntries(valid.map(([key]) => [key, value[key]])) as StudentProfile) : null;
}

/** Accepts anything: localStorage text already parsed, a synced copy, or a document from an older build. */
export function parseWorkspace(value: unknown): Workspace {
  if (!isObject(value)) return EMPTY_WORKSPACE;
  const items = (Array.isArray(value.list) ? value.list : []).map(parseItem).filter((item) => item !== null);
  const compare = (Array.isArray(value.compare) ? value.compare : []).filter(isId);
  const sync = value.sync;
  return setSync(
    setCompare(addItems({ ...EMPTY_WORKSPACE, student: parseStudent(value.student) }, dedupe(items)), compare),
    isObject(sync) && typeof sync.code === "string" && Number.isInteger(sync.version)
      ? { code: sync.code, version: sync.version as number }
      : null,
  );
}

const dedupe = (items: ListItem[]) => [...new Map(items.map((item) => [item.school_id, item])).values()];

/* ---------- Store ---------- */

const listeners = new Set<() => void>();
let text: string | null = null;
let current = EMPTY_WORKSPACE;
// Set once a write fails (storage full or blocked). The tab then keeps working from memory.
let memoryOnly = false;

function read(): Workspace {
  if (memoryOnly) return current;
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return current;
  }
  // The same text must return the same object, or useSyncExternalStore would render forever.
  if (stored !== text) {
    text = stored;
    try {
      current = parseWorkspace(JSON.parse(stored ?? "null"));
    } catch {
      current = EMPTY_WORKSPACE;
    }
  }
  return current;
}

/** For event handlers. In render, use the hooks. */
export const getWorkspace = read;

/**
 * Apply a change to the latest saved copy, which another tab may have written since this one
 * rendered, and tell every subscriber. Returns the result.
 */
export function updateWorkspace(change: (ws: Workspace) => Workspace): Workspace {
  const before = read();
  const next = change(before);
  if (next === before) return before;
  current = next;
  text = JSON.stringify(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, text);
  } catch {
    memoryOnly = true;
  }
  listeners.forEach((notify) => notify());
  return next;
}

function subscribe(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) notify();
  };
  listeners.add(notify);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", onStorage);
  };
}

export const useWorkspace = () => useSyncExternalStore(subscribe, read, () => EMPTY_WORKSPACE);

/** A stable part of the workspace, such as `(ws) => ws.student` or `(ws) => isListed(ws, id)`. */
export const useWorkspaceValue = <T>(select: (ws: Workspace) => T): T =>
  useSyncExternalStore(subscribe, () => select(read()), () => select(EMPTY_WORKSPACE));

/** True once saving has failed: what is on screen will be gone when the tab closes. */
export const useStorageFailed = () => useSyncExternalStore(subscribe, () => memoryOnly, () => false);

/** False on the server and the first render, so a page can show a skeleton and not a false "empty". */
export const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);
