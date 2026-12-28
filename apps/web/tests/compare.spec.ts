import { expect, test, type Page } from "@playwright/test";

const OHIO_STATE = 204796;
const MICHIGAN = 170976;
const STUDENT = { major: "computer-science", home_state: "OH", income: "75-110k", act: 30 };

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("college-explorer") ?? "{}"));

async function seed(page: Page, workspace: object) {
  // Once only, so a reload keeps what the page itself saved.
  await page.addInitScript((value) => {
    if (!localStorage.getItem("college-explorer")) localStorage.setItem("college-explorer", value);
  }, JSON.stringify({ v: 2, student: STUDENT, list: [], compare: [], ...workspace }));
}

test("a shared link wins over the saved comparison, and remove and add keep the URL in step", async ({ page }) => {
  await seed(page, { compare: [201645] });
  await page.goto(`/compare?schools=${OHIO_STATE},${MICHIGAN}`);
  const table = page.getByRole("table", { name: "Side by side comparison" });
  await expect(table.getByRole("columnheader", { name: /Ohio State/ })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: /Michigan/ })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: /Case Western/ })).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText("Ohio State University costs about");
  expect((await saved(page)).compare).toEqual([OHIO_STATE, MICHIGAN]);

  await page.getByRole("button", { name: /Remove University of Michigan.*from the comparison/ }).click();
  await expect(page).toHaveURL(`/compare?schools=${OHIO_STATE}`);
  await expect(page.getByText("Add one more college to see how they differ.")).toBeVisible();

  await page.getByRole("combobox", { name: "Add a college to compare" }).fill("kent state");
  await page.getByRole("option", { name: /Kent State/ }).first().click();
  await expect(page).toHaveURL(new RegExp(`schools=${OHIO_STATE}(,|%2C)\\d+`));
  await expect(table.getByRole("columnheader", { name: /Kent State/ })).toBeVisible();
});

test("sliders re-rank without changing the saved profile until kept", async ({ page }) => {
  await seed(page, { compare: [OHIO_STATE, MICHIGAN] });
  await page.goto("/compare");
  await expect(page).toHaveURL(`/compare?schools=${OHIO_STATE},${MICHIGAN}`);
  const michigan = page.getByRole("region", { name: "What if something else mattered more?" })
    .getByRole("listitem").filter({ hasText: "Michigan" }).getByRole("img");
  const before = await michigan.getAttribute("aria-label");

  await page.getByRole("slider", { name: "Cost" }).fill("0");
  await expect(michigan).not.toHaveAttribute("aria-label", before!);
  expect((await saved(page)).student.weights).toBeUndefined();

  await page.getByRole("button", { name: "Reset" }).click();
  await expect(michigan).toHaveAttribute("aria-label", before!);

  await page.getByRole("slider", { name: "Cost" }).fill("0");
  await page.getByRole("button", { name: "Keep these" }).click();
  expect((await saved(page)).student.weights.cost).toBe(0);
});

test("with nothing chosen it offers the list and a way to search", async ({ page }) => {
  await page.goto("/compare");
  await expect(page.getByRole("combobox", { name: "Add a college to compare" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Find colleges to compare" })).toBeVisible();
});

test("Back keeps a change made after leaving, instead of restoring the old URL", async ({ page }) => {
  await seed(page, {});
  await page.goto(`/compare?schools=${OHIO_STATE},${MICHIGAN}`);
  const table = page.getByRole("table", { name: "Side by side comparison" });
  await table.getByRole("link", { name: /Ohio State/ }).click();
  await page.getByRole("button", { name: /^Compare Ohio State/ }).first().click();
  await expect.poll(async () => (await saved(page)).compare).toEqual([MICHIGAN]);

  await page.goBack();
  await expect(page).toHaveURL(`/compare?schools=${MICHIGAN}`);
  await expect(table.getByRole("columnheader", { name: /Michigan/ })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: /Ohio State/ })).toHaveCount(0);
  await expect(page.getByText("Showing the colleges from this link.")).toHaveCount(0);
  expect((await saved(page)).compare).toEqual([MICHIGAN]);
});
