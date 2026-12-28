import { expect, test } from "@playwright/test";
import { PAGES, expectNoSidewaysScroll, watch } from "./helpers";

const SIZES = [{ name: "phone", width: 375, height: 812 }, { name: "tablet", width: 768, height: 1024 }, { name: "laptop", width: 1366, height: 650 }];

for (const size of SIZES) {
  for (const p of PAGES) {
    test(`${p.menu} opens on ${size.name}`, async ({ page }) => {
      await page.setViewportSize(size);
      const problems = watch(page);
      await page.goto(p.path);
      await expect(page.locator("h1").first()).toBeAttached();
      await page.waitForTimeout(2000);
      await expectNoSidewaysScroll(page);
      await page.screenshot({ path: `.next/e2e-shots/${size.name}_${p.path.slice(1) || "home"}.png` });
      expect(problems).toEqual([]);
    });
  }
}

test("menu: every link opens its page and is marked as current; back and forward work", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const problems = watch(page);
  await page.goto("/");
  for (const p of PAGES.slice(1)) {
    await page.getByRole("navigation").getByRole("link", { name: p.menu }).click();
    await expect(page).toHaveURL(new RegExp(`${p.path}$`));
    await expect(page.getByRole("navigation").getByRole("link", { name: p.menu })).toHaveAttribute("aria-current", "page");
  }
  await page.goBack();
  await expect(page).toHaveURL(/forest-ops$/);
  await page.goForward();
  await expect(page).toHaveURL(/model-explanation$/);
  expect(problems).toEqual([]);
});

test("old addresses still lead to the right page", async ({ page }) => {
  for (const [old, now] of [["/region-analysis", /forest-ops$/], ["/geo-fencing", /gis-portal$/], ["/gis", /gis-portal$/]] as const) {
    await page.goto(old);
    await expect(page).toHaveURL(now);
  }
});

test("every page has its own title; an unknown address gives a helpful page", async ({ page }) => {
  await page.goto("/model-explanation");
  await expect(page).toHaveTitle("Model Metrics · Wildfires India");
  await page.goto("/no-such-page");
  await expect(page.getByRole("link", { name: "Go to the Fire Risk Map" })).toBeVisible();
});

test("the unpublished research paper is not on the site", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Research Paper" })).toHaveCount(0);
  for (const path of ["/research", "/research.md"]) {
    expect((await page.request.get(path)).status()).toBe(404);
  }
});

test("model metrics: the bars can be seen on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/model-explanation");
  await page.getByRole("button", { name: "What drives the model" }).click();
  const bar = page.locator("span.relative.h-5").first();
  await expect(bar).toBeVisible();
  expect((await bar.boundingBox())!.width).toBeGreaterThan(120);
});

test("Hindi: titles change on every page and the choice is remembered", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await page.getByRole("button", { name: "हिन्दी" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  for (const p of PAGES) {
    await page.goto(p.path);
    await expect(page.locator("h1").first()).toHaveText(p.hi);
  }
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
