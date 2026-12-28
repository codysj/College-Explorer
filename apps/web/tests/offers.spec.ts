import { expect, test, type Page } from "@playwright/test";

const item = (school_id: number, name: string, offer: object | null = null) => ({
  school_id, name, added_at: "2026-12-01T00:00:00Z", status: "accepted", plan: null, deadline: null, tasks: {}, notes: "", offer,
});

async function seed(page: Page) {
  await page.addInitScript((value) => {
    if (!localStorage.getItem("college-explorer")) localStorage.setItem("college-explorer", value);
  }, JSON.stringify({
    v: 2, student: { home_state: "OH" }, compare: [],
    list: [item(204796, "Ohio State University-Main Campus"), item(203517, "Kent State University at Kent")],
  }));
}

async function fill(page: Page, school: RegExp, lines: Record<string, string>) {
  const letter = page.getByRole("group", { name: school });
  for (const [label, amount] of Object.entries(lines)) await letter.getByRole("textbox", { name: label }).fill(amount);
}

test("two letters become a true-cost comparison that survives a reload", async ({ page }) => {
  await seed(page);
  await page.goto("/offers");
  await fill(page, /Letter from Ohio State/, {
    "Cost of attendance, one year": "40000", "Grants and scholarships": "15000", "Work-study": "2000",
    "Federal student loans": "5500", "Parent loans": "10000", "Private or other loans": "0",
  });
  await page.getByRole("group", { name: /Ohio State/ }).getByRole("radio", { name: "4" }).check();
  await fill(page, /Letter from Kent State/, {
    "Cost of attendance, one year": "30000", "Grants and scholarships": "12000", "Federal student loans": "5500",
  });
  const kent = page.getByRole("listitem", { name: /Kent State/ });
  await expect(kent).toContainText("Unknown");
  await page.getByRole("group", { name: /Kent State/ }).getByRole("radio", { name: "4" }).check();

  // Hand-checked. Cost grows 3% a year, so four years of 40,000 is 167,345 and of 30,000 is 125,509.
  // Ohio State: 167,345 - 60,000 = 107,345. Kent: 125,509 - 48,000 = 77,509. Gap 29,836.
  const results = page.getByRole("region", { name: /cheapest over four years/ });
  await expect(results.getByRole("heading", { level: 2 })).toHaveText(
    /^Kent State.* is the cheapest over four years, by about \$30,000 compared with Ohio State University\.$/,
  );
  const ohio = page.getByRole("listitem", { name: /^Ohio State/ });
  await expect(ohio).toContainText("$107,345");
  await expect(kent).toContainText("$77,509");
  // Loans are not savings: year one is cost less grants, 40,000 - 15,000, however much is borrowed.
  await expect(ohio).toContainText("$25,000");
  await expect(ohio).toContainText("$9,500");
  // 5,500 x 4 = 22,000, plus 6.52% simple interest for 4 + 3 + 2 + 1 years = 25,586.
  await expect(ohio).toContainText("$25,586");
  // A typed 0 is not reported as blank; an untouched line is.
  await expect(ohio).not.toContainText("counted as $0");
  await expect(kent).toContainText("counted as $0: work-study, parent loans, private loans");

  await page.reload();
  await expect(kent).toContainText("$77,509");

  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("region", { name: "The letters, line by line" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ask the aid office" })).toBeVisible();
  await expect(page.getByRole("group", { name: /Ohio State/ })).toBeHidden();
  await expect(page.getByRole("button", { name: "Print the comparison" })).toBeHidden();
});

test("money can be typed the way a letter prints it", async ({ page }) => {
  await seed(page);
  await page.goto("/offers");
  const letter = page.getByRole("group", { name: /Letter from Kent State/ });
  const cost = letter.getByRole("textbox", { name: "Cost of attendance, one year" });
  await cost.pressSequentially("$32,345.00 ");
  await page.keyboard.press("Tab");
  await expect(cost).toHaveValue("32,345");
  // Coming back with Tab selects the amount, so typing replaces it.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.type("28000");
  await page.keyboard.press("Tab");
  await expect(cost).toHaveValue("28,000");
});

test("a blank cost uses the published figure and says so", async ({ page }) => {
  await seed(page);
  await page.goto("/offers");
  const letter = page.getByRole("group", { name: /Ohio State/ });
  await expect(letter).toContainText("Not from your letter. We are using $");
  await expect(letter.getByRole("textbox", { name: "Cost of attendance, one year" })).toHaveValue("");
});

test("an interest rate that makes no sense is refused, and the rate in use is the one printed", async ({ page }) => {
  await seed(page);
  await page.goto("/offers");
  await fill(page, /Letter from Kent State/, { "Cost of attendance, one year": "30000", "Federal student loans": "5500" });
  const rate = page.getByRole("textbox", { name: "Student loan interest, a year" });
  for (const bad of ["45", "6,5", "abc"]) {
    await rate.fill(bad);
    await expect(rate).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("main")).toContainText("Interest of 6.52% and cost growth of 3% a year");
  }
  await rate.fill("5");
  await expect(rate).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("main")).toContainText("Interest of 5% and");
});

test("the grants line says to leave loans and work-study out", async ({ page }) => {
  await seed(page);
  await page.goto("/offers");
  const grants = page.getByRole("group", { name: /Letter from Kent State/ }).getByRole("textbox", { name: "Grants and scholarships" });
  await expect(grants).toHaveAccessibleDescription(/Leave out loans and work-study/);
});
