import { expect, test } from "@playwright/test";

import { chipsFor, readUrl, withFilters, writeUrl } from "@/components/explore/filters";
import { exploreHref } from "@/lib/utils";
import { answersFor, mergeAnswers, stateOfZip3 } from "@/components/start/student";

const read = (query: string) => readUrl(new URLSearchParams(query));

test("a search survives the trip through its URL", () => {
  const state = {
    q: "", page: 3, sort: "cost" as const, view: "map" as const,
    filters: {
      name: "saint mary’s", major: "nursing", states: ["OH", "MI"], chances: ["likely" as const, "target" as const], near: "Boston, MA",
      near_miles: 50, max_cost: 20_000, min_graduation_rate: 0.7, test_optional: true, school_ids: [204796, 110662],
    },
  };
  const url = writeUrl(state);
  expect(url).toContain("chances=likely,target");
  expect(read(url.split("?")[1])).toEqual(state);
  expect(writeUrl(read(""))).toBe("/explore");
});

test("a mangled link keeps what is valid and never sends the API something it refuses", () => {
  const { filters, sort, page, view } = read(
    "states=OH,XX,OH&chances=likely,certain&max_cost=-5&min_graduation_rate=7&max_distance_miles=abc&major=<b>&near_miles=30&sort=toString&page=0&view=globe",
  );
  expect(filters).toEqual({ states: ["OH"], chances: ["likely"] });
  expect([sort, page, view]).toEqual([null, 1, "list"]);
});

test("each chip takes off exactly its own filter", () => {
  const filters = withFilters({}, { states: ["OH", "MI"], near: "Boston, MA", near_miles: 25, max_cost: 0 });
  const chips = chipsFor(filters, (slug) => slug);
  expect(chips.map((chip) => chip.label)).toEqual(["Ohio", "Michigan", "Within 25 miles of Boston, MA", "Under $0 a year"]);
  expect(withFilters(filters, chips[0].off).states).toEqual(["MI"]);
  expect(withFilters(filters, chips[2].off)).toEqual({ states: ["OH", "MI"], max_cost: 0 });
});

test("a skipped answer is a missing key, and clearing the last one leaves nothing", () => {
  const student = mergeAnswers(null, { major: "nursing", sat: null, regions: [] });
  expect(student).toEqual({ major: "nursing" });
  expect(mergeAnswers(student, { major: null })).toBeNull();
  // A budget of nothing is an answer.
  expect(answersFor("money", mergeAnswers(null, { max_annual_cost: 0 }), String)).toEqual(["Up to $0 a year"]);
});

test("a ZIP prefix names its state, including the ones that break the pattern", () => {
  const known = { "432": "OH", "005": "NY", "055": "MA", "201": "VA", "205": "DC", "398": "GA", "733": "TX", "885": "TX", "967": "HI", "969": "GU" };
  for (const [zip3, state] of Object.entries(known)) expect(stateOfZip3(zip3), zip3).toBe(state);
  for (const zip3 of ["000", "340", "965"]) expect(stateOfZip3(zip3), zip3).toBeNull();
});

test("a phrase about the student stays out of the address, and a price does not", () => {
  for (const phrase of ["nursing 1200 sat", "ACT 28 texas", "3.8 GPA", "family income 40k", "we make 60k", "my mom earns 50,000", "scored 1350"]) {
    expect(exploreHref(phrase), phrase).toMatch(/^\/explore#q=/);
  }
  for (const phrase of ["nursing in Ohio under 20k", "test optional, no SAT", "highest income after graduating", "Pacific Lutheran", "top 50 in Massachusetts"]) {
    expect(exploreHref(phrase), phrase).toMatch(/^\/explore\?q=/);
  }
  expect(exploreHref("sat 1200 & art #1")).toBe("/explore#q=sat%201200%20%26%20art%20%231");
});
