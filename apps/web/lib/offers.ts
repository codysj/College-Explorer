import type { Offer } from "@/lib/workspace";
import type { SchoolProfile, StudentProfile } from "@/types/api";

/*
 * Award letter arithmetic (docs/decisions.md D12). It runs on the device and nothing is sent.
 *
 * Blanks: without a cost of attendance there is no answer, so costs are null. A blank aid line
 * counts as $0, and `blanks` names it so the page can say so.
 *
 * Assumptions behind the multi-year numbers, all worth showing next to them:
 *  - The cost of attendance grows by the same percentage every year. Grants stay flat in dollars,
 *    which is how most are written, and stop after `renewable_years`. If that is blank while there
 *    are grants, the four-year cost is null: guessing it would be guessing the answer.
 *  - The same amounts are borrowed in each of four years.
 *  - Student loans collect simple interest from the start of the year they are borrowed. That is
 *    true of unsubsidized and private loans. Subsidized federal loans collect none during college,
 *    and letters do not always separate them, so a balance here can be slightly high.
 *  - Parent loans are kept apart. The parent owes them, at a different rate.
 */

/**
 * Fixed rate for federal undergraduate loans first disbursed 1 July 2026 to 30 June 2027.
 * Dept. of Education notice GENERAL-26-33:
 * https://fsapartners.ed.gov/knowledge-center/library/electronic-announcements/2026-06-04/interest-rates-federal-direct-loans-first-disbursed-between-july-1-2026-and-june-30-2027
 */
export const FEDERAL_LOAN_RATE = {
  rate: 0.0652,
  label: "6.52%, the federal undergraduate loan rate for 2026-27",
  source: "https://fsapartners.ed.gov/knowledge-center/library/electronic-announcements/2026-06-04/interest-rates-federal-direct-loans-first-disbursed-between-july-1-2026-and-june-30-2027",
};

/** An assumption, not a forecast. The student can change it. */
export const DEFAULT_COST_GROWTH = 0.03;
export const PAYOFF_YEARS = 10;
const YEARS = [1, 2, 3, 4];

/** Yearly federal limits for most dependent undergraduates. Independent students can borrow more. */
export const FEDERAL_LOAN_LIMITS = [5_500, 6_500, 7_500, 7_500];
/** Parent PLUS limits per student for new borrowers since 1 July 2026. */
export const PARENT_LOAN_LIMITS = { year: 20_000, total: 65_000 };

export type OfferAssumptions = {
  /** 0.03 is 3% a year. */
  cost_growth?: number;
  /** Yearly interest on student loans. 0.0652 is 6.52%. */
  loan_rate?: number;
  /** Expected yearly pay after graduation, before tax. */
  salary?: number | null;
};

export type AidLine = "grants" | "work_study" | "federal_loans" | "parent_loans" | "private_loans";
export type OfferFlag = { kind: "federal_loans" | "parent_loans"; message: string };

export type OfferSummary = {
  /** Cost of attendance minus grants: the real price, whoever pays it and whenever. */
  net_cost: number | null;
  /** Net cost minus every loan: what the family covers in year one from savings and pay.
   *  Work-study is not taken off, because it is wages earned during the year, not a credit on the bill. */
  out_of_pocket: number | null;
  loans: number | null;
  /** Loans as a share of everything the letter calls aid, 0 to 1. */
  loan_share: number | null;
  four_year_cost: number | null;
  /** Student loans only, principal over four years. */
  borrowed: number | null;
  /** `borrowed` plus interest collected by graduation. */
  debt_at_graduation: number | null;
  /** Principal over four years, owed by the parent. */
  parent_borrowed: number | null;
  /** Ten-year payoff estimate on `debt_at_graduation`. Not the federal standard plan, whose length now
   *  varies with the balance. */
  monthly_payment: number | null;
  /** Share of gross monthly salary, 0 to 1. */
  payment_share: number | null;
  /** Aid lines left blank and counted as $0. Empty when the whole letter is blank. */
  blanks: AidLine[];
  flags: OfferFlag[];
};

const AID_LINES: AidLine[] = ["grants", "work_study", "federal_loans", "parent_loans", "private_loans"];

/** Monthly payment that clears a balance in `years`. */
export function monthlyPayment(balance: number, yearlyRate: number, years = PAYOFF_YEARS) {
  const months = years * 12;
  const rate = yearlyRate / 12;
  return rate === 0 ? balance / months : (balance * rate) / (1 - (1 + rate) ** -months);
}

