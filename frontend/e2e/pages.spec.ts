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
  await expect(page).toHaveURL(/model-explanation$/);
  await page.goForward();
  await expect(page).toHaveURL(/research$/);
  expect(problems).toEqual([]);
});

test("old addresses still lead to the reserve page", async ({ page }) => {
  for (const old of ["/region-analysis", "/geo-fencing"]) {
    await page.goto(old);
    await expect(page).toHaveURL(/forest-ops$/);
  }
});

test("Hindi: titles change on every page and the choice is remembered", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await page.getByRole("button", { name: "हिन्दी" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  for (const p of PAGES.filter((x) => x.path !== "/research")) {
    await page.goto(p.path);
    await expect(page.locator("h1").first()).toHaveText(p.hi);
  }
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
