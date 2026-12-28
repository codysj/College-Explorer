import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import type { SchoolProfile } from "@/types/api";

const API = "http://127.0.0.1:8000";
const OHIO_STATE = 204796;
const CASE_WESTERN = 201645;
/** Publishes no price, admit rate, graduation rate, or test policy. */
const SPARSE = 183804;
const HILLSDALE = 170286;

const TEXAN = { major: "nursing", home_state: "TX", home_zip3: "787", income: "48-75k", act: 26 };

const usd = (value: number) => `$${value.toLocaleString("en-US")}`;
const facts = async (request: APIRequestContext, id: number): Promise<SchoolProfile> => (await request.get(`${API}/schools/${id}`)).json();

async function visit(page: Page, id: number, student: object | null = null) {
  await page.addInitScript((value) => {
    if (!localStorage.getItem("college-explorer")) localStorage.setItem("college-explorer", value);
  }, JSON.stringify({ v: 2, student, list: [], compare: [] }));
  await page.goto(`/schools/${id}`);
}

const glance = (page: Page) => page.getByRole("region", { name: "This college at a glance" });
const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const PRICE = "What would you pay?";
const ADMISSION = "Could you get in?";
const PROGRAMS = "What do people study, and what do they earn?";

test("a student from another state sees the out-of-state price at a public college", async ({ page, request }) => {
  const { costs } = await facts(request, OHIO_STATE);
  const resident = costs.net_price_by_income["48-75k"]!;
  const added = costs.tuition_out_of_state! - costs.tuition_in_state!;
  expect(added).toBeGreaterThan(0);

  await visit(page, OHIO_STATE, TEXAN);
  // The header uses the API's estimate, the section works out its own. They have to agree.
  await expect(glance(page)).toContainText(usd(resident + added));
  const price = section(page, PRICE);
  await expect(price.getByLabel("Where you live")).toHaveValue("TX");
  await expect(price.getByRole("radio", { name: /^\$48,000 to \$75,000/ })).toBeChecked();
  await expect(price).toContainText(`You’d pay about ${usd(resident + added)} a year: ${usd(resident)} for families like yours, plus ${usd(added)} for living outside Ohio`);

  await price.getByLabel("Where you live").selectOption("OH");
  await expect(price).toContainText(`You’d pay about ${usd(resident)} a year.`);
  await expect(glance(page)).toContainText(usd(resident));
});

test("a private college costs the same wherever the student lives", async ({ page, request }) => {
  const { costs } = await facts(request, CASE_WESTERN);
  await visit(page, CASE_WESTERN, TEXAN);
  await expect(glance(page)).toContainText(usd(costs.net_price_by_income["48-75k"]!));
  await expect(section(page, PRICE)).toContainText(`You’d pay about ${usd(costs.net_price_by_income["48-75k"]!)} a year.`);
  await expect(page.getByLabel("Where you live")).toHaveCount(0);
});

test("the price comes with how to get it, and only advice that fits the college", async ({ page, request }) => {
  const { costs } = await facts(request, OHIO_STATE);
  const steps = section(page, PRICE).getByRole("list").filter({ hasText: "Get your own number" }).getByRole("listitem");
  const fafsa = section(page, PRICE).getByRole("link", { name: /^Start the FAFSA/ });

  await visit(page, OHIO_STATE, TEXAN);
  await expect(section(page, PRICE).getByRole("heading", { name: "How to get this price" })).toBeVisible();
  await expect(fafsa).toHaveAttribute("href", "https://studentaid.gov/h/apply-for-aid/fafsa");
  await expect(steps).toHaveCount(2);
  // Without aid a Texan is charged the out-of-state sticker price, not the resident's.
  await expect(steps.first()).toContainText(`expect the sticker price, ${usd(costs.cost_of_attendance! + costs.tuition_out_of_state! - costs.tuition_in_state!)} a year`);
  await expect(section(page, PRICE)).toContainText("Can’t use the FAFSA? Ask the college’s aid office");

  await page.goto(`/schools/${CASE_WESTERN}`);
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(1)).toContainText("CSS Profile");

  // Takes no federal aid, so the FAFSA would be the wrong form.
  await page.goto(`/schools/${HILLSDALE}`);
  await expect(steps.first()).toContainText("Ask its aid office which form to fill in.");
  await expect(fafsa).toHaveCount(0);
});

