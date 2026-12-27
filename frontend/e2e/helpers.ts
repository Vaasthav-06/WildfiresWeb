import { expect, type Page } from "@playwright/test";

export const API = process.env.E2E_API_URL ?? "http://127.0.0.1:8000";

export const PAGES = [
  { path: "/", menu: "Fire Risk Map", hi: "अग्नि जोखिम मानचित्र" },
  { path: "/gis-portal", menu: "Reserve Fire Alerts", hi: "रिजर्व अग्नि अलर्ट" },
  { path: "/monitoring", menu: "NDVI Change", hi: "एनडीवीआई परिवर्तन" },
  { path: "/deforestation", menu: "NDVI Trend", hi: "एनडीवीआई प्रवृत्ति" },
  { path: "/encroachment", menu: "Land Cover Change", hi: "भूमि आवरण परिवर्तन" },
  { path: "/forest-ops", menu: "Reserve Risk Analysis", hi: "रिजर्व जोखिम विश्लेषण" },
  { path: "/model-explanation", menu: "Model Metrics", hi: "मॉडल मेट्रिक्स" },
  { path: "/research", menu: "Research Paper", hi: "शोध पत्र" },
] as const;

/** Collects script errors and failed requests of our own site (map tiles from Esri are not counted). */
export function watch(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`script error: ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 400 && /localhost|127\.0\.0\.1/.test(r.url())) problems.push(`${r.status()} ${r.url()}`);
  });
  return problems;
}

/** No sideways scrolling: nothing is wider than the screen. */
export async function expectNoSidewaysScroll(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra, "page is wider than the screen").toBeLessThanOrEqual(1);
}

export async function mock(state: Record<string, string>) {
  const r = await fetch(`${API}/__mock?${new URLSearchParams(state)}`);
  expect(r.ok).toBeTruthy();
}

/** The map's code loads after the page; a click before that goes nowhere. */
export async function mapReady(page: Page) {
  await expect(page.locator(".leaflet-container path").first()).toBeAttached();
  await page.waitForTimeout(500);
}
