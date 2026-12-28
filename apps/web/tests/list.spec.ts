import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { decodeShare } from "@/lib/share";
import { newItem, type ListItem } from "@/lib/workspace";

const HARVARD = 166027;
const STANFORD = 243744;

const item = (id: number, name: string, patch: Partial<ListItem> = {}): ListItem => ({
  ...newItem({ school_id: id, name }),
  ...patch,
});

/** A date some days from today, as the date input writes it. */
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function seed(page: Page, list: ListItem[], student: object | null = null) {
  await page.goto("/privacy");
  await page.evaluate(
    (ws) => localStorage.setItem("college-explorer", ws),
    JSON.stringify({ v: 2, student, list, compare: [] }),
  );
  await page.goto("/list");
}

const row = (page: Page, name: RegExp) => page.getByRole("main").getByRole("listitem", { name });
const open = (page: Page, name: RegExp) => row(page, name).getByRole("button", { name: /Plan, checklist, and notes/ }).click();

async function add(page: Page, query: string, option: RegExp) {
  await page.getByRole("combobox", { name: "Add a college" }).fill(query);
  await page.getByRole("option", { name: option }).first().click();
}

test("a college added from the empty list keeps its edits after a reload", async ({ page }) => {
  await page.goto("/list");
  await expect(page.getByRole("heading", { name: "Start with three colleges" })).toBeVisible();
  await add(page, "kent state", /Kent State/);

  await row(page, /Kent State/).getByLabel("Status").selectOption("applying");
  await open(page, /Kent State/);
  const kent = row(page, /Kent State/);
  await kent.getByLabel("Application plan").selectOption("EA");
  await kent.getByRole("button", { name: "Nov 1, early" }).click();
  await kent.getByRole("checkbox", { name: "Essays" }).check();
  await kent.getByLabel("Notes").fill("Ask about the honors college");

  await page.reload();
  await expect(kent.getByLabel("Status")).toHaveValue("applying");
  await open(page, /Kent State/);
  await expect(kent.getByLabel("Application plan")).toHaveValue("EA");
  await expect(kent.getByLabel("Deadline")).toHaveValue(/-11-01$/);
  await expect(kent.getByRole("checkbox", { name: "Essays" })).toBeChecked();
  await expect(kent.getByLabel("Notes")).toHaveValue("Ask about the honors college");

  await kent.getByRole("button", { name: /Remove Kent State/ }).click();
  await expect(kent).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(kent).toBeVisible();
});

test("a list of long shots is told so, with a way to fix it", async ({ page }) => {
  await seed(page, [item(HARVARD, "Harvard University"), item(STANFORD, "Stanford University")]);
  await expect(page.getByText("All two of your colleges are reaches. Add two or three likely colleges")).toBeVisible();
  await expect(page.getByText("because you haven’t added test scores")).toBeVisible();
  await expect(page.getByRole("link", { name: "Find likely colleges" })).toHaveAttribute("href", "/explore?chances=likely");
});

test("an acceptance counts as in, and a complete letter shows its price", async ({ page }) => {
  const offer = { cost_of_attendance: 30_000, grants: 12_000, work_study: null, federal_loans: null, parent_loans: null, private_loans: null, renewable_years: 4 };
  await seed(page, [item(HARVARD, "Harvard University", { status: "accepted", offer }), item(STANFORD, "Stanford University", { status: "accepted" })]);
  const balance = page.getByRole("region", { name: "Balance check" });
  await expect(balance.getByRole("heading", { name: /2\s*In/ })).toBeVisible();
  await expect(balance.getByRole("heading", { name: /0\s*Reach/ })).toBeVisible();
  await expect(row(page, /Harvard/)).toContainText("Your letter: $18,000 a year after grants");
  await expect(row(page, /Stanford/).getByRole("link", { name: "Add your award letter" })).toBeVisible();
});

