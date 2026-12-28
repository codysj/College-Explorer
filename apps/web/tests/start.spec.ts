import { expect, test, type Page } from "@playwright/test";

const student = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("college-explorer") ?? "{}").student);
const title = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
const press = (page: Page, name: string) => page.getByRole("main").getByRole("button", { name, exact: true }).click();

test("the questions end on colleges ranked with the answers", async ({ page }) => {
  const events: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/analytics/events")) events.push(request.postDataJSON().event); });

  await page.goto("/start");
  await title(page, "What might you study?");
  await page.getByRole("textbox", { name: "Search majors" }).fill("nurs");
  await page.getByRole("radio", { name: "Nursing", exact: true }).check();
  await expect(page.getByText(/^[\d,]+ colleges offer Nursing\.$/)).toBeVisible();
  await press(page, "Next");

  await title(page, "Where is home, and how far would you go?");
  await page.getByRole("textbox", { name: "Home ZIP code" }).pressSequentially("43210");
  await expect(page.getByRole("combobox", { name: "Home state" })).toHaveValue("OH");
  await press(page, "Next");

  await title(page, "What could your family pay?");
  await page.getByRole("radio", { name: "$48,000 to $75,000" }).check();
  await page.getByRole("textbox", { name: /^Most your family could pay/ }).fill("20000");
  await press(page, "Next");

  await title(page, "Have you taken the SAT or ACT?");
  await page.getByRole("textbox", { name: "ACT score" }).fill("26");
  await press(page, "Next");

  await title(page, "What kind of place suits you?");
  await page.getByRole("checkbox", { name: "City" }).check();
  await press(page, "Next");

  await title(page, "What matters most to you?");
  await page.getByRole("slider", { name: "Cost" }).fill("4");
  await press(page, "See my colleges");

  await expect(page).toHaveURL("/explore");
  await expect(page.getByRole("combobox", { name: "Sort by" })).toHaveValue("fit");
  const best = page.getByRole("list", { name: "Colleges" }).getByRole("listitem").first();
  await expect(best.getByRole("img", { name: /^Fit \d+ out of 100/ })).toBeVisible();
  await expect(best).toContainText("budget");
  expect(await student(page)).toEqual({
    major: "nursing", home_zip3: "432", home_state: "OH", income: "48-75k", max_annual_cost: 20_000, act: 26, settings: ["city"],
    weights: { cost: 4, academics: 3, outcomes: 2, admissions: 2, location: 2, campus: 1 },
  });
  expect(events.filter((event) => event === "quiz_completed")).toHaveLength(1);
});

test("skipping everything still ends on colleges, and nothing is made up", async ({ page }) => {
  await page.goto("/start");
  await title(page, "What might you study?");
  for (let group = 0; group < 5; group++) {
    await expect(page.getByText(`${group + 1} of 6`)).toBeAttached();
    await press(page, "Skip for now");
  }
  await press(page, "See my colleges");
  await expect(page).toHaveURL("/explore");
  await expect(page.getByRole("list", { name: "Colleges" }).getByRole("listitem")).toHaveCount(20);
  expect(Object.keys(await student(page))).toEqual(["weights"]);
});

test("Back goes one group back with the answers kept, and leaving loses nothing", async ({ page }) => {
  await page.goto("/start");
  await page.getByRole("textbox", { name: "Search majors" }).fill("premed");
  // Not a major’s name anywhere, so this has to come from the synonyms.
  await page.getByRole("radio", { name: "Biology", exact: true }).check();
  await press(page, "Next");
  await title(page, "Where is home, and how far would you go?");
  await page.goBack();
  await title(page, "What might you study?");
  await expect(page.getByRole("radio", { name: "Biology", exact: true })).toBeChecked();

  await page.goto("/start");
  await title(page, "Your answers");
  await expect(page.getByRole("main")).toContainText("Biology");
  await page.getByRole("link", { name: "Keep going: home" }).click();
  await title(page, "Where is home, and how far would you go?");
});

test("one answer can be changed from Explore without losing the search", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("college-explorer")) {
      localStorage.setItem("college-explorer", JSON.stringify({ v: 2, student: { home_state: "OH", act: 26 }, list: [], compare: [] }));
    }
  });
  await page.goto("/explore?states=OH,MI&sort=cost");
  await page.getByRole("link", { name: "ACT 26" }).click();
  await title(page, "Have you taken the SAT or ACT?");
  await page.getByRole("textbox", { name: "ACT score" }).fill("31");
  await press(page, "Done");
  await expect(page).toHaveURL("/explore?states=OH,MI&sort=cost");
  await expect(page.getByRole("link", { name: "ACT 31" })).toBeVisible();
});

test("a score that cannot exist is refused, not saved", async ({ page }) => {
  await page.goto("/start?step=scores");
  const sat = page.getByRole("textbox", { name: "SAT score" });
  await sat.fill("12");
  await sat.press("Enter");
  await expect(page.getByText("SAT scores run from 400 to 1600.")).toBeVisible();
  await expect(sat).toBeFocused();
  await title(page, "Have you taken the SAT or ACT?");
  expect(await student(page)).toBeFalsy();
});

test("a link cannot use the questions to send someone elsewhere", async ({ page }) => {
  await page.goto("/start?step=priorities&back=//example.com");
  await press(page, "See my colleges");
  await expect(page).toHaveURL("/explore");
});

// 640 by 360 is a laptop at 200% zoom. The other is a small phone with the browser's own bars showing.
for (const [width, height] of [[640, 360], [375, 553]]) {
  test(`nothing covers the question being answered at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const [step, heading] of [["major", "What might you study?"], ["money", "What could your family pay?"], ["campus", "What kind of place suits you?"]]) {
      await page.goto(`/start?step=${step}`);
      await title(page, heading);
      // Tab reaches a radio group once, so arrow through its options. Anywhere else an arrow scrolls the page.
      await page.getByRole("heading", { level: 1 }).focus();
      let checked = 0;
      for (let press = 0; press < 24; press++) {
        const inRadios = await page.evaluate(() => document.activeElement!.matches("[type=radio]"));
        await page.keyboard.press(inRadios && press % 4 ? "ArrowDown" : "Tab");
        const covered = await page.evaluate(() => {
          const focused = document.activeElement as HTMLElement;
          if (!focused.closest("form") || focused.matches("[type=submit]")) return null;
          const spot = focused.closest("label") ?? focused;
          const { left, right, top, bottom } = spot.getBoundingClientRect();
          const at = (y: number) => {
            const front = document.elementFromPoint((left + right) / 2, y);
            return front !== null && (spot.contains(front) || front.contains(spot));
          };
          return at(top + 4) && at(bottom - 4) ? "" : `${spot.textContent || focused.getAttribute("name")} at ${top} to ${bottom}`;
        });
        if (covered === null) continue;
        checked++;
        expect(covered, step).toBe("");
      }
      expect(checked, step).toBeGreaterThan(5);
    }
  });
}

test("the questions start even when the browser has to build the page itself", async ({ page }) => {
  // What an extension that edits the page does: React finds HTML it did not write and starts over.
  await page.route("**/start", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/(<main[^>]*>)/, "$1<aside>Added by an extension</aside>") });
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/start");
  await title(page, "What might you study?");
  expect(errors.join(), "the page was not rebuilt, so this proved nothing").toMatch(/418|[Hh]ydration/);
});
