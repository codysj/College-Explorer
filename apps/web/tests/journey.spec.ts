import { expect, test } from "@playwright/test";

/** The path the product exists for, from a first visit to choosing between two award letters. */
test("a student goes from the front page to a decision", async ({ page }) => {
  test.setTimeout(90_000);
  const main = page.getByRole("main");
  const next = (name = "Next") => main.getByRole("button", { name, exact: true }).click();

  await page.goto("/");
  await main.getByRole("link", { name: "Answer a few questions" }).first().click();
  await page.getByRole("textbox", { name: "Search majors" }).fill("nurs");
  await page.getByRole("radio", { name: "Nursing", exact: true }).check();
  await next();
  await page.getByRole("textbox", { name: "Home ZIP code" }).pressSequentially("43210");
  await next();
  await page.getByRole("radio", { name: "$48,000 to $75,000" }).check();
  await next();
  await page.getByRole("textbox", { name: "SAT score" }).fill("1200");
  await next();
  await next("Skip for now");
  await next("See my colleges");

  // Save the first two results, then read about the best one.
  const results = page.getByRole("list", { name: "Colleges" }).getByRole("listitem");
  const names: string[] = [];
  for (const index of [0, 1]) {
    const row = results.nth(index);
    names.push(await row.getByRole("link").first().innerText());
    await row.getByRole("button", { name: /^Add to list/ }).click();
    await row.getByRole("button", { name: /^Compare/ }).click();
  }
  const price = (await results.first().innerText()).match(/\$[\d,]+/)![0];
  await results.first().getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(names[0]);
  await expect(main).toContainText(price); // The price is the same number on both pages.

  await page.getByRole("link", { name: /^Compare/ }).first().click();
  for (const name of names) await expect(main).toContainText(name);
  await expect(main).toContainText(price);

  // The letters arrive.
  await page.getByRole("link", { name: /^My list/ }).first().click();
  const saved = (name: string) => main.getByRole("listitem", { name });
  for (const name of names) await saved(name).getByLabel("Status").selectOption("accepted");
  await saved(names[0]).getByRole("link", { name: "Add your award letter" }).click();
  for (const [index, grants] of ["18000", "9000"].entries()) {
    const letter = page.getByRole("group", { name: names[index] });
    await letter.getByRole("textbox", { name: "Cost of attendance, one year" }).fill("30000");
    await letter.getByRole("textbox", { name: "Grants and scholarships" }).fill(grants);
    await letter.getByRole("radio", { name: "4" }).check();
  }
  await expect(page.getByRole("region", { name: /cheapest over four years/ })).toContainText(names[0]);

  await page.goto("/list");
  await expect(saved(names[0])).toContainText("Your letter: $12,000 a year after grants");
});
