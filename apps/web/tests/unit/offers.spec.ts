import { expect, test } from "@playwright/test";

import { monthlyPayment, summarizeOffer } from "@/lib/offers";
import { EMPTY_OFFER } from "@/lib/workspace";

const letter = {
  cost_of_attendance: 40_000, grants: 15_000, work_study: 2_000,
  federal_loans: 5_500, parent_loans: 10_000, private_loans: 0, renewable_years: 4,
};

test("year one separates the real price from what is due now", () => {
  const result = summarizeOffer(letter);
  expect(result.net_cost).toBe(25_000);
  // Work-study is earned during the year, so it does not lower the bill.
  expect(result.out_of_pocket).toBe(9_500);
  expect(result.loans).toBe(15_500);
  expect(result.loan_share).toBeCloseTo(15_500 / 32_500);
  expect(result.blanks).toEqual([]);
});

test("four years: cost grows, grants stay flat and stop when they run out", () => {
  expect(summarizeOffer(letter, { cost_growth: 0 }).four_year_cost).toBe(100_000);
  expect(summarizeOffer({ ...letter, renewable_years: 1 }, { cost_growth: 0 }).four_year_cost).toBe(145_000);
  expect(summarizeOffer(letter, { cost_growth: 0.1 }).four_year_cost).toBeCloseTo(40_000 * 4.641 - 60_000);
});

test("debt covers student loans only, with interest, and parents are kept apart", () => {
  const result = summarizeOffer(letter, { loan_rate: 0.05, salary: 60_000 });
  expect(result.borrowed).toBe(22_000);
  expect(result.debt_at_graduation).toBeCloseTo(22_000 + 5_500 * 0.05 * 10);
  expect(result.parent_borrowed).toBe(40_000);
  expect(result.payment_share).toBeCloseTo(result.monthly_payment! / 5_000);
  expect(summarizeOffer(letter).payment_share).toBeNull();
});

test("monthly payment matches the standard amortization formula", () => {
  // $10,000 at 6% over 10 years is $111.02 on any published loan table.
  expect(monthlyPayment(10_000, 0.06)).toBeCloseTo(111.02, 2);
  expect(monthlyPayment(12_000, 0)).toBe(100);
});

test("blank stays blank", () => {
  const empty = summarizeOffer(EMPTY_OFFER);
  const { blanks, flags, ...numbers } = empty;
  expect(Object.values(numbers).every((value) => value === null)).toBe(true);
  expect([blanks, flags]).toEqual([[], []]);

  const partial = summarizeOffer({ ...EMPTY_OFFER, cost_of_attendance: 30_000, grants: 10_000 });
  expect(partial.net_cost).toBe(20_000);
  expect(partial.blanks).toEqual(["work_study", "federal_loans", "parent_loans", "private_loans"]);
  // Nobody has said how long the grant lasts, so there is no honest four-year number.
  expect(partial.four_year_cost).toBeNull();
  expect(summarizeOffer({ ...EMPTY_OFFER, cost_of_attendance: 30_000 }, { cost_growth: 0 }).four_year_cost).toBe(120_000);
});

test("an offer larger than the cost is free, not negative", () => {
  const result = summarizeOffer({ ...letter, grants: 50_000 }, { cost_growth: 0 });
  expect([result.net_cost, result.out_of_pocket, result.four_year_cost]).toEqual([0, 0, 0]);
});

test("loans past federal limits are flagged", () => {
  const flags = (patch: Partial<typeof letter>) =>
    summarizeOffer({ ...letter, federal_loans: 0, parent_loans: 0, ...patch }).flags;
  expect(flags({ federal_loans: 5_500, parent_loans: 16_250 })).toEqual([]);
  expect(flags({ federal_loans: 6_000 })[0].message).toContain("most dependent students");
  expect(flags({ federal_loans: 6_000 })[0].message).not.toContain("$27,000");
  expect(flags({ federal_loans: 7_000 })[0].message).toContain("$27,000");
  expect(flags({ parent_loans: 20_001 })[0].message).toContain("$20,000");
  expect(flags({ parent_loans: 17_000 })[0].message).toContain("$65,000");
});
