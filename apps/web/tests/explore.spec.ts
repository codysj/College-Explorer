import { expect, test, type Page } from "@playwright/test";

const OHIO_NURSE = {
  major: "nursing", home_state: "OH", home_zip3: "432", income: "48-75k", max_annual_cost: 20_000, act: 26,
  weights: { cost: 3, academics: 3, outcomes: 2, admissions: 2, location: 2, campus: 1 },
};

const seed = (page: Page, student: object = OHIO_NURSE) =>
  page.addInitScript((value) => {
    // Only when there is nothing yet, so a reload keeps what the test changed.
    if (!localStorage.getItem("college-explorer")) localStorage.setItem("college-explorer", JSON.stringify({ v: 2, student: value, list: [], compare: [] }));
  }, student);

const rows = (page: Page) => page.getByRole("list", { name: "Colleges" }).getByRole("listitem");
const total = (page: Page) => page.getByRole("heading", { level: 2, name: /^[\d,]+ colleges?$/ });
const totalOf = async (page: Page) => Number((await total(page).innerText()).replace(/\D/g, ""));
const box = (page: Page) => page.getByRole("combobox", { name: "Search by name or describe what you want" });
const remove = (page: Page, label: string) => page.getByRole("list", { name: "Filters that are on" }).getByRole("button", { name: `Remove ${label}` });

test("a phrase becomes chips, a chip can go, and Back brings it all back", async ({ page }) => {
  await page.goto("/explore");
  await box(page).fill("nursing in Ohio under 20k basketball");
  await box(page).press("Enter");

  await expect(remove(page, "Nursing")).toBeVisible();
  await expect(remove(page, "Ohio")).toBeVisible();
  await expect(remove(page, "Under $20,000 a year")).toBeVisible();
  await expect(page.getByText("We didn’t use: basketball")).toBeVisible();
  await expect(rows(page).first()).toContainText(", OH");
  await expect(total(page)).toBeVisible();
  const before = await totalOf(page);

  await remove(page, "Under $20,000 a year").click();
  await expect(page).toHaveURL("/explore?major=nursing&states=OH");
  await expect(remove(page, "Under $20,000 a year")).toHaveCount(0);
  // The phrase no longer describes the search, so the box stops claiming it does.
  await expect(box(page)).toHaveValue("");
  await expect.poll(() => totalOf(page)).toBeGreaterThan(before);

  await page.goBack();
  await expect(box(page)).toHaveValue("nursing in Ohio under 20k basketball");
  await expect(remove(page, "Under $20,000 a year")).toBeVisible();
  await expect.poll(() => totalOf(page)).toBe(before);
});

test("typing a college’s name finds that college", async ({ page }) => {
  await page.goto("/explore?q=ohio+state");
  await expect(rows(page).first().getByRole("link", { name: "Ohio State University", exact: true })).toBeVisible();
});

test("a link from another page opens with its filters on", async ({ page }) => {
  await seed(page);
  await page.goto("/explore?chances=likely,target&states=OH");
  await expect(remove(page, "Likely")).toBeVisible();
  await expect(remove(page, "Target")).toBeVisible();
  await expect(rows(page).first()).toContainText(/Likely|Target/);
  await expect(rows(page).filter({ hasText: "Reach" })).toHaveCount(0);
});

test("the radius around a city can be changed in its chip", async ({ page }) => {
  await page.goto("/explore?q=near+boston");
  await expect(total(page)).toBeVisible();
  const before = await totalOf(page);
  await page.getByLabel("Miles from Boston, MA").selectOption("100");
  await expect(page).toHaveURL(/near=Boston,\+MA&near_miles=100/);
  await expect.poll(() => totalOf(page)).toBeGreaterThan(before);
});

test("near me asks where home is instead of showing nothing, and keeps three digits", async ({ page }) => {
  await page.goto("/explore?q=near+me");
  const zip = page.getByRole("textbox", { name: "Home ZIP code" });
  await zip.pressSequentially("43210");
  // The box must survive the third digit, which is when the search can already run.
  await expect(zip).toHaveValue("43210");
  await zip.press("Enter");
  await expect(zip).toHaveCount(0);
  await expect(rows(page).first()).toContainText("mi away");
  const saved = await page.evaluate(() => localStorage.getItem("college-explorer"));
  expect(JSON.parse(saved!).student).toMatchObject({ home_zip3: "432", home_state: "OH" });
  expect(saved).not.toContain("43210");
});

