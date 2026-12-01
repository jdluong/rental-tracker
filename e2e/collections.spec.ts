import { addListing, closeDetails, createCollection, expect, openFieldSettings, test, uniqueName, visible } from "./helpers";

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

test("C1: delete a collection with its listings; it leaves the home page", async ({ page }) => {
  const name = await createCollection(page);
  await addListing(page, { address: "1 Gone St" });
  await closeDetails(page);
  await openFieldSettings(page);
  page.once("dialog", (d) => {
    expect(d.message()).toContain("Its listing");
    void d.accept();
  });
  await page.getByRole("button", { name: "Delete this collection" }).click();
  await expect(page.getByRole("heading", { name: "Collections", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveCount(0);
});
