import { expect, test, type Page } from "@playwright/test";

// The one place a response is faked: a development API with no token configured accepts any token.
const answer = (page: Page, status: number, body: object) =>
  page.route("**/analytics/summary*", (route) =>
    route.fulfill({ status, json: body, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" } }),
  );

async function show(page: Page) {
  await page.goto("/usage");
  await page.getByLabel("Access token").fill("wrong");
  await page.getByRole("button", { name: "Show" }).click();
}

test("a rejected token and a switched-off server are explained", async ({ page }) => {
  await answer(page, 401, { error: { code: "unauthorized", message: "no" } });
  await show(page);
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toContainText("That token was not accepted");

  await page.unrouteAll();
  await answer(page, 503, { error: { code: "unavailable", message: "no" } });
  await page.getByRole("button", { name: "Show" }).click();
  await expect(alert).toContainText("switched off");
});

test("counts are shown with college names", async ({ page }) => {
  await answer(page, 200, {
    days: [{ day: "2026-12-26", visitors: 7, events: 20 }],
    events: [{ key: "school_saved", count: 3 }], most_saved: [{ key: "204796", count: 3 }], most_viewed: [],
  });
  await show(page);
  await expect(page.getByRole("rowheader", { name: "Dec 26, 2026" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Ohio State University" })).toContainText("3");
});
