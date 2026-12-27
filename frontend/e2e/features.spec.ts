import { expect, test } from "@playwright/test";
import { mapReady, watch } from "./helpers";

test.use({ viewport: { width: 1366, height: 768 } });

test("fire risk map: check a point, layers, base map, reserve, highest-risk cells, report", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/");
  await expect(page.getByText(/\d+ cells/)).toBeVisible();
  await mapReady(page);
  await page.getByRole("button", { name: "Check a point" }).click();
  await page.mouse.click(640, 330);
  const dialog = page.getByRole("dialog", { name: "Point Analysis" });
  await expect(dialog.getByText("Fire risk score")).toBeVisible();
  await expect(dialog.getByText("30°C")).toBeVisible();
  await expect(dialog.getByText("3 m/s")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  const fires = page.getByRole("button", { name: /Satellite fires/ });
  await fires.click();
  await expect(fires).toContainText("5 in mainland India"); // three more test fires lie in Nepal, Bangladesh and Myanmar, one is older
  await expect(page.getByRole("button", { name: /Fires inside reserves/ })).toContainText("2 in the last 24 h");
  await page.getByRole("radio", { name: "Satellite" }).click();
  await expect(page.getByRole("button", { name: /Fire risk map/ })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("radio", { name: "Fire risk" }).click();
  await page.getByRole("button", { name: /Jim Corbett/ }).click();
  await page.getByRole("button", { name: /°N, .*°E/ }).first().click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Fire report (PDF)" }).click()]);
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  expect(problems).toEqual([]);
});

test("fire risk map on a phone: buttons do not overlap, layers and legend open", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const a = (await page.getByRole("radio", { name: "Satellite" }).boundingBox())!;
  const b = (await page.getByRole("button", { name: "Check a point" }).boundingBox())!;
  expect(a.y + a.height <= b.y || b.y + b.height <= a.y || a.x + a.width <= b.x).toBeTruthy();
  await page.getByRole("button", { name: "Legend" }).click();
  await expect(page.getByText("90–100%").last()).toBeVisible();
  await page.getByRole("button", { name: "Layers" }).click();
  await expect(page.getByRole("button", { name: /Satellite fires/ }).last()).toBeVisible();
});

test("reserve risk: a click on the map scores that spot, all switches work, all five areas open", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/forest-ops");
  await expect(page.getByText("Model score for one point inside the reserve (29.55°N, 78.85°E)")).toBeVisible();
  await expect(page.getByText("Weather conditions explained")).toBeVisible();
  await mapReady(page);
  await page.mouse.move(850, 370);
  await expect(page.locator(".gis-tip")).toContainText("Jim Corbett National Park"); // the park, not the larger tiger reserve
  await page.mouse.click(720, 480);
  await expect(page.getByRole("dialog", { name: "Point Analysis" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: "Map layers" }).click();
  const lines = page.locator(".leaflet-lines-pane path");
  await expect(lines.first()).toBeAttached();
  const before = await lines.count();
  await page.getByLabel("Rivers & lakes").uncheck();
  await expect.poll(() => lines.count()).toBeLessThan(before);
  await page.getByRole("button", { name: "All off" }).click();
  await expect(lines).toHaveCount(0);
  await page.getByRole("button", { name: "All on" }).click();
  await expect(lines).toHaveCount(before);

  await page.getByRole("tab", { name: /Alerts/ }).click();
  const alert = page.getByRole("button", { name: /Jim Corbett National Park[^]*ago/ });
  await expect(alert.first()).toContainText("3 h ago");
  await expect(alert.nth(1)).toContainText("fire power not reported");
  await alert.first().click();
  await expect(page.getByRole("dialog", { name: "Jim Corbett National Park" })).toContainText("12.5 MW");

  await page.getByRole("tab", { name: "Analysis" }).click();
  for (const [name, point] of [["Simlipal National Park", "21.80°N, 86.42°E"], ["Kukrail study area", "26.91°N, 80.98°E"]]) {
    await page.getByRole("button", { name: new RegExp(name) }).click();
    await expect(page.getByText(new RegExp(`point inside the reserve \\(${point.replace(/21\.80/, "21.8[01]").replace(/26\.91/, "26.9[01]")}`))).toBeVisible();
  }
  expect(problems).toEqual([]);
});

test("reserve risk: switching quickly shows only the last area", async ({ page }) => {
  await page.goto("/forest-ops");
  await page.getByRole("tab", { name: "Map layers" }).click();
  for (const n of ["Simlipal", "Jyotikuchi", "Laisong", "Kukrail"]) await page.getByRole("button", { name: new RegExp(n) }).click();
  await page.waitForTimeout(1500);
  const names = await page.locator(".gis-label").allTextContents();
  expect(names.length).toBeGreaterThan(0);
  const kukrail = JSON.stringify(await (await page.request.get("/gis/kukrail_layers.geojson")).json());
  for (const n of names) expect(kukrail).toContain(n);
});

