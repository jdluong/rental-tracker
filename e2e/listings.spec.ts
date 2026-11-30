import {
  addField,
  addListing,
  backToCollection,
  closeDetails,
  createCollection,
  details,
  expect,
  fillListingForm,
  listRow,
  listRows,
  openFieldSettings,
  showList,
  test,
  visible,
} from "./helpers";

test("L1/L4: add a listing by hand with every built-in detail; its title links to its page", async ({ page }) => {
  await createCollection(page);
  const panel = await addListing(page, {
    address: "1450 Valencia St, San Francisco, CA",
    unit: "3",
    title: "Sunny Mission 1BR",
    price: "3250",
    beds: "1",
    baths: "1.5",
    sqft: "720",
    type: "Condo",
    available: "2027-02-01",
    link: "zillow.com/homedetails/1",
    description: "Corner unit, south-facing.",
  });

  await expect(panel.getByRole("heading", { name: "Sunny Mission 1BR" })).toBeVisible();
  await expect(panel).toContainText("1450 Valencia St, San Francisco, CA · Unit 3");
  for (const text of ["$3,250/mo", "1 bd · 1.5 ba · 720 sq ft", "Condo", "Available Feb 1, 2027", "Corner unit, south-facing."])
    await expect(panel).toContainText(text);
  // L4: the title links to the listing's page.
  await expect(panel.getByRole("heading", { level: 2 }).getByRole("link", { name: "Sunny Mission 1BR" })).toHaveAttribute(
    "href",
    "https://zillow.com/homedetails/1",
  );

  await closeDetails(page);
  await showList(page);
  await expect(listRow(page, "Sunny Mission 1BR")).toContainText("$3,250/mo");
});

test("L1: shows every error at once and keeps what was typed", async ({ page }) => {
  await createCollection(page);
  await page.getByRole("link", { name: "Add your first listing" }).click();
  await fillListingForm(page, { price: "abc", beds: "2", available: "" });
  await page.getByRole("button", { name: "Add listing" }).click();

  const alert = page.locator("form").getByRole("alert");
  await expect(alert).toContainText("Address is required");
  await expect(alert).toContainText("Price must be a whole number");
  await expect(visible(page.getByLabel("Rent / month ($)", { exact: true }))).toHaveValue("abc");
  await expect(visible(page.getByLabel("Bedrooms", { exact: true }))).toHaveValue("2");

  // Fixing the mistakes saves the listing.
  await fillListingForm(page, { address: "123 Main St", price: "2400" });
  await page.getByRole("button", { name: "Add listing" }).click();
  await expect(details(page, "123 Main St")).toContainText("$2,400/mo");
});

test("L2: edit a listing's details and field values; the list and details update", async ({ page }) => {
  const name = await createCollection(page);
  await openFieldSettings(page);
  await addField(page, "Parking", "Choice (one)", "none, street, garage");
  await addField(page, "Commute (min)", "Number");
  await backToCollection(page, name);
  await addListing(page, { address: "123 Main St", price: "2400", fields: { Parking: "street", "Commute (min)": "25" } });

  await details(page).getByRole("link", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit 123 Main St" })).toBeVisible();
  await fillListingForm(page, { price: "2250", fields: { Parking: "garage", "Commute (min)": "" } });
  await page.getByRole("button", { name: "Save changes" }).click();

  const panel = details(page, "123 Main St");
  await expect(panel).toContainText("$2,250/mo");
  await expect(panel.getByRole("group", { name: "Parking" }).getByRole("definition")).toHaveText("garage");
  await expect(panel.getByRole("group", { name: "Commute (min)" }).getByRole("definition")).toHaveText("—");

  await closeDetails(page);
  await showList(page);
  const row = listRow(page, "123 Main St");
  await expect(row).toContainText("$2,250/mo");
  await expect(row).toContainText("garage");
  await expect(row).not.toContainText("Commute");
});

test("L2: cancelling an edit changes nothing", async ({ page }) => {
  await createCollection(page);
  await addListing(page, { address: "123 Main St", price: "2400" });
  await details(page).getByRole("link", { name: "Edit" }).click();
  await fillListingForm(page, { price: "9999" });
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(details(page, "123 Main St")).toContainText("$2,400/mo");
});

test("L3: notes are saved with the listing and can be edited", async ({ page }) => {
  await createCollection(page);
  const panel = await addListing(page, { address: "123 Main St", notes: "Ask about the parking permit." });
  await expect(panel.getByRole("heading", { name: "Notes" })).toBeVisible();
  await expect(panel).toContainText("Ask about the parking permit.");

  await panel.getByRole("link", { name: "Edit" }).click();
  await fillListingForm(page, { notes: "Permit included." });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(details(page, "123 Main St")).toContainText("Permit included.");
  await expect(details(page, "123 Main St")).not.toContainText("Ask about the parking permit.");
});

test("L6: mark a listing as no longer available, then available again", async ({ page }) => {
  await createCollection(page);
  await addListing(page, { address: "1 Open St" });
  await closeDetails(page);
  await addListing(page, { address: "2 Rented St" });
  // Newest first, until it's marked unavailable.
  await details(page).getByRole("button", { name: "Mark as no longer available" }).click();
  await expect(details(page, "2 Rented St")).toContainText("No longer available");
  await closeDetails(page);

  await showList(page);
  await expect(listRows(page)).toHaveText([/^1 Open St/, /^2 Rented St/]);
  await expect(listRow(page, "2 Rented St")).toContainText("No longer available");

  // It still opens like any listing, and can be marked available again.
  await listRow(page, "2 Rented St").getByRole("button").click();
  await details(page).getByRole("button", { name: "Mark as available again" }).click();
  await expect(details(page, "2 Rented St")).not.toContainText("No longer available");
  await closeDetails(page);
  await showList(page);
  await expect(listRows(page)).toHaveText([/^2 Rented St/, /^1 Open St/]);
});

test("L2: delete a listing after confirming; it disappears from the list and the count", async ({ page }) => {
  const name = await createCollection(page);
  await addListing(page, { address: "1 Kept St" });
  await closeDetails(page);
  await addListing(page, { address: "2 Gone St" });

  page.once("dialog", (d) => d.dismiss());
  await details(page).getByRole("button", { name: "Delete listing" }).click();
  await expect(details(page, "2 Gone St")).toBeVisible();

  page.once("dialog", (d) => d.accept());
  await details(page).getByRole("button", { name: "Delete listing" }).click();
  await expect(details(page)).toBeHidden();
  await showList(page);
  await expect(listRows(page)).toHaveText([/^1 Kept St/]);

  await page.reload();
  await showList(page);
  await expect(listRows(page)).toHaveText([/^1 Kept St/]);
  await page.getByRole("link", { name: "Rental Tracker" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`^${name}`) })).toContainText("1 listing");
});
