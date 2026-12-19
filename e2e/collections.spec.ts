import { addListing, closeDetails, createCollection, dropdownArrowInset, expect, openFieldSettings, test, uniqueName, visible } from "./helpers";

test("C1: create a collection; it opens empty and appears on the home page with its listing count", async ({ page }) => {
  const name = await createCollection(page);
  await expect(page.getByText("No listings yet")).toBeVisible();

  await page.getByRole("link", { name: "Rental Tracker" }).click();
  const link = page.getByRole("link", { name: new RegExp(`^${name}`) });
  await expect(link).toContainText("0 listings");

  await link.click();
  await addListing(page, { address: "123 Main St" });
  await closeDetails(page);
  await page.getByRole("link", { name: "Rental Tracker" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`^${name}`) })).toContainText("1 listing");
});

test("C1: rename a collection", async ({ page }) => {
  await createCollection(page);
  await openFieldSettings(page);
  const renamed = uniqueName("Renamed");
  const input = visible(page.getByLabel("Collection name"));
  await input.fill(renamed);
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  await page.getByRole("link", { name: `← Back to ${renamed}` }).click();
  await expect(page.getByRole("heading", { name: renamed, level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Rental Tracker" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`^${renamed}`) })).toBeVisible();
});

test("C1: rename a collection by double-clicking its name", async ({ page }) => {
  const name = await createCollection(page);
  await page.getByRole("heading", { name, level: 1 }).dblclick();
  const renamed = uniqueName("Inline");
  await page.getByRole("textbox", { name: "Collection name" }).fill(renamed);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: renamed, level: 1 })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: renamed, level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Rental Tracker" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`^${renamed}`) })).toBeVisible();
});

test("C1: delete a collection with its listings; it leaves the home page", async ({ page }) => {
  const name = await createCollection(page);
  await addListing(page, { address: "1 Gone St" });
  await closeDetails(page);
  await openFieldSettings(page);
  page.once("dialog", (d) => {
    expect(d.message()).toContain("Its listing");
    void d.accept();
  });
  await page.getByRole("button", { name: `Delete ${name}` }).click();
  await expect(page.getByRole("heading", { name: "Collections", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveCount(0);
});

test("UI19: the collection header: its name, then Add listing and Manage fields and labels, and Back to home on desktop", async ({
  page,
  isMobile,
}) => {
  const name = await createCollection(page);
  const title = page.getByRole("heading", { level: 1, name });
  const add = page.getByRole("link", { name: isMobile ? "+ Add" : "+ Add listing", exact: true });
  const manage = page.getByRole("link", { name: isMobile ? "Fields & labels" : "Manage fields and labels" });
  const box = async (l: typeof add) => (await l.boundingBox())!;
  const [t, a, m] = [await box(title), await box(add), await box(manage)];
  // One row, in that order, the buttons right beside the name.
  for (const b of [a, m]) expect(Math.abs(b.y + b.height / 2 - (t.y + t.height / 2))).toBeLessThan(4);
  expect(a.x).toBeGreaterThan(t.x + t.width);
  expect(m.x).toBeGreaterThan(a.x + a.width);
  if (!isMobile) expect(a.x - (t.x + t.width)).toBeLessThan(40);

  const back = page.getByRole("link", { name: "Back to home" });
  if (isMobile) {
    // The phone keeps the row short; the app title above still goes home.
    await expect(back).toBeHidden();
    return;
  }
  await manage.click();
  await expect(page.getByRole("heading", { name: "Collection settings" })).toBeVisible();
  await page.goBack();
  await back.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
});

test("UI20: on desktop, search and filters sit inset 7.5% of the window from each side", async ({ page, isMobile }) => {
  test.skip(isMobile, "A phone keeps the full width");
  await createCollection(page);
  await addListing(page, { address: uniqueName("1 Inset St") });
  await closeDetails(page);
  const width = page.viewportSize()!.width;
  const search = (await visible(page.getByRole("searchbox", { name: "Search listings" })).boundingBox())!;
  expect(Math.abs(search.x - width * 0.075)).toBeLessThan(2);

  await page.getByRole("button", { name: /^Filters/ }).click();
  const show = (await page.getByRole("region", { name: "Filters" }).getByText("Show", { exact: true }).boundingBox())!;
  expect(Math.abs(show.x - search.x)).toBeLessThan(2);
});

test("UI23: a dropdown's arrow sits inside the box, clear of its right edge", async ({ page }) => {
  await createCollection(page);
  await openFieldSettings(page);
  const type = visible(page.getByLabel("Type"));
  expect(await dropdownArrowInset(page, type)).toBeGreaterThanOrEqual(12);
});