test("reserve fire alerts: time window, history, details, layers", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/gis-portal");
  await expect(page.getByText("Inside fence").first()).toBeVisible();
  await page.getByRole("radio", { name: "5 days" }).click();
  await page.getByRole("button", { name: /Simlipal National Park/ }).click();
  await expect(page.getByText("30 h ago")).toBeVisible();
  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByText("Fires per year")).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: "21" }).last().click();
  await expect(page.getByText(/Past fires in 20/)).toBeVisible();
  await page.getByRole("tab", { name: "Area details" }).click();
  await expect(page.getByText("5 km band outside the fence")).toBeVisible();
  await page.getByRole("radio", { name: "Terrain" }).click();
  await page.getByLabel("Rivers & lakes").uncheck();
  expect(problems).toEqual([]);
});

test("NDVI change: checks dates, measures, shows evidence and history", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/monitoring");
  const run = page.getByRole("button", { name: "Run Detection" });
  await expect(run).toBeEnabled();
  await page.getByLabel("Compare year").fill("2019");
  await expect(page.getByText("Pick two different years.")).toBeVisible();
  await expect(run).toBeDisabled();
  await page.getByLabel("Compare year").fill("2025");
  await run.click();
  await expect(page.getByText("NDVI Change").first()).toBeVisible();
  await expect(page.getByText("0.700").first()).toBeVisible();
  await expect(page.getByText("0.640").first()).toBeVisible();
  await expect(page.getByRole("img", { name: /Measured NDVI/ }).first()).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download evidence/ }).click()]);
  expect(file.suggestedFilename()).toMatch(/^ndvi_.*\.json$/);
  await page.getByRole("tab", { name: "Any dates" }).click();
  await page.getByRole("button", { name: "Scan History" }).click();
  await expect(page.getByText(/median NDVI 0\.700/).first()).toBeVisible();
  expect(problems).toEqual([]);
});

test("NDVI trend: open a reserve, draw an area, PDF", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/deforestation");
  await page.getByRole("button", { name: /Jim Corbett/ }).click();
  await expect(page.getByText("NDVI each year")).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /PDF for this area/ }).click()]);
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  await page.getByRole("button", { name: "Close details" }).click();
  await page.waitForTimeout(900);
  await page.getByRole("button", { name: "Draw Area" }).click();
  await page.mouse.move(700, 420);
  await page.mouse.down();
  await page.mouse.move(712, 432, { steps: 4 });
  await page.mouse.up();
  const panel = page.getByRole("complementary", { name: "Vegetation trend details" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Greenness went down")).toBeVisible();
  expect(problems.filter((p) => !p.includes("422"))).toEqual([]);
});

test("land cover: change years and layers, filter patches, export", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/encroachment");
  await expect(page.getByText("Forest loss inside", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Land cover" }).check();
  await page.getByLabel(/with a slider/).check();
  await expect(page.getByRole("slider", { name: "Before and after divider" })).toBeVisible();
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "CSV table" }).click()]);
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);
  await page.getByRole("tab", { name: /Patches/ }).click();
  await page.getByLabel("Confidence").selectOption("high");
  await page.locator("li button").first().click();
  await expect(page.getByRole("dialog", { name: /Patch/ })).toBeVisible();
  await page.getByLabel("Reserve").selectOption("kukrail");
  await expect(page.getByText(/forest loss inside,/)).toBeVisible();
  expect(problems).toEqual([]);
});

test("model metrics: all tabs, and the live model is kept apart from the paper's model", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/model-explanation");
  await expect(page.getByText("0.840").first()).toBeVisible();
  await page.getByRole("button", { name: "Live map model" }).click();
  await expect(page.getByText(/live fire risk map uses an older model/)).toBeVisible();
  await expect(page.getByText("0.819")).toBeVisible();
  await page.getByRole("button", { name: "Extra checks" }).click();
  await expect(page.getByText(/leave-one-zone-out/)).toBeVisible();
  await page.getByRole("button", { name: "What drives the model" }).click();
  await expect(page.getByText(/SHAP/)).toBeVisible();
  expect(problems).toEqual([]);
});

test("research: contents list scrolls to the chapter", async ({ page }) => {
  await page.goto("/research");
  await page.getByRole("link", { name: "V. RESULTS" }).click();
  await expect(page.getByRole("heading", { name: "V. RESULTS" })).toBeInViewport();
});

test("admin: wrong password, sign in, real status, delete asks first, sign out", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/login$/);
  await page.getByLabel("Email").fill("admin@test.local");
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.getByText("Invalid email or password")).toBeVisible();
  await page.getByLabel("Password").fill("test-password-123");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page).toHaveURL(/admin$/);
  await expect(page.getByRole("cell", { name: "Laisong study area", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Delete Laisong study area" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("saved yearly NDVI values");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("cell", { name: "Laisong study area", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Users" }).click();
  await expect(page.getByText("viewer@test.local")).toBeVisible();
  await page.getByRole("tab", { name: "System" }).click();
  await expect(page.getByText("PostGIS")).toBeVisible();
  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(/login$/);
});