test("deadlines are counted down and exported to a calendar", async ({ page }) => {
  await seed(page, [
    item(HARVARD, "Harvard University", { deadline: inDays(30), plan: "RD" }),
    item(STANFORD, "Stanford University", { deadline: inDays(-10) }),
  ]);
  const upcoming = page.getByRole("region", { name: "Coming up" });
  await expect(upcoming.getByRole("listitem").filter({ hasText: "Harvard" })).toContainText(/(29|30|31) days left/);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    upcoming.getByRole("button", { name: "Add to calendar" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("college-deadlines.ics");
  const ics = readFileSync(await download.path(), "utf8");
  expect(ics).toContain("SUMMARY:Harvard University application due");
  expect(ics).toContain(`DTSTART;VALUE=DATE:${inDays(30).replaceAll("-", "")}`);
  expect(ics).not.toContain("Stanford");

  await upcoming.getByRole("button", { name: "Mark Stanford University submitted" }).click();
  await expect(row(page, /Stanford/).getByLabel("Status")).toHaveValue("submitted");
});

test("a shared link opens elsewhere without notes, scores, or income, and is never sent", async ({ page, browser }) => {
  await seed(
    page,
    [item(HARVARD, "Harvard University", { status: "applying", plan: "RD", notes: "SECRET NOTE" })],
    { income: "48-75k", sat: 1234, home_state: "OH" },
  );
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share your list" });
  await dialog.getByLabel("Title, if you like").fill("Maya’s list");
  const link = dialog.getByLabel("Link");
  await expect.poll(async () => (await decodeShare(new URL(await link.inputValue()).hash))?.title).toBe("Maya’s list");
  const url = await link.inputValue();
  const fragment = new URL(url).hash.slice(1);
  const decoded = await decodeShare(fragment);
  expect(decoded!.schools).toEqual([{ school_id: HARVARD, status: "applying", plan: "RD", deadline: null }]);
  expect(JSON.stringify(decoded)).not.toMatch(/SECRET|1234|48-75k/);

  const context = await browser.newContext();
  const viewer = await context.newPage();
  const sent: string[] = [];
  viewer.on("request", (request) => sent.push(request.url() + JSON.stringify(request.headers()) + (request.postData() ?? "")));
  await viewer.goto(url);
  await expect(viewer.getByRole("heading", { level: 1 })).toHaveText("Maya’s list");
  await expect(viewer.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await viewer.getByRole("button", { name: "Add all to my list" }).click();
  await viewer.getByRole("link", { name: "Open my list" }).click();
  await expect(row(viewer, /Harvard/).getByLabel("Status")).toHaveValue("considering");
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.filter((request) => request.includes(fragment))).toEqual([]);
  await context.close();

  await page.goto("/shared#1.broken");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("There’s no list in this link");
});

test("two devices stay in step, survive a conflict, and stop when the copy is deleted", async ({ page, browser }) => {
  await seed(page, [item(HARVARD, "Harvard University")]);
  const syncButton = { name: "Use on another device" };
  await page.getByRole("button", syncButton).click();
  await page.getByRole("button", { name: "Turn on sync and get a code" }).click();
  const code = (await page.getByLabel("Your sync code").textContent())!;
  await page.getByRole("button", { name: "Close" }).click();

  const context = await browser.newContext();
  const other = await context.newPage();
  await seed(other, [item(STANFORD, "Stanford University")]);
  await other.getByRole("button", syncButton).click();
  await other.getByLabel("Already have a code? Enter it").fill(code.toLowerCase());
  await other.getByRole("button", { name: "Use this code" }).click();
  await other.getByRole("button", { name: "Keep both lists together" }).click();
  await expect(row(other, /Harvard/)).toBeVisible();
  await expect(other.getByRole("status", { name: "Sync status" })).toHaveText("Saved");

  // The first device picks up the second one's college when it is looked at again.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(row(page, /Stanford/)).toBeVisible();

  // Now the second device saves first, and the first edits without having seen it.
  await row(other, /Stanford/).getByLabel("Status").selectOption("applying");
  await expect(other.getByRole("status", { name: "Sync status" })).toHaveText("Saved");
  const conflict = page.waitForResponse((response) => response.url().endsWith("/workspace") && response.status() === 409);
  await row(page, /Harvard/).getByLabel("Status").selectOption("submitted");
  await conflict;
  await expect(row(page, /Stanford/).getByLabel("Status")).toHaveValue("applying");
  await expect(page.getByRole("status", { name: "Sync status" })).toHaveText("Saved");
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(row(other, /Harvard/).getByLabel("Status")).toHaveValue("submitted");

  await page.getByRole("button", syncButton).click();
  await page.getByRole("button", { name: "Delete the synced copy" }).click();
  await page.getByRole("button", { name: "Yes, delete it" }).click();
  await expect(page.getByRole("status", { name: "Sync status" })).toHaveCount(0);

  // The other device is told, keeps its list, and the code no longer opens anything.
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(other.getByText("The synced copy was deleted.")).toBeVisible();
  await expect(row(other, /Harvard/)).toBeVisible();
  await other.getByRole("button", syncButton).click();
  await other.getByLabel("Already have a code? Enter it").fill(code);
  await other.getByRole("button", { name: "Use this code" }).click();
  await expect(other.getByRole("dialog").getByRole("alert")).toContainText("No list matches that code");
  await context.close();
});

async function turnOnSync(page: Page) {
  await page.getByRole("button", { name: "Use on another device" }).click();
  await page.getByRole("button", { name: "Turn on sync and get a code" }).click();
  const code = (await page.getByLabel("Your sync code").textContent())!;
  await page.getByRole("button", { name: "Close" }).click();
  return code;
}

test("an open device picks up another device's change without being clicked", async ({ page, browser }) => {
  await page.clock.install();
  await seed(page, [item(HARVARD, "Harvard University")]);
  const code = await turnOnSync(page);

  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto("/list");
  await other.getByRole("button", { name: "Use on another device" }).click();
  await other.getByLabel("Already have a code? Enter it").fill(code);
  await other.getByRole("button", { name: "Use this code" }).click();
  await row(other, /Harvard/).getByLabel("Status").selectOption("submitted");
  await expect(other.getByRole("status", { name: "Sync status" })).toHaveText("Saved");

  await page.clock.fastForward("00:31");
  await expect(row(page, /Harvard/).getByLabel("Status")).toHaveValue("submitted");
  await context.close();
});

test("erasing while an upload is in flight leaves nothing behind", async ({ page }) => {
  await seed(page, [item(HARVARD, "Harvard University")]);
  await turnOnSync(page);

  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/workspace", async (route) => {
    if (route.request().method() === "PUT") await held;
    await route.continue();
  });
  const upload = page.waitForRequest((request) => request.method() === "PUT");
  await open(page, /Harvard/);
  await row(page, /Harvard/).getByLabel("Notes").fill("private");
  await upload;

  await page.getByRole("link", { name: "Privacy" }).click();
  await page.getByRole("button", { name: "Erase everything on this device" }).click();
  await page.getByRole("button", { name: "Yes, erase it" }).click();
  const saved = page.waitForResponse((response) => response.request().method() === "PUT");
  release();
  await (await saved).finished();
  // Give the page its turn to handle the answer before looking.
  await page.evaluate(() => navigator.locks.request("college-explorer-sync-base", () => {}));
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/private|166027/);
});

test("a browser that cannot save says so, and the aid checklist explains itself", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("blocked", "QuotaExceededError");
    };
  });
  await page.goto("/list");
  await add(page, "kent state", /Kent State/);
  const warning = page.getByRole("alert").filter({ hasText: "isn’t saving your list" });
  await expect(warning).toBeVisible();
  await expect(page.getByText("Saved in this browser as you type.")).toHaveCount(0);

  await open(page, /Kent State/);
  const kent = row(page, /Kent State/);
  await expect(kent.getByRole("checkbox", { name: "FAFSA and aid forms" })).toBeVisible();
  await expect(kent.getByRole("link", { name: "Start the FAFSA" })).toHaveAttribute("href", "https://studentaid.gov/h/apply-for-aid/fafsa");
  await kent.getByRole("button", { name: "CSS Profile" }).click();
  await expect(page.getByRole("note").filter({ hasText: "CSS Profile" })).toBeVisible();

  // Moving around inside the app keeps what is in memory, and Offers warns too.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Offers" }).click();
  await expect(warning).toBeVisible();
});