export function summarizeOffer(offer: Offer, assumptions: OfferAssumptions = {}): OfferSummary {
  const { cost_growth = DEFAULT_COST_GROWTH, loan_rate = FEDERAL_LOAN_RATE.rate, salary = null } = assumptions;
  const cost = offer.cost_of_attendance;
  const entered = AID_LINES.filter((line) => offer[line] !== null);
  const blankLetter = cost === null && entered.length === 0;

  const grants = offer.grants ?? 0;
  const parent = offer.parent_loans ?? 0;
  const student = (offer.federal_loans ?? 0) + (offer.private_loans ?? 0);
  const aid = grants + (offer.work_study ?? 0) + student + parent;
  const loans = entered.length ? student + parent : null;

  const netCost = cost === null ? null : Math.max(0, cost - grants);
  const renewalUnknown = grants > 0 && offer.renewable_years === null;
  const fourYearCost =
    cost === null || renewalUnknown
      ? null
      : YEARS.reduce((total, year) => {
          const grant = year <= (offer.renewable_years ?? 0) ? grants : 0;
          return total + Math.max(0, cost * (1 + cost_growth) ** (year - 1) - grant);
        }, 0);

  const borrowed = entered.length ? student * YEARS.length : null;
  // Borrowed at the start of years 1 to 4, so 4 + 3 + 2 + 1 years of simple interest by graduation.
  const debt = borrowed === null ? null : borrowed + student * loan_rate * (4 + 3 + 2 + 1);
  const payment = debt === null ? null : monthlyPayment(debt, loan_rate);

  return {
    net_cost: netCost,
    out_of_pocket: netCost === null ? null : Math.max(0, netCost - student - parent),
    loans,
    loan_share: loans === null || aid === 0 ? null : loans / aid,
    four_year_cost: fourYearCost,
    borrowed,
    debt_at_graduation: debt,
    parent_borrowed: entered.length ? parent * YEARS.length : null,
    monthly_payment: payment,
    payment_share: payment === null || !salary || salary <= 0 ? null : payment / (salary / 12),
    blanks: blankLetter ? [] : AID_LINES.filter((line) => offer[line] === null),
    flags: loanFlags(offer),
  };
}

function loanFlags({ federal_loans, parent_loans }: Offer): OfferFlag[] {
  const flags: OfferFlag[] = [];
  const total = FEDERAL_LOAN_LIMITS.reduce((sum, limit) => sum + limit, 0);
  if (federal_loans !== null && federal_loans > FEDERAL_LOAN_LIMITS[0]) {
    const overTotal = federal_loans * YEARS.length > total;
    flags.push({
      kind: "federal_loans",
      message:
        "These federal student loans are above the federal limit for most dependent students, which is $5,500 in the first year" +
        (overTotal ? " and $27,000 over four years" : "") +
        ", so part of this would have to come from somewhere else.",
    });
  }
  if (parent_loans !== null) {
    if (parent_loans > PARENT_LOAN_LIMITS.year) {
      flags.push({
        kind: "parent_loans",
        message:
          "These parent loans are above the federal limit of $20,000 a year for each student, so part of this would have to come from somewhere else.",
      });
    } else if (parent_loans * YEARS.length > PARENT_LOAN_LIMITS.total) {
      flags.push({
        kind: "parent_loans",
        message:
          "Borrowing this much every year would go above the federal limit of $65,000 in parent loans for each student, so part of a later year would have to come from somewhere else.",
      });
    }
  }
  return flags;
}

export type Estimate = { amount: number; note: string } | null;

/** Our published yearly cost, moved to out-of-state tuition where that applies. */
export function estimateCost(profile: SchoolProfile | undefined, student: StudentProfile | null): Estimate {
  if (!profile) return null;
  const { cost_of_attendance: cost, tuition_in_state: inState, tuition_out_of_state: outState } = profile.costs;
  if (cost === null) return null;
  const year = profile.reporting_years.cost ? ` for ${profile.reporting_years.cost}` : "";
  if (profile.control === "private") return { amount: cost, note: `published cost${year}` };
  const home = student?.home_state;
  if (!home) return { amount: cost, note: `published in-state cost${year}. Out of state costs more; tell us your home state` };
  if (home === profile.state) return { amount: cost, note: `published in-state cost${year}` };
  if (inState === null || outState === null) return null;
  return { amount: cost + Math.max(0, outState - inState), note: `published cost${year}, with out-of-state tuition added` };
}
