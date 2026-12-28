import { money } from "@/lib/format";
import type { OfferSummary } from "@/lib/offers";
import type { Offer } from "@/lib/workspace";

/** What to ask the aid office, from what is missing or worrying in one letter. */
export function aidQuestions(offer: Offer, summary: OfferSummary, budget: number | null): string[] {
  const out: string[] = [];
  const grants = offer.grants ?? 0;
  if (offer.cost_of_attendance === null) out.push("What is the full cost of attendance for one year, including housing, food, and books?");
  if (offer.grants === null) out.push("The letter does not seem to list grants or scholarships. Is any aid still pending, or can we still apply for some?");
  if (grants > 0 && offer.renewable_years === null) out.push("How many years do the grants and scholarships last, and what keeps them?");
  if (grants > 0 && offer.renewable_years !== null && offer.renewable_years < 4) {
    out.push(`The grants stop after year ${offer.renewable_years}. What replaces them after that?`);
  }
  if (grants > 0 && offer.renewable_years === 4) out.push("What grades or course load are needed to keep the grants and scholarships all four years?");
  if (summary.flags.some((flag) => flag.kind === "federal_loans")) out.push("The student loans are above the usual federal limit. Which parts are federal, and what are the other parts?");
  if ((offer.parent_loans ?? 0) > 0) out.push("The letter includes parent loans. Can we be considered for more grant money so we borrow less?");
  if ((offer.private_loans ?? 0) > 0) out.push("Why does the letter include private loans? Have all the federal options been used first?");
  if ((offer.work_study ?? 0) > 0) out.push("Is a work-study job guaranteed, or do we have to find one?");
  const due = summary.out_of_pocket;
  if (budget !== null && due !== null && due > budget) {
    out.push(`We can manage about ${money(budget)} a year and this leaves ${money(due)}. Can our aid be reviewed or appealed?`);
  }
  out.push("Will the cost or the aid change in later years, and by how much?");
  return out;
}
