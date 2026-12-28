import { expect, test } from "@playwright/test";
import { mapReady } from "./helpers";

/** Faults found on 27 Dec 2026 while every control was tried by hand. */

test("a report that cannot be made shows a message and keeps the page", async ({ page }) => {
  await page.route("**/api/v1/reports/**", (r) => r.fulfill({ status: 503, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"detail":"The report cannot be made right now: the database cannot be reached."}' }));
  await page.goto("/deforestation");
  await page.getByRole("button", { name: "PDF Report" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The report cannot be made right now" })).toBeVisible();
  await expect(page).toHaveURL(/deforestation$/);
});

test("fire risk map: a place abroad is not called water, and Escape closes the answer", async ({ page }) => {
  await page.route("**/api/v1/predict?**", (r) => r.fulfill({ json: { outside_area: true }, headers: { "access-control-allow-origin": "*" } }));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await mapReady(page);
  await page.getByRole("button", { name: "Check a point" }).click();
  await page.mouse.click(690, 420);
  await expect(page.getByText("Outside the mapped area")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Outside the mapped area")).toBeHidden();
});

test("fire risk map: all five reserves are listed; phones can reach the report and the highest cells", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("button", { name: "Reserves" }).click();
  for (const name of [/Jim Corbett/, /Simlipal/, /Jyotikuchi/, /Laisong/, /Kukrail/]) await expect(page.getByRole("button", { name })).toBeVisible();
  await page.getByRole("button", { name: "Highest" }).click();
  await expect(page.getByText("Highest-risk cells").filter({ visible: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Layers" }).click();
  await expect(page.getByRole("button", { name: "Fire report (PDF)" })).toBeVisible();
});

test("reserve risk on a phone: the side panel can be closed", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/forest-ops");
  const heading = page.getByRole("heading", { name: "Reserve Risk Analysis" });
  await page.getByRole("button", { name: "Open the side panel" }).click();
  await expect(heading).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(heading).not.toBeInViewport();
});

test("land cover: a one-year dip has a warning, and other loss is shown apart from forest loss", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/encroachment");
  await page.getByLabel(/after year/i).selectOption("2019");
  await expect(page.getByText(/In 2019 the whole area was less green/)).toBeVisible();
  await expect(page.getByText("Other loss inside")).toBeVisible();
});

test("reserve fire alerts: opening and leaving the page several times gives no error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 768 });
  for (let i = 0; i < 4; i++) {
    await page.goto("/gis-portal");
    await expect(page.locator(".leaflet-container")).toBeVisible();
    await page.waitForTimeout(400);
    await page.getByRole("navigation").getByRole("link", { name: "Model Metrics" }).click();
    await expect(page).toHaveURL(/model-explanation$/);
  }
  expect(errors).toEqual([]);
});