test("a visitor can try an income and a state here, then keep them for every college", async ({ page }) => {
  await visit(page, OHIO_STATE);
  await expect(glance(page).getByRole("link", { name: "Answer a few questions" })).toBeVisible();
  const price = section(page, PRICE);
  await price.getByLabel("Where you live").selectOption("MI");
  await price.getByRole("radio", { name: /^Under \$30,000/ }).check({ force: true });
  await expect(glance(page)).toContainText("You’d pay");
  await expect(price).toContainText("For now this only changes this page.");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("college-explorer")!).student)).toBeNull();

  await price.getByRole("button", { name: "Use this for every college" }).click();
  await expect(glance(page).getByRole("img", { name: /^Fit \d+ out of 100/ })).toBeVisible();
  await page.reload();
  await expect(price.getByLabel("Where you live")).toHaveValue("MI");
  await expect(price.getByRole("radio", { name: /^Under \$30,000/ })).toBeChecked();
});

test("a score is marked on the range and changes the band", async ({ page, request }) => {
  const { admissions } = await facts(request, OHIO_STATE);
  await visit(page, OHIO_STATE);
  const admission = section(page, ADMISSION);
  const range = admission.getByRole("img", { name: /^ACT scores/ });
  await expect(range).toHaveAccessibleName(`ACT scores: middle half ${admissions.act!.low} to ${admissions.act!.high}.`);

  await admission.getByLabel("Your ACT").fill("12");
  await expect(range).toHaveAccessibleName(/You: 12\.$/);
  await expect(admission).toContainText("your ACT of 12 is below its usual range");
  // One step and no further: the school is test optional, so the score can be left out.
  await expect(admission.getByText("Target", { exact: true })).toBeVisible();
  await admission.getByLabel("Your ACT").fill("36");
  await expect(admission.getByText("Likely", { exact: true })).toBeVisible();

  await admission.getByLabel("Your SAT").fill("2000");
  await expect(admission.getByText("400 to 1600")).toBeVisible();
});

test("a saved score is marked without being asked for again", async ({ page }) => {
  await visit(page, OHIO_STATE, TEXAN);
  await expect(section(page, ADMISSION).getByRole("img", { name: /^ACT scores/ })).toHaveAccessibleName(/You: 26\.$/);
  await expect(section(page, ADMISSION).getByLabel("Your ACT")).toHaveValue("26");
});

test("the student's major comes first, and the rest can be searched and opened", async ({ page, request }) => {
  const { programs } = await facts(request, OHIO_STATE);
  await visit(page, OHIO_STATE, TEXAN);
  const area = section(page, PROGRAMS);
  const rows = area.getByRole("table").getByRole("row");
  await expect(rows.nth(1)).toContainText("Your major");
  await expect(rows.nth(1)).toContainText("Nursing");
  const first = await rows.count();
  expect(first).toBeLessThan(20);

  await area.getByRole("button", { name: `Show all ${programs.length} programs` }).click();
  await expect(rows).toHaveCount(programs.filter((program) => program.earnings !== null).length + 2);
  await expect(area.getByRole("heading", { name: "Also offered, with no published pay" })).toBeVisible();

  await area.getByLabel("Find a program").fill("film");
  await expect(area.getByRole("status")).toContainText(/of \d+ programs match/);
  await expect(rows.nth(2)).toContainText("Film");
  await area.getByLabel("Find a program").fill("zzz");
  await expect(area.getByRole("status")).toContainText("No program here matches “zzz”.");
});

