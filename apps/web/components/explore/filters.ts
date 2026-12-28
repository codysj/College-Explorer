import {
  BAND_LABEL, CONTROL_LABEL, FOCUS_LABEL, money, percent, REGIONS, SETTING_LABEL, SIZE_LABEL, STATE_NAME,
} from "@/lib/format";
import type { Band, Control, Focus, SearchFilters, Setting, Size, SortKey } from "@/types/api";

/*
 * The search lives in the URL, under the API's own filter names, so a link or the back button
 * always restores it. Nothing personal is here: budget, income, scores, and home come from the
 * student's answers and travel only in the request body.
 *
 * `q` is a phrase the API turns into filters. The moment one of those filters is changed by hand,
 * the phrase is dropped and the filters are written out instead, so the two can never disagree.
 */

/** Only the filters that are on. A missing key means "any". */
export type Filters = SearchFilters;
export type View = "list" | "map";
export type ExploreState = { q: string; filters: Filters; sort: SortKey | null; page: number; view: View };

export const FOCUS_CHOICES: Record<Focus, string> = { ...FOCUS_LABEL, hispanic_serving: "25% or more Hispanic students" };
export const SORT_LABEL: Record<SortKey, string> = {
  fit: "Best fit", cost: "Lowest price", graduation_rate: "Highest graduation rate", earnings: "Highest pay",
  admission_rate: "Easiest to get into", distance: "Closest to home", size: "Largest", name: "Name",
};

const LISTS = {
  states: Object.keys(STATE_NAME), regions: REGIONS, controls: Object.keys(CONTROL_LABEL),
  settings: Object.keys(SETTING_LABEL), sizes: Object.keys(SIZE_LABEL), chances: Object.keys(BAND_LABEL),
  focus: Object.keys(FOCUS_LABEL),
} satisfies Partial<Record<keyof Filters, string[]>>;

const NUMBERS = {
  max_cost: [0, 200_000], max_distance_miles: [1, 6000], near_miles: [1, 500],
  min_graduation_rate: [0, 1], min_admission_rate: [0, 1], max_admission_rate: [0, 1],
} satisfies Partial<Record<keyof Filters, [number, number]>>;

/** Turns filters on or off. Empty values disappear, so two equal searches always have the same URL. */
export function withFilters(filters: Filters, patch: Partial<Filters>): Filters {
  const next = Object.fromEntries(
    Object.entries({ ...filters, ...patch }).filter(([, value]) =>
      Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== "" && value !== false),
  ) as Filters;
  if (!next.near) delete next.near_miles;
  return next;
}

/** Anything unknown or out of range is ignored: the API refuses a whole request over one bad value. */
export function readUrl(params: URLSearchParams): ExploreState {
  const filters: Record<string, unknown> = { near: params.get("near")?.slice(0, 80), name: params.get("name")?.slice(0, 100) };
  for (const [key, allowed] of Object.entries(LISTS)) {
    filters[key] = [...new Set(params.get(key)?.split(","))].filter((value) => (allowed as string[]).includes(value));
  }
  for (const [key, [low, high]] of Object.entries(NUMBERS)) {
    const value = Number(params.get(key) || NaN);
    if (value >= low && value <= high) filters[key] = high === 1 ? value : Math.round(value);
  }
  filters.school_ids = (params.get("school_ids")?.split(",") ?? []).map(Number).filter((id) => Number.isInteger(id) && id > 0).slice(0, 60);
  const major = params.get("major") ?? "";
  if (/^[a-z0-9-]{1,60}$/.test(major)) filters.major = major;
  filters.test_optional = params.get("test_optional") === "true";

  const sort = params.get("sort") ?? "";
  const page = Number(params.get("page"));
  return {
    q: (params.get("q") ?? "").trim().slice(0, 200),
    filters: withFilters({}, filters),
    sort: Object.hasOwn(SORT_LABEL, sort) ? (sort as SortKey) : null,
    page: Number.isInteger(page) && page >= 1 && page <= 500 ? page : 1,
    view: params.get("view") === "map" ? "map" : "list",
  };
}