test("the first search already carries the student’s answers, and the URL never does", async ({ page }) => {
  await seed(page);
  const bodies: { student?: Record<string, unknown> }[] = [];
  page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/search")) bodies.push(request.postDataJSON()); });
  await page.goto("/explore");
  await expect(rows(page).first().getByRole("img", { name: /^Fit \d+ out of 100/ })).toBeVisible();
  expect(bodies[0].student).toMatchObject({ income: "48-75k", act: 26, max_annual_cost: 20_000 });

  await page.getByRole("group", { name: "Filters" }).getByRole("button", { name: "Getting in" }).click();
  await page.getByRole("checkbox", { name: "Likely" }).check();
  await expect(page).toHaveURL("/explore?chances=likely");
});

test("moving a slider reorders the list, and Reset puts it back", async ({ page }) => {
  await seed(page);
  await page.goto("/explore?states=OH");
  const names = () => rows(page).getByRole("heading").allInnerTexts();
  await expect(rows(page).first()).toBeVisible();
  const before = await names();

  for (const label of ["Academics", "Outcomes", "Admissions"]) await page.getByRole("slider", { name: label }).fill("0");
  const cost = page.getByRole("slider", { name: "Cost" });
  await cost.focus();
  await cost.press("End");
  await expect(cost).toHaveAttribute("aria-valuetext", "Most of all");
  await expect.poll(names).not.toEqual(before);
  await expect(page).toHaveURL("/explore?states=OH");

  await page.getByRole("button", { name: "Reset" }).click();
  await expect.poll(names).toEqual(before);
});

test("on a phone, filters open in a sheet that counts as you choose", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/explore");
  await expect(total(page)).toBeVisible();
  const everyone = await totalOf(page);
  await page.getByRole("button", { name: "Filters" }).click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  await sheet.getByRole("checkbox", { name: "Midwest" }).check();
  await sheet.getByRole("checkbox", { name: "Rural" }).check();
  const show = sheet.getByRole("button", { name: /^Show [\d,]+ colleges$/ });
  await expect.poll(async () => Number((await show.innerText()).replace(/\D/g, ""))).toBeLessThan(everyone);
  const promised = Number((await show.innerText()).replace(/\D/g, ""));
  await show.click();
  await expect(sheet).toBeHidden();
  await expect.poll(() => totalOf(page)).toBe(promised);
  // Everything done in the sheet is one step back.
  await page.goBack();
  await expect(page).toHaveURL("/explore");
});

test("the map shows every match and steps through them from the keyboard", async ({ page }) => {
  await page.goto("/explore?states=OH,PR");
  await expect(total(page)).toBeVisible();
  const all = await totalOf(page);
  await page.getByRole("radio", { name: "Map" }).check();
  const map = page.getByRole("img", { name: /^Map of [\d,]+ colleges/ });
  await expect(map).toBeVisible();
  const placed = Number((await map.getAttribute("aria-label"))!.match(/[\d,]+/)![0].replace(",", ""));
  expect(placed).toBeGreaterThan(40);
  // Puerto Rico has no place on this projection, and the page says how many that hides.
  await expect(page.getByText(`${all - placed} colleges aren’t on the map`)).toBeVisible();

  const chosen = page.getByRole("region", { name: "Chosen college" });
  await expect(chosen).toContainText(`1 of ${placed}`);
  const first = await chosen.getByRole("heading").innerText();
  await chosen.getByRole("button", { name: "Next college" }).press("Enter");
  await expect(chosen).toContainText(`2 of ${placed}`);
  await expect(chosen.getByRole("heading")).not.toHaveText(first);
  await expect(chosen.getByRole("link", { name: "See this college" })).toHaveAttribute("href", /^\/schools\/\d+-/);
});

test("an impossible search says which filter to drop, with a real count", async ({ page }) => {
  await page.goto("/explore?states=VT&max_cost=1000");
  await expect(page.getByRole("heading", { name: "No college matches all of that" })).toBeVisible();
  const drop = page.getByRole("button", { name: /^Drop “Under \$1,000 a year”: \d+ colleges$/ });
  const promised = Number((await drop.innerText()).match(/(\d+) colleges/)![1]);
  await drop.click();
  await expect(page).toHaveURL("/explore?states=VT");
  await expect.poll(() => totalOf(page)).toBe(promised);
});

test("colleges hidden for missing data are counted, not dropped in silence", async ({ page }) => {
  await page.goto("/explore?min_graduation_rate=0.5");
  await expect(page.getByText(/more are left out because they don’t publish a graduation rate/)).toBeVisible();
});

test("when the server cannot be reached, it says so and recovers", async ({ page }) => {
  await page.route("**/search", (route) => route.abort());
  await page.goto("/explore");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("The colleges didn’t load");
  await page.unroute("**/search");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(rows(page)).toHaveCount(20);
});
