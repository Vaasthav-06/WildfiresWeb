import { expect, test } from "@playwright/test";
import { mock, watch } from "./helpers";

test.use({ viewport: { width: 1366, height: 768 } });
test.describe.configure({ mode: "serial" });
test.afterAll(async () => { await mock({ firms: "ok", weather: "ok", satellite: "ok" }); });

test("NASA down: never shown as 'no fires'", async ({ page }) => {
  await mock({ firms: "down" });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/forest-ops");
  await page.getByRole("tab", { name: /Alerts/ }).click();
  await expect(page.getByRole("alert").getByText("Fire data is not available")).toBeVisible();
  await expect(page.getByText(/No satellite saw a fire|No fires seen/)).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Fires inside reserves/ })).toContainText("Not available");
  await page.goto("/gis-portal");
  await expect(page.getByText("Live fire data is not available")).toBeVisible();
  await mock({ firms: "ok" });
  await page.getByRole("button", { name: "Refresh live fires" }).click();
  await expect(page.getByText("Inside fence").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("weather down everywhere: the reason is given and a retry works", async ({ page }) => {
  await mock({ weather: "down" });
  await page.route("https://api.open-meteo.com/**", (r) => r.abort()); // the browser's own fallback fails too
  await page.goto("/forest-ops");
  await expect(page.getByText("Weather data is unavailable, so no analysis can be made right now.")).toBeVisible();
  await mock({ weather: "ok" });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Weather used")).toBeVisible();
});

test("Copernicus down or cloudy: two different messages", async ({ page }) => {
  await page.goto("/monitoring");
  await page.getByLabel("Baseline year").fill("2021");
  await mock({ satellite: "down" });
  await page.getByRole("button", { name: "Run Detection" }).click();
  await expect(page.getByText(/Copernicus satellite service cannot be reached/)).toBeVisible();
  await mock({ satellite: "cloudy" });
  await page.getByRole("button", { name: "Run Detection" }).click();
  await expect(page.getByText(/No clear Sentinel-2 images were found/)).toBeVisible();
});

test("our server down: pages explain it and do not crash", async ({ page }) => {
  await page.route("**/api/v1/**", (r) => r.abort());
  const problems = watch(page);
  await page.goto("/");
  await expect(page.getByText(/Could not load the fire risk map/)).toBeVisible();
  await page.goto("/monitoring");
  await expect(page.getByRole("alert").first()).toContainText("Cannot reach the server");
  await page.goto("/model-explanation");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.goto("/research");
  await expect(page.getByRole("heading", { name: "I. ABSTRACT" })).toBeVisible();
  await page.goto("/encroachment");
  await expect(page.getByText("Forest loss inside", { exact: true })).toBeVisible();
  expect(problems).toEqual([]);
});