test("a college that lacks the student's major says so", async ({ page }) => {
  await visit(page, SPARSE, TEXAN);
  await expect(section(page, PROGRAMS)).toContainText("We found no bachelor’s degree in Nursing here.");
  await expect(section(page, PROGRAMS).getByRole("link", { name: "Colleges that offer it" })).toHaveAttribute("href", "/explore?major=nursing");
});

test("a college that publishes very little still makes a readable page", async ({ page }) => {
  await visit(page, SPARSE);
  await expect(glance(page).getByText("Not published")).toHaveCount(3);
  await expect(section(page, PRICE)).toContainText("This college hasn’t published what families pay");
  await expect(section(page, ADMISSION)).toContainText("No published test policy");
  await expect(section(page, "Do students finish?").getByText("Not published")).toHaveCount(3);
  await expect(section(page, PROGRAMS).getByRole("table").getByRole("row")).toHaveCount(2);
  await expect(page.getByRole("main")).not.toContainText(/NaN|undefined|null|\$0/);
});

test("similar colleges can be narrowed to cheaper ones", async ({ page }) => {
  await visit(page, OHIO_STATE, TEXAN);
  const similar = section(page, "Similar colleges");
  await expect(similar.getByRole("listitem").first()).toContainText("a year for you");
  await similar.getByRole("radio", { name: "Cheaper" }).check({ force: true });
  await expect(similar.getByText(/a year cheaper after grants/).first()).toBeVisible();
});

test("every spelling of the address leads to one page", async ({ page, request }) => {
  const { slug, name } = await facts(request, OHIO_STATE);
  for (const path of [`/schools/${OHIO_STATE}`, `/schools/${OHIO_STATE}-some-old-name`]) {
    await page.goto(path);
    await expect(page).toHaveURL(`/schools/${OHIO_STATE}-${slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  }
  expect((await request.get("/schools/123-nowhere")).status()).toBe(404);
  expect((await request.get("/schools/nowhere")).status()).toBe(404);
});

test("the facts, metadata, and share image are there without JavaScript", async ({ browser, request }) => {
  const school = await facts(request, OHIO_STATE);
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`/schools/${OHIO_STATE}`);
  await expect(page).toHaveTitle(new RegExp(school.name));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(school.name);
  await expect(glance(page)).toContainText(usd(school.costs.net_price!));
  await expect(section(page, PROGRAMS).getByRole("table")).toContainText(usd(school.programs[0].earnings!));
  await expect(section(page, "Similar colleges").getByRole("listitem").first()).toBeVisible();

  const meta = (selector: string, attribute: string) => page.locator(selector).getAttribute(attribute);
  expect(await meta('link[rel="canonical"]', "href")).toMatch(new RegExp(`/schools/${OHIO_STATE}-${school.slug}$`));
  expect(await meta('meta[name="description"]', "content")).toContain(usd(school.costs.net_price!));
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
  expect(data).toMatchObject({ "@type": "CollegeOrUniversity", name: school.name, address: { addressRegion: "OH" } });

  const image = await request.get(new URL((await meta('meta[property="og:image"]', "content"))!).pathname);
  expect(image.headers()["content-type"]).toBe("image/png");
  await context.close();
});

test("opening a college counts once, and the count holds no answers", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (call) => { if (call.url().endsWith("/analytics/events")) sent.push(call.postData()!); });
  await visit(page, OHIO_STATE, TEXAN);
  await expect(glance(page).getByRole("img", { name: /^Fit/ })).toBeVisible();
  expect(sent.map((body) => JSON.parse(body)).filter(({ event }) => event === "school_viewed")).toEqual([{ event: "school_viewed", school_id: OHIO_STATE }]);
});

test("a personalized page fits a 360px phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await visit(page, OHIO_STATE, { ...TEXAN, max_annual_cost: 25_000 });
  await expect(glance(page)).toContainText("over your budget");
  await section(page, PROGRAMS).getByRole("button", { name: /^Show all/ }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
