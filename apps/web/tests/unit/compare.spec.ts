import { expect, test } from "@playwright/test";

import { best, tradeoffs } from "@/components/compare/logic";

test("a best value needs a material gap, and unpublished values never win or lose", () => {
  expect(best([20_000, null, 26_000], 1000, true)).toEqual([true, false, false]);
  expect(best([20_000, 20_900], 1000, true)).toEqual([false, false]);
  expect(best([null, 0.9], 0.05)).toEqual([false, false]);
  expect(best([0.9, 0.9, 0.7], 0.05)).toEqual([true, true, false]);
});

test("the summary says only what is clearly different", () => {
  const school = { graduation: 0.8, earnings: 60_000, major: null };
  expect(tradeoffs([{ ...school, name: "A", cost: 20_000 }, { ...school, name: "B", cost: 20_500 }])).toEqual([]);
  expect(tradeoffs([{ ...school, name: "A", cost: null }, { ...school, name: "B", cost: 9_000 }])).toEqual([]);
  expect(tradeoffs([{ ...school, name: "A-Main Campus", cost: 11_000 }, { ...school, name: "B", cost: 20_000 }])).toEqual([
    "A costs about $9,000 less a year than B.",
  ]);
  const winner = { ...school, name: "A", cost: 11_000, earnings: 80_000 };
  expect(tradeoffs([winner, { ...school, name: "B", cost: 20_000 }])).toEqual([
    "A costs about $9,000 less a year than B, and its graduates earn more.",
  ]);
  expect(tradeoffs([{ ...school, name: "A", cost: 11_000 }, { ...school, name: "B", cost: 20_000, earnings: 80_000 }])).toEqual([
    "A costs about $9,000 less a year than B, whose graduates earn more.",
  ]);
});
