import { expect, test, type Locator, type Page } from "@playwright/test";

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

const price = (scope: Page | Locator) => scope.getByRole("textbox", { name: "Most you’d pay a year" });

test("a typed price is kept however quickly its menu closes", async ({ page }) => {
  await page.goto("/explore?states=OH");
  await expect(total(page)).toBeVisible();
  const menu = page.getByRole("group", { name: "Filters" }).getByRole("button", { name: "Price" });

  await menu.click();
  await price(page).fill("20000");
  await page.getByRole("heading", { level: 1 }).click();
  await expect(page).toHaveURL("/explore?states=OH&max_cost=20000");

  await menu.click();
  await price(page).fill("15000");
  await page.keyboard.press("Escape");
  await expect(price(page)).toHaveCount(0);
  await expect(page).toHaveURL("/explore?states=OH&max_cost=15000");
  await expect(remove(page, "Under $15,000 a year")).toBeVisible();
});

test("on a phone, a typed price and the filter tapped right after it both stay", async ({ page }) => {
  const on = () => Object.fromEntries(new URL(page.url()).searchParams);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/explore");
  await expect(total(page)).toBeVisible();
  await page.getByRole("button", { name: "Filters" }).click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  // A tap that takes the keyboard away arrives in the same instant as the blur, before anything redraws.
  await price(sheet).fill("20000");
  await price(sheet).evaluate((input: HTMLInputElement, other) => {
    input.blur();
    (other as HTMLInputElement).click();
  }, await sheet.getByRole("checkbox", { name: "Midwest" }).elementHandle());
  await expect.poll(on).toEqual({ regions: "Midwest", max_cost: "20000" });

  // And one that leaves the keyboard up lands before the price does.
  await price(sheet).fill("30000");
  await sheet.getByRole("checkbox", { name: "Rural" }).evaluate((input: HTMLInputElement) => input.click());
  await expect.poll(on).toEqual({ regions: "Midwest", max_cost: "30000", settings: "rural" });

  await price(sheet).fill("25000");
  await sheet.getByRole("button", { name: /^Show/ }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(on).toEqual({ regions: "Midwest", max_cost: "25000", settings: "rural" });
});

test("it works on Safari 16, which has neither AbortSignal.any nor popovers", async ({ page }) => {
  await page.addInitScript(() => {
    delete (AbortSignal as Partial<typeof AbortSignal>).any;
    delete (HTMLElement.prototype as Partial<HTMLElement>).popover;
  });
  await page.goto("/explore");
  await expect(rows(page)).toHaveCount(20);
  // The menus cannot open there, so a wide screen gets the sheet that phones use.
  await expect(page.getByRole("group", { name: "Filters" })).toBeHidden();
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("dialog", { name: "Filters" }).getByRole("checkbox", { name: "Midwest" }).check();
  await expect(page).toHaveURL("/explore?regions=Midwest");
});

test("a phrase with a score or an income never becomes an address, here or on the way here", async ({ page }) => {
  // Everything a server or its log could see outside a request body, plus every address the tab was at.
  const seen: string[] = [];
  page.on("request", async (request) => { seen.push(request.url(), JSON.stringify(await request.allHeaders().catch(() => ({})))); });
  page.on("framenavigated", (frame) => { seen.push(frame.url().split("#")[0]); });
  const personal = /1200|40k|40000|income/i;
  const phrase = "nursing 1200 sat family income 40k";

  await page.goto("/");
  await page.getByRole("main").getByRole("combobox").pressSequentially(phrase);
  await page.keyboard.press("Enter");
  await expect(remove(page, "Nursing")).toBeVisible();
  await expect(page).toHaveURL("/explore?major=nursing");
  await expect(box(page)).toHaveValue(phrase);
  await expect(rows(page)).toHaveCount(20);

  // Typed on Explore itself, it is a new step, and Back returns to the one before.
  await box(page).fill("ohio act 28");
  await box(page).press("Enter");
  await expect(page).toHaveURL("/explore?states=OH");
  await expect(rows(page).first()).toContainText(", OH");
  await page.goBack();
  await expect(page).toHaveURL("/explore?major=nursing");
  await expect(remove(page, "Nursing")).toBeVisible();
  await expect(remove(page, "Ohio")).toHaveCount(0);

  await page.reload();
  await expect(rows(page)).toHaveCount(20);
  expect(seen.length).toBeGreaterThan(10);
  expect(seen.filter((text) => personal.test(text) || /act(\+|%20| )28/.test(text))).toEqual([]);
});

test("a link that already holds a score is cleaned, and its filters stay editable", async ({ page }) => {
  await page.goto("/explore?q=nursing+in+ohio+sat+1200");
  await expect(page).toHaveURL("/explore?major=nursing&states=OH");
  await remove(page, "Ohio").click();
  await expect(page).toHaveURL("/explore?major=nursing");
  await expect(remove(page, "Ohio")).toHaveCount(0);
  await expect(box(page)).toHaveValue("");
});

test("a score in a phrase can be added to the answers, and taken back", async ({ page }) => {
  await page.goto("/explore");
  await box(page).fill("nursing 1200 sat family income 40k gpa 3.8");
  await box(page).press("Enter");
  const use = page.getByRole("button", { name: "Use SAT 1200 and income $30,000 to $48,000 in my answers" });
  await expect(page.getByText("We didn’t use: gpa 3.8")).toBeVisible();
  await expect(page.getByText("We didn’t use")).not.toContainText("1200");
  const student = () => page.evaluate(() => JSON.parse(localStorage.getItem("college-explorer") ?? "{}").student ?? null);
  expect(await student()).toBeNull();

  await use.click();
  await expect(use).toHaveCount(0);
  await expect(total(page)).toBeFocused();
  expect(await student()).toEqual({ sat: 1200, income: "30-48k" });
  await expect(rows(page).first().getByRole("img", { name: /^Fit \d+ out of 100/ })).toBeVisible();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(use).toBeVisible();
  expect(await student()).toBeNull();
});

test("adding to Compare says so, and can be undone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/explore");
  const compare = rows(page).first().getByRole("button", { name: /^Compare/ });
  const chosen = () => page.evaluate(() => JSON.parse(localStorage.getItem("college-explorer") ?? "{}").compare?.length ?? 0);
  await compare.click();
  await expect(page.getByText("Added to Compare")).toBeVisible();
  await expect(compare).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(compare).toHaveAttribute("aria-pressed", "false");
  expect(await chosen()).toBe(0);

  await compare.click();
  await compare.click();
  await expect(page.getByText("Removed from Compare")).toBeVisible();
  expect(await chosen()).toBe(0);
});
