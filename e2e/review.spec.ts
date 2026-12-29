import type { Page } from "@playwright/test";
import { fakeSitesPort, type TestUnit } from "./fake-sites";
import {
  createCollection,
  details,
  expect,
  expectImageLoaded,
  closeDetails,
  mapPin,
  showMap,
  test,
} from "./helpers";

/** Puts a unit no other test uses on the stand-in for Stern's site, and returns its title in the app. */
async function listUnit(page: Page, baseURL: string, unit: Omit<TestUnit, "address"> = {}) {
  const street = `${Math.floor(1000 + Math.random() * 9000)} ${crypto.randomUUID().slice(0, 8)} Ave`;
  const res = await page.request.post(`http://127.0.0.1:${fakeSitesPort(Number(new URL(baseURL).port))}/test-units`, {
    data: { ...unit, address: `${street} - 12, Los Angeles, CA 90034` } satisfies TestUnit,
  });
  expect(res.ok()).toBe(true);
  return `${street}, Los Angeles, CA 90034 #12`;
}

const match = (page: Page, title: string) =>
  page.getByRole("list", { name: "Matches" }).getByRole("listitem", { name: title, exact: true });

async function checkSites(page: Page) {
  await page.getByRole("button", { name: "Check sites" }).click();
  await expect(page.getByRole("button", { name: "Check sites" })).toBeEnabled();
  await expect(page.getByRole("list", { name: "Last check" })).toBeVisible();
}

test("W3/W4: check the sites from the Review page, linked from home, and see each site's result and the matches", async ({
  page,
  baseURL,
}) => {
  const unit = await listUnit(page, baseURL!, { amenities: "Dishwasher, Pool, Laundry..." });
  await page.goto("/");
  await page.getByRole("link", { name: /^Review \d+ match(es)?$/ }).click();
  await expect(page.getByRole("heading", { name: "Review", level: 1 })).toBeVisible();
  await checkSites(page);

  const report = page.getByRole("list", { name: "Last check" });
  await expect(report.getByText(/^Century West \(CWP\): 21 units read, 2 matches \(\d new\), ok$/)).toBeVisible();
  await expect(report.getByText(/^Stern: \d+ units read, \d+ matches \(\d+ new\), ok$/)).toBeVisible();
  await expect(report.getByText("RST: 46 units read, 0 matches (0 new), ok")).toBeVisible();
  // One site failing doesn't stop the others.
  await expect(report.getByText("LA Management: blocked")).toBeVisible();

  const item = match(page, unit);
  await expect(item.getByText("$3,295/mo")).toBeVisible();
  await expect(item.getByText("2 bd · 2 ba · 1,005 sq ft")).toBeVisible();
  await expect(item.getByText(/^Stern/)).toBeVisible();
  await expect(item.getByText("Laundry: not stated")).toBeVisible();
  await expect(item.getByText("Dogs: not stated")).toHaveCount(0);
  await expect(item.getByRole("link", { name: "View on site" })).toHaveAttribute(
    "href",
    /^https:\/\/sternproperty\.appfolio\.com\/listings\/detail\//,
  );
  const photo = item.getByRole("img", { name: `Photo of ${unit}` });
  await photo.scrollIntoViewIfNeeded();
  await expectImageLoaded(photo);
});

test("W5: add a match to a collection; it's a listing there with its photo and pin, and leaves Review for good", async ({
  page,
  baseURL,
}) => {
  const collection = await createCollection(page);
  const unit = await listUnit(page, baseURL!);
  await page.goto("/review");
  await checkSites(page);

  await match(page, unit).getByRole("button", { name: "Add to collection" }).click();
  const form = page.getByRole("form", { name: `Add ${unit} to a collection` });
  await form.getByLabel("Collection").selectOption({ label: collection });
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: `Added ${unit} to ${collection}.` })).toBeVisible();
  await expect(match(page, unit)).toHaveCount(0);

  await page.getByRole("link", { name: `Open in ${collection}` }).click();
  const panel = details(page, unit);
  await expect(panel.getByText("$3,295/mo · 2 bd · 2 ba · 1,005 sq ft")).toBeVisible();
  await expect(panel.getByRole("link", { name: unit })).toHaveAttribute(
    "href",
    /^https:\/\/sternproperty\.appfolio\.com\/listings\/detail\//,
  );
  await expectImageLoaded(panel.getByRole("img", { name: `Photo of ${unit}` }));
  await closeDetails(page);
  await showMap(page);
  await expect(mapPin(page, unit)).toBeVisible();

  await page.goto("/review");
  await checkSites(page);
  await expect(match(page, unit)).toHaveCount(0);
});

test("W5: delete a match; another check doesn't bring it back", async ({ page, baseURL }) => {
  const unit = await listUnit(page, baseURL!);
  await page.goto("/review");
  await checkSites(page);
  await match(page, unit).getByRole("button", { name: "Delete" }).click();
  await expect(match(page, unit)).toHaveCount(0);

  await checkSites(page);
  await expect(match(page, unit)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Review", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check sites" })).toBeVisible();
  await expect(match(page, unit)).toHaveCount(0);
});
