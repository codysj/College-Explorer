/**
 * Captures the README screenshots from the real stack: real API, real database, no mocks.
 * The student is made up; every college figure is real.
 *
 * Needs the API on :8000 and a production web build on :3000, then from apps/web:
 *   npx playwright test --config media/playwright.media.config.ts
 */
import path from "node:path";

import { test, type Page } from "@playwright/test";

const TASKS = ["essays", "recommendations", "transcript", "test_scores", "aid_forms", "fee"];

const offer = (cost: number, grants: number, workStudy: number, federal: number, parent: number, years: number) => ({
  cost_of_attendance: cost, grants, work_study: workStudy, federal_loans: federal, parent_loans: parent,
  private_loans: 0, renewable_years: years,
});
const item = (
  school_id: number, name: string, status: string, plan: string | null, deadline: string | null,
  done: string[] = [], award: ReturnType<typeof offer> | null = null,
) => ({
  school_id, name, status, plan, deadline, notes: "", added_at: "2026-10-01T00:00:00Z", offer: award,
  tasks: Object.fromEntries(TASKS.map((task) => [task, done.includes(task)])),
});

const workspace = {
  v: 2,
  student: {
    major: "computer-science", home_state: "CA", home_zip3: "941", income: "48-75k", max_annual_cost: 25_000,
    sat: 1380, act: null, regions: [], max_distance_miles: null, settings: ["city", "suburb"], sizes: [],
    controls: [], wants: ["research"], strategy: "balanced",
    weights: { cost: 4, academics: 3, outcomes: 3, admissions: 2, location: 1, campus: 1 },
  },
  list: [
    item(110662, "University of California, Los Angeles", "submitted", "RD", "2026-11-30", ["essays", "transcript", "fee"]),
    item(110680, "University of California, San Diego", "accepted", "RD", "2026-11-30", TASKS, offer(41_000, 28_500, 2_500, 5_500, 0, 4)),
    item(170976, "University of Michigan, Ann Arbor", "accepted", "EA", "2026-11-01", TASKS, offer(76_000, 21_000, 2_500, 5_500, 12_000, 1)),
    item(122409, "San Diego State University", "accepted", "RD", "2026-11-30", TASKS, offer(33_000, 14_000, 0, 5_500, 0, 4)),
    item(166683, "Massachusetts Institute of Technology", "applying", "RD", "2027-01-05", ["essays"]),
    item(243744, "Stanford University", "considering", "RD", "2027-01-05"),
  ],
  compare: [110662, 170976, 122409],
};

async function shoot(page: Page, url: string, name: string, from?: RegExp) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  if (from) await page.getByRole("region", { name: from }).evaluate((element) => window.scrollTo(0, element.getBoundingClientRect().top - 90));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.resolve(__dirname, "../../../docs/media", `${name}.png`) });
}

test("capture README media", async ({ page }) => {
  // Deadlines and "days left" should not depend on the day this is run.
  await page.clock.setFixedTime(new Date("2026-12-20T17:00:00Z"));
  await page.goto("/");
  await page.evaluate((ws) => localStorage.setItem("college-explorer", JSON.stringify(ws)), workspace);

  await shoot(page, "/explore", "explore");
  await shoot(page, "/schools/110680", "school");
  await shoot(page, "/list", "list");
  await shoot(page, "/compare", "compare");
  await shoot(page, "/offers", "offers", /cheapest over four years/);
});
