import { expect, test } from "@playwright/test";

const API = "http://127.0.0.1:8000";

test("the methodology describes the scoring rules in use, and its example adds up", async ({ page, request }) => {
  const meta = await (await request.get(`${API}/meta`)).json();
  await page.goto("/methodology");
  // If this fails, the rules changed: read app/methodology/page.tsx against them, then update DESCRIBES.
  await expect(page.getByTestId("describes")).toHaveText(meta.ranking_version);

  const example = page.getByRole("region", { name: "A worked example" });
  const total = Number(await example.getByRole("row", { name: /^Total/ }).getByRole("cell").last().textContent());
  await expect(example).toContainText(`Rounded, that is a fit of ${Math.round(total)}.`);
});

// The privacy page promises these. Fix the code, or change the page.
test("no cookies, nobody else's servers, and no answers in an address", async ({ page, context }) => {
  const urls: string[] = [];
  page.on("request", (call) => urls.push(call.url()));
  await page.addInitScript(() => localStorage.setItem("college-explorer", JSON.stringify({
    v: 2, student: { income: "48-75k", act: 23, max_annual_cost: 21_987, home_zip3: "787", home_state: "TX" }, list: [], compare: [204796],
  })));
  for (const path of ["/", "/explore", "/schools/204796", "/compare", "/privacy"]) {
    await page.goto(path, { waitUntil: "networkidle" });
  }
  expect(await context.cookies()).toEqual([]);
  const elsewhere = urls.filter((url) => url.startsWith("http") && !["127.0.0.1", "localhost"].includes(new URL(url).hostname));
  expect(elsewhere).toEqual([]);
  // Next's own ids are random and can contain any three digits.
  const ours = urls.filter((url) => !url.includes("/_next/")).map((url) => url.replace(/_rsc=[^&]*/, ""));
  expect(ours.filter((url) => /48-75k|21987|\b787\b/.test(url))).toEqual([]);
});

test("erasing takes everything off the device, after asking", async ({ page }) => {
  await page.goto("/privacy");
  await page.evaluate(() => localStorage.setItem("college-explorer", JSON.stringify({ v: 2, student: { act: 23 }, list: [], compare: [204796] })));
  await page.reload();
  const badge = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Compare/ });
  await expect(badge).toContainText("1");
  await page.getByRole("button", { name: "Erase everything on this device" }).click();
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(badge).toContainText("1");
  await page.getByRole("button", { name: "Erase everything on this device" }).click();
  await page.getByRole("button", { name: "Yes, erase it" }).click();
  await expect(badge).toHaveText("Compare");
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});
