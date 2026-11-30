import {
  addListing,
  closeDetails,
  createCollection,
  details,
  expect,
  expectImageLoaded,
  fillListingForm,
  listRow,
  pasteImage,
  PHOTO_FIXTURE,
  showList,
  test,
  visible,
} from "./helpers";

test("L5: upload a photo from the details; it shows there and as a thumbnail in the list", async ({ page }) => {
  await createCollection(page);
  const panel = await addListing(page, { address: "123 Main St" });
  await expect(panel.getByText(/No photo yet/)).toBeVisible();

  await panel.getByLabel("Upload photo").setInputFiles(PHOTO_FIXTURE);
  await expectImageLoaded(panel.getByRole("img", { name: "Photo of 123 Main St" }));

  // It's compressed in the browser before upload.
  const src = await panel.getByRole("img", { name: "Photo of 123 Main St" }).getAttribute("src");
  const served = await page.request.get(src!);
  expect(served.headers()["content-type"]).toBe("image/webp");

  await closeDetails(page);
  await showList(page);
  await expectImageLoaded(listRow(page, "123 Main St").getByRole("img", { name: "Photo of 123 Main St" }));

  // Still there after a reload: it was saved, not just shown. (The reload reopens the listing
  // named in the URL, which covers the list on a phone.)
  await page.reload();
  await closeDetails(page);
  await showList(page);
  await expectImageLoaded(listRow(page, "123 Main St").getByRole("img", { name: "Photo of 123 Main St" }));
});

test("L5: paste a copied image into the new-listing form; it's saved with the listing", async ({ page }) => {
  await createCollection(page);
  await page.getByRole("link", { name: "Add your first listing" }).click();
  await fillListingForm(page, { address: "9 Oak Ave" });
  await pasteImage(page);
  await expectImageLoaded(visible(page.getByRole("img", { name: "Photo of the new listing" })));

  await page.getByRole("button", { name: "Add listing" }).click();
  await expectImageLoaded(details(page, "9 Oak Ave").getByRole("img", { name: "Photo of 9 Oak Ave" }));
});

test("L5: replace and remove a listing's photo", async ({ page }) => {
  await createCollection(page);
  const panel = await addListing(page, { address: "123 Main St" });
  await panel.getByLabel("Upload photo").setInputFiles(PHOTO_FIXTURE);
  const img = panel.getByRole("img", { name: "Photo of 123 Main St" });
  await expectImageLoaded(img);
  const first = await img.getAttribute("src");

  // Pasting over an existing photo replaces it (a new version, so a new URL).
  await page.waitForTimeout(1100); // photo versions have one-second resolution
  await pasteImage(page);
  await expect(img).not.toHaveAttribute("src", first!);
  await expectImageLoaded(img);

  await panel.getByRole("button", { name: "Remove photo" }).click();
  await expect(panel.getByText(/No photo yet/)).toBeVisible();
  await expect(panel.getByRole("img", { name: "Photo of 123 Main St" })).toHaveCount(0);
  await closeDetails(page);
  await showList(page);
  await expect(listRow(page, "123 Main St").getByRole("img")).toHaveCount(0);
});
