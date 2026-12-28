import { count, money, percent, STATE_NAME } from "@/lib/format";
import type { SchoolProfile } from "@/types/api";

const SIZE = { small: "small", medium: "mid-sized", large: "large" };
export const PLACE = { city: "in a city", suburb: "in a suburb", town: "in a town", rural: "in a rural area" };

/** "A large public university in a city, with 45,638 undergraduates." */
export function describeSchool({ name, control, setting, students, campus }: SchoolProfile) {
  const words = [
    "A",
    students.size && SIZE[students.size],
    control,
    campus.focus.includes("hbcu") && "historically Black",
    campus.focus.includes("tribal") && "tribal",
    campus.focus.includes("womens") && "women’s",
    /universit/i.test(name) ? "university" : "college",
    setting && PLACE[setting],
  ].filter(Boolean).join(" ");
  return students.undergraduates === null ? `${words}.` : `${words}, with ${count(students.undergraduates)} undergraduates.`;
}

/** The three facts worth showing before the page is opened, in the order students ask. Unpublished ones are left out. */
export function headlineFacts({ control, state, costs, admissions, outcomes }: SchoolProfile) {
  return [
    costs.net_price !== null && {
      value: money(costs.net_price),
      label: `a year after grants, on average${control === "public" ? `, for ${STATE_NAME[state]} residents` : ""}`,
    },
    admissions.open_admission
      ? { value: "Open", label: "admission: it accepts nearly everyone" }
      : admissions.admission_rate !== null && { value: percent(admissions.admission_rate), label: "of applicants admitted" },
    outcomes.graduation_rate !== null && { value: percent(outcomes.graduation_rate), label: "graduate within six years" },
    outcomes.median_earnings !== null && { value: money(outcomes.median_earnings), label: "median pay ten years after starting" },
  ].filter((fact) => fact !== false).slice(0, 3);
}

/** 0.61 to "6 in 10". */
export const outOfTen = (rate: number) =>
  rate >= 0.95 ? "nearly all" : rate < 0.095 ? `about ${Math.max(1, Math.round(rate * 100))} in 100` : `about ${Math.round(rate * 10)} in 10`;

/** Names for the groups in `reporting_years`, in the order the college page uses them. */
export const DATA_LABEL: Record<string, string> = {
  cost: "Prices", average_grant: "Average grant", debt: "Debt", admissions: "Admission", test_scores: "Test scores",
  programs: "Pay by program", earnings: "Pay for everyone", completion: "Finishing", students: "Students",
  first_generation: "First in the family", student_faculty_ratio: "Students per professor", housing: "Housing", athletics: "Sports",
};

/** "College Scorecard 2024 data year" to "2024". */
export const firstYear = (text = "") => /\d{4}/.exec(text)?.[0] ?? "";
