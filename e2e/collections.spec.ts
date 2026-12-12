import type { Page } from "@playwright/test";
import {
  addField,
  addLabel,
  addListing,
  backToCollection,
  closeDetails,
  createCollection,
  details,
  expect,
  fillListingForm,
  listRow,
  openFieldSettings,
  openListing,
  showList,
  test,
  uniqueName,
  visible,
} from "./helpers";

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

/** The value shown for a field (or built-in fact) in the open details. */
const detailValue = (page: Page, name: string) => details(page).getByRole("group", { name }).getByRole("definition");

/** A collection with a Parking field, a Toured label and one listing using both, with a note. */
async function seedCollection(page: Page, address: string) {
  const name = await createCollection(page);
  await openFieldSettings(page);
  await addField(page, "Parking", "Choice (one)", "street, garage");
  await addLabel(page, "Toured", "Green");
  await backToCollection(page, name);
  await addListing(page, { address, link: "zillow.com/homedetails/42", fields: { Parking: "garage" }, labels: ["Toured"], notes: "Great light" });
  return name;
}

async function expectCopiedListing(page: Page) {
  await expect(detailValue(page, "Parking")).toHaveText("garage");
  await expect(details(page).getByRole("button", { name: "Toured" })).toHaveAttribute("aria-pressed", "true");
  await expect(details(page).getByText("Great light")).toBeVisible();
}

test("C3: duplicate a collection; the copy has its fields, labels and listings, and stays independent", async ({ page }) => {
  const address = uniqueName("1 Copy St");
  const name = await seedCollection(page, address);
  await closeDetails(page);
  await openFieldSettings(page);
  const nameInput = visible(page.getByLabel("Name of the copy"));
  await expect(nameInput).toHaveValue(`${name} copy`);
  await page.getByRole("button", { name: "Duplicate", exact: true }).click();

  // Opens the new collection.
  await expect(page.getByRole("heading", { name: `${name} copy`, level: 1 })).toBeVisible();
  await showList(page);
  await openListing(page, address);
  await expectCopiedListing(page);

  // Editing the copy's listing leaves the original's alone.
  await details(page).getByRole("link", { name: "Edit" }).click();
  await fillListingForm(page, { notes: "Edited in the copy", fields: { Parking: "street" } });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(detailValue(page, "Parking")).toHaveText("street");

  await closeDetails(page);
  await page.getByRole("link", { name: "Rental Tracker" }).click();
  await page.getByRole("link", { name: new RegExp(`^${name}\\b(?! copy)`) }).click();
  await showList(page);
  await openListing(page, address);
  await expectCopiedListing(page);

  // Deleting the original leaves the copy intact.
  await closeDetails(page);
  await openFieldSettings(page);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: `Delete ${name}`, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Collections", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: new RegExp(`^${name} copy`) }).click();
  await showList(page);
  await openListing(page, address);
  await expect(details(page).getByText("Edited in the copy")).toBeVisible();
});

test("C4: copy a listing to another collection, after a warning that it's already there", async ({ page }) => {
  const address = uniqueName("2 Copy St");
  const target = await createCollection(page);
  // The same place, already in the target under another link.
  await addListing(page, { address, link: "https://other.example/1" });
  await seedCollection(page, address);

  const panel = details(page);
  await panel.getByRole("button", { name: "Copy to…" }).click();
  const form = panel.getByRole("form", { name: "Copy to another collection" });
  await form.getByLabel("Collection").selectOption({ label: target });
  await form.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(form.getByRole("alert")).toHaveText(`${target} already has ${address}, at the same address and unit. Copy it anyway?`);
  await form.getByRole("button", { name: "Copy anyway" }).click();

  const notice = page.getByRole("status").filter({ hasText: `Copied ${address} to ${target}.` });
  await expect(notice).toBeVisible();
  // The original stays where it was.
  await expect(details(page, address)).toBeVisible();
  await closeDetails(page);
  await showList(page);
  await expect(visible(listRow(page, address))).toHaveCount(1);

  await notice.getByRole("link", { name: `Open in ${target}` }).click();
  await expect(page.getByRole("heading", { name: target, level: 1 })).toBeVisible();
  // The target gained the field and label, and the copy kept their values.
  await expectCopiedListing(page);
  await closeDetails(page);
  await showList(page);
  await expect(visible(listRow(page, address))).toHaveCount(2);
});

test("C4: move a listing to a collection created from the picker", async ({ page }) => {
  const address = uniqueName("3 Move St");
  const source = await seedCollection(page, address);
  const target = uniqueName("Moved here");

  const panel = details(page);
  await panel.getByRole("button", { name: "Move to…" }).click();
  const form = panel.getByRole("form", { name: "Move to another collection" });
  await form.getByLabel("Collection").selectOption({ label: "New collection…" });
  await form.getByLabel("New collection name").fill(target);
  await form.getByRole("button", { name: "Move", exact: true }).click();

  // Gone from the source; the notice links to its new place.
  const notice = page.getByRole("status").filter({ hasText: `Moved ${address} to ${target}.` });
  await expect(notice).toBeVisible();
  await expect(details(page)).toBeHidden();
  await showList(page);
  await expect(page.getByText("No listings yet")).toBeVisible();

  await notice.getByRole("link", { name: `Open in ${target}` }).click();
  await expect(page.getByRole("heading", { name: target, level: 1 })).toBeVisible();
  await expectCopiedListing(page);

  await closeDetails(page);
  await page.getByRole("link", { name: "Rental Tracker" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`^${source}`) })).toContainText("0 listings");
  await expect(page.getByRole("link", { name: new RegExp(`^${target}`) })).toContainText("1 listing");
});
