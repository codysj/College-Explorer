import { INCOME_LABEL, money, SETTING_LABEL, SIZE_LABEL, CONTROL_LABEL, STATE_NAME, STRATEGY_LABEL, WANT_LABEL, CATEGORY_LABEL } from "@/lib/format";
import { setStudent, updateWorkspace } from "@/lib/workspace";
import type { Category, StudentProfile, Weights } from "@/types/api";

/** The API's own defaults (schemas/student.py), needed here to draw the sliders before anyone moves one. */
export const DEFAULT_WEIGHTS: Weights = { cost: 3, academics: 3, outcomes: 2, admissions: 2, location: 2, campus: 1 };

export const CATEGORIES: { key: Category; hint: string }[] = [
  { key: "cost", hint: "What you would pay after grants" },
  { key: "academics", hint: "How many students graduate, and how strong your field is" },
  { key: "outcomes", hint: "What graduates earn" },
  { key: "admissions", hint: "How realistic it is to get in" },
  { key: "location", hint: "How close it is, or whether it is where you want to be" },
  { key: "campus", hint: "Size, setting, and the things you asked for" },
];

export const STEPS = [
  { key: "major", name: "Major", title: "What might you study?" },
  { key: "home", name: "Home", title: "Where is home, and how far would you go?" },
  { key: "money", name: "Money", title: "What could your family pay?" },
  { key: "scores", name: "Scores", title: "Have you taken the SAT or ACT?" },
  { key: "campus", name: "Campus", title: "What kind of place suits you?" },
  { key: "priorities", name: "Priorities", title: "What matters most to you?" },
] as const;
export type StepKey = (typeof STEPS)[number]["key"];

/** Applies answers and drops empty ones, so "skipped" is always a missing key and never a blank value. */
export function mergeAnswers(student: StudentProfile | null, patch: Partial<StudentProfile>): StudentProfile | null {
  const kept = Object.entries({ ...student, ...patch }).filter(([, value]) =>
    Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined);
  return kept.length ? (Object.fromEntries(kept) as StudentProfile) : null;
}

export const answer = (patch: Partial<StudentProfile>) =>
  updateWorkspace((ws) => setStudent(ws, mergeAnswers(ws.student, patch)));

/** The categories that share the highest weight. */
function heaviest(weights: Partial<Weights>) {
  const all = CATEGORIES.map(({ key }) => ({ key, weight: weights[key] ?? DEFAULT_WEIGHTS[key] }));
  const top = Math.max(...all.map(({ weight }) => weight));
  return all.every(({ weight }) => weight === top) ? ["everything equally"] : all.filter(({ weight }) => weight === top).map(({ key }) => CATEGORY_LABEL[key]);
}

/** What a group holds, in words. An empty list means it was skipped. */
export function answersFor(step: StepKey, student: StudentProfile | null, majorLabel: (slug: string) => string): string[] {
  if (!student) return [];
  const { major, home_state, max_distance_miles, income, max_annual_cost, sat, act, weights } = student;
  const all = {
    major: [major && majorLabel(major)],
    home: [home_state && STATE_NAME[home_state], max_distance_miles && `Within ${max_distance_miles} miles`, ...(student.regions ?? [])],
    money: [income && `Income ${INCOME_LABEL[income].replace(/^\w(?=[a-z])/, (c) => c.toLowerCase())}`, max_annual_cost != null && `Up to ${money(max_annual_cost)} a year`],
    scores: [sat && `SAT ${sat}`, act && `ACT ${act}`],
    campus: [
      ...(student.sizes ?? []).map((key) => SIZE_LABEL[key]), ...(student.settings ?? []).map((key) => SETTING_LABEL[key]),
      ...(student.controls ?? []).map((key) => CONTROL_LABEL[key]), ...(student.wants ?? []).map((key) => WANT_LABEL[key]),
    ],
    priorities: weights
      ? [`Most of all: ${heaviest(weights).join(", ").toLowerCase()}`, STRATEGY_LABEL[student.strategy ?? "balanced"]]
      : [],
  };
  return all[step].filter((value) => typeof value === "string");
}

/** Why a category cannot count yet, mirroring services/ranking.py: with no answer there is nothing to score. */
export function missingFor(category: Category, student: StudentProfile | null): { text: string; step: StepKey } | null {
  const s = student ?? {};
  if (category === "location" && !s.home_state && !s.regions?.length && !(s.max_distance_miles && s.home_zip3)) {
    return { text: "Add your state", step: "home" };
  }
  const wishes = (s.wants ?? []).some((want) => ["housing", "division_1", "research"].includes(want));
  if (category === "campus" && !s.sizes?.length && !s.settings?.length && !s.controls?.length && !wishes) {
    return { text: "Say what you’d like", step: "campus" };
  }
  return null;
}

// First ZIP prefix of each run that belongs to one state, checked against data/reference/zip3.csv.
// A blank state is a run with no civilian addresses.
const ZIP_RUNS: [number, string][] = [
  [0, ""], [5, "NY"], [6, "PR"], [8, "VI"], [9, "PR"], [10, "MA"], [28, "RI"], [30, "NH"], [39, "ME"], [50, "VT"], [55, "MA"],
  [56, "VT"], [60, "CT"], [70, "NJ"], [90, ""], [100, "NY"], [150, "PA"], [197, "DE"], [200, "DC"], [201, "VA"], [202, "DC"],
  [206, "MD"], [220, "VA"], [247, "WV"], [270, "NC"], [290, "SC"], [300, "GA"], [320, "FL"], [340, ""], [341, "FL"], [350, "AL"],
  [370, "TN"], [386, "MS"], [398, "GA"], [400, "KY"], [430, "OH"], [460, "IN"], [480, "MI"], [500, "IA"], [530, "WI"],
  [550, "MN"], [570, "SD"], [580, "ND"], [590, "MT"], [600, "IL"], [630, "MO"], [660, "KS"], [680, "NE"], [700, "LA"],
  [716, "AR"], [730, "OK"], [733, "TX"], [734, "OK"], [750, "TX"], [800, "CO"], [820, "WY"], [832, "ID"], [840, "UT"],
  [850, "AZ"], [870, "NM"], [885, "TX"], [889, "NV"], [900, "CA"], [962, ""], [967, "HI"], [969, "GU"], [970, "OR"],
  [980, "WA"], [995, "AK"],
];

/** "432" to "OH". Asking for a ZIP then answers the state question too. */
export const stateOfZip3 = (zip3: string) => ZIP_RUNS.findLast(([start]) => start <= Number(zip3))?.[1] || null;
