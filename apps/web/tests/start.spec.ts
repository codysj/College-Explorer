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