export function writeUrl({ q, filters, sort, page, view }: ExploreState): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  for (const [key, value] of Object.entries(withFilters(filters, {}))) params.set(key, String(value));
  if (sort) params.set("sort", sort);
  if (page > 1) params.set("page", String(page));
  if (view === "map") params.set("view", view);
  const query = params.toString().replaceAll("%2C", ",");
  return query ? `/explore?${query}` : "/explore";
}

export type Chip = {
  id: string;
  label: string;
  /** The search without this chip. */
  without: Filters;
  /** What a college has to publish to pass, for saying why some were left out. */
  needs?: string;
  /** Set on the two distance chips, whose radius can be changed in place. */
  miles?: { value: number; from: string; key: "near_miles" | "max_distance_miles" };
};

const SIZE_CHIP: Record<Size, string> = {
  small: SIZE_LABEL.small, medium: `${SIZE_LABEL.medium} students`, large: `${SIZE_LABEL.large} students`,
};

/** One removable chip per filter value, in the order of the filter bar. */
export function chipsFor(filters: Filters, majorLabel: (slug: string) => string): Chip[] {
  const chips: Chip[] = [];
  const add = (id: string, label: string, off: Partial<Filters>, more: Partial<Chip> = {}) =>
    chips.push({ id, label, without: withFilters(filters, off), ...more });
  const each = <K extends keyof typeof LISTS>(key: K, label: (value: string) => string, needs?: string) => {
    const values = (filters[key] ?? []) as string[];
    values.forEach((value) =>
      add(`${key}-${value}`, label(value), { [key]: values.filter((other) => other !== value) }, { needs }));
  };

  if (filters.name) add("name", `Named “${filters.name}”`, { name: "" });
  if (filters.school_ids) {
    // The only phrase that names a fixed set is "Ivy League", and 166027 is Harvard.
    const ivy = filters.school_ids.length === 8 && filters.school_ids.includes(166027);
    add("school_ids", ivy ? "Ivy League" : `${filters.school_ids.length} chosen colleges`, { school_ids: null });
  }
  if (filters.major) add("major", majorLabel(filters.major), { major: null }, { needs: "its programs" });
  // "In the South" is 17 states. One chip, not a wall of them.
  if ((filters.states?.length ?? 0) > 4) add("states", `${filters.states!.length} states`, { states: [] });
  else each("states", (code) => STATE_NAME[code]);
  each("regions", (region) => region);
  if (filters.near) {
    const value = filters.near_miles ?? 25;
    add("near", `Within ${value} miles of ${filters.near}`, { near: null }, { miles: { value, from: filters.near, key: "near_miles" } });
  }
  if (filters.max_distance_miles) {
    const value = filters.max_distance_miles;
    add("max_distance_miles", `Within ${value} miles of home`, { max_distance_miles: null }, { miles: { value, from: "home", key: "max_distance_miles" } });
  }
  if (filters.max_cost !== undefined && filters.max_cost !== null) {
    add("max_cost", `Under ${money(filters.max_cost)} a year`, { max_cost: null }, { needs: "a price" });
  }
  each("chances", (band) => BAND_LABEL[band as Band], "an admission rate");
  if (filters.min_admission_rate) {
    add("min_admission_rate", `Admits ${percent(filters.min_admission_rate)} or more`, { min_admission_rate: null }, { needs: "an admission rate" });
  }
  if (filters.max_admission_rate) {
    add("max_admission_rate", `Admits ${percent(filters.max_admission_rate)} or fewer`, { max_admission_rate: null }, { needs: "an admission rate" });
  }
  if (filters.test_optional) add("test_optional", "Test scores not required", { test_optional: false }, { needs: "a test policy" });
  each("controls", (control) => CONTROL_LABEL[control as Control]);
  each("sizes", (size) => SIZE_CHIP[size as Size], "its size");
  each("settings", (setting) => SETTING_LABEL[setting as Setting], "its setting");
  each("focus", (focus) => FOCUS_CHOICES[focus as Focus]);
  if (filters.min_graduation_rate) {
    add("min_graduation_rate", `${percent(filters.min_graduation_rate)} or more graduate`, { min_graduation_rate: null }, { needs: "a graduation rate" });
  }
  return chips;
}

