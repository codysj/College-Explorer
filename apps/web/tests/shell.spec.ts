import { expect, test } from "@playwright/test";

const ROUTES = ["/", "/start", "/explore", "/list", "/compare", "/offers", "/shared", "/methodology", "/privacy", "/schools/204796", "/no-such-page"];

test("main navigation marks the current page", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "My list" }).click();
  await expect(page).toHaveURL("/list");
  await expect(nav.getByRole("link", { name: "My list" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Explore" })).not.toHaveAttribute("aria-current");
});

test("the skip link is the first stop and moves focus past the header", async ({ page }) => {
  await page.goto("/privacy");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the main content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test.describe("college search", () => {
  test("opens a college from the keyboard alone", async ({ page }) => {
    await page.goto("/");
    const box = page.getByRole("combobox", { name: "Search colleges" });
    await box.pressSequentially("ohio state");
    const options = page.getByRole("option");
    await expect(options.first()).toBeVisible();
    await expect(box).toHaveAttribute("aria-expanded", "true");

    await box.press("ArrowDown");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await expect(box).toHaveAttribute("aria-activedescendant", (await options.first().getAttribute("id"))!);
    await box.press("ArrowUp");
    await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveCount(0);

    const main = options.filter({ hasText: "Columbus" });
    for (let i = 0; i < 9 && (await main.getAttribute("aria-selected")) !== "true"; i++) await box.press("ArrowDown");
    await box.press("Enter");
    await expect(page).toHaveURL(/\/schools\/204796-ohio-state/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Ohio State");
  });

  test("Enter on a phrase searches Explore, and Esc closes the list first", async ({ page }) => {
    await page.goto("/");
    const box = page.getByRole("combobox", { name: "Search colleges" });
    await box.pressSequentially("nursing in Ohio under 20k");
    await expect(page.getByRole("option", { name: /Search all colleges for/ })).toBeVisible();
    await box.press("Escape");
    await expect(page.getByRole("option")).toHaveCount(0);
    await expect(box).toHaveValue("nursing in Ohio under 20k");
    await box.press("Enter");
    await expect(page).toHaveURL(/\/explore\?q=nursing(\+|%20)in(\+|%20)Ohio(\+|%20)under(\+|%20)20k/);
  });

  test("on a phone, the header button opens the search ready to type", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/privacy");
    await page.getByRole("button", { name: "Search colleges" }).click();
    const box = page.getByRole("dialog").getByRole("combobox");
    await expect(box).toBeFocused();
    await box.pressSequentially("kent state");
    await page.getByRole("option", { name: /Kent State/ }).first().click();
    await expect(page).toHaveURL(/\/schools\/\d+-kent-state/);
    await expect(page.getByRole("dialog")).toBeHidden();
  });
});

test.describe("theme", () => {
  test.use({ colorScheme: "light" });

  test("follows the system, and a choice outlives a reload without a flash", async ({ page }) => {
    await page.goto("/privacy");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html).toHaveAttribute("data-theme", "dark");

    await page.emulateMedia({ colorScheme: "light" });
    await page.getByRole("button", { name: "Switch between light and dark" }).click();
    await expect(html).toHaveAttribute("data-theme", "dark");

    // The theme has to be set before anything is painted, not once React has started.
    await page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        if (!document.querySelector("header")) return;
        (window as unknown as { themeAtHeader?: string }).themeAtHeader = document.documentElement.dataset.theme;
        observer.disconnect();
      }).observe(document, { childList: true, subtree: true });
    });
    await page.reload();
    expect(await page.evaluate(() => (window as unknown as { themeAtHeader?: string }).themeAtHeader)).toBe("dark");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(17, 19, 26)");
  });
});

test("a glossary term opens by keyboard and closes with Esc", async ({ page }) => {
  await page.goto("/");
  const term = page.getByRole("button", { name: "Sticker price" });
  await term.focus();
  await page.keyboard.press("Enter");
  const note = page.getByRole("note").filter({ hasText: "before any aid" });
  await expect(note).toBeVisible();
  await expect(term).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(note).toBeHidden();
});

test("a glossary term still explains itself on a phone without popovers", async ({ page }) => {
  await page.addInitScript(() => { delete (HTMLElement.prototype as Partial<HTMLElement>).popover; });
  await page.goto("/");
  const dialog = page.waitForEvent("dialog");
  void page.getByRole("button", { name: "Sticker price" }).click();
  const shown = await dialog;
  expect(shown.message()).toContain("before any aid");
  await shown.accept();
});

test("no page scrolls sideways at 360px, and every tab target is big enough", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const route of ROUTES) {
    await page.goto(route);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, route).toBeLessThanOrEqual(0);
  }
  for (const link of await page.getByRole("navigation", { name: "Main" }).getByRole("link").all()) {
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

test("a page that does not exist says so and offers a search", async ({ page }) => {
  const response = await page.goto("/schools/999999999-nowhere");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("We can’t find that page");
  await expect(page.getByRole("main").getByRole("combobox")).toBeVisible();
});
