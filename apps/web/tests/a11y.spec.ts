import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { newItem, type ListItem, type Offer } from "@/lib/workspace";

/** A student in the middle of the season, so every page has its full content on it. */
const letter = (grants: number): Offer => ({
  cost_of_attendance: 40_000, grants, work_study: 0, federal_loans: 5_500, parent_loans: 0, private_loans: 0, renewable_years: 4,
});
const item = (school_id: number, name: string, patch: Partial<ListItem>): ListItem => ({ ...newItem({ school_id, name }), ...patch });
const workspace = JSON.stringify({
  v: 2,
  student: { major: "nursing", home_state: "OH", home_zip3: "432", income: "48-75k", max_annual_cost: 20_000, sat: 1200, weights: null },
  list: [
    item(204796, "Ohio State University", { status: "accepted", offer: letter(15_000) }),
    item(203517, "Kent State University at Kent", { status: "accepted", offer: letter(12_000) }),
    item(201645, "Case Western Reserve University", { status: "applying", deadline: "2030-01-05", plan: "RD" }),
  ],
  compare: [204796, 203517],
});

const PAGES = [
  "/", "/start", "/start?step=priorities", "/explore", "/explore?q=nursing+in+ohio", "/explore?view=map",
  "/schools/204796", "/list", "/compare", "/offers", "/methodology", "/privacy", "/shared", "/usage", "/nowhere",
];

// Contrast depends on the theme and structure on the width, so two runs cover both.
for (const [colorScheme, width] of [["light", 390], ["dark", 1280]] as const) {
  test(`every page passes an accessibility check, ${colorScheme}, ${width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript((ws) => localStorage.setItem("college-explorer", ws), workspace);
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      const found = violations.flatMap(({ id, nodes }) => nodes.map((node) => `${id}: ${node.target.join(" ")}`));
      expect.soft(found, path).toEqual([]);
    }
  });
}
