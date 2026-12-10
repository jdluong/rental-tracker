import type { Page } from "@playwright/test";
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
  openListing,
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
  for (const text of ["$3,250/mo", "1 bd · 1.5 ba · 720 sq ft", "Condo", "Corner unit, south-facing."])
    await expect(panel).toContainText(text);
  await expect(panel.getByRole("group", { name: "Available" })).toContainText("Feb 1, 2027");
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
  await openListing(page, "2 Rented St");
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
  await details(page).getByRole("button", { name: "Delete 2 Gone St" }).click();
  await expect(details(page, "2 Gone St")).toBeVisible();

  page.once("dialog", (d) => d.accept());
  await details(page).getByRole("button", { name: "Delete 2 Gone St" }).click();
  await expect(details(page)).toBeHidden();
  await showList(page);
  await expect(listRows(page)).toHaveText([/^1 Kept St/]);

  await page.reload();
  await showList(page);
  await expect(listRows(page)).toHaveText([/^1 Kept St/]);
  await page.getByRole("link", { name: "Rental Tracker" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`^${name}`) })).toContainText("1 listing");
});

// X1: the app talks to a stand-in for the Anthropic API (e2e/fake-anthropic.ts), never the real model.
// Laid out like a whole page's text: menus and buttons around the listing's own description.
const LISTING_TEXT = `Sign in
1 of 15
Map
Address: 500 Oak St, Oakland, CA
Sunny 2 bed, 1 bath with 900 sq ft. $2,450/mo. Available 2027-01-15
Description: Bright corner unit with a view of the lake.
Parking: valet
Pets: cats
Contact agent`;
const DESCRIPTION = "Bright corner unit with a view of the lake.";

async function fillFromText(page: Page, text: string) {
  await visible(page.getByRole("button", { name: "Fill from text" })).click();
  await visible(page.getByLabel("Listing text")).fill(text);
  await visible(page.getByRole("button", { name: "Fill", exact: true })).click();
}

const input = (page: Page, label: string | RegExp) =>
  visible(page.getByLabel(label, typeof label === "string" ? { exact: true } : undefined));

test("X1: fill a new listing from pasted text, check it, then save", async ({ page }) => {
  const name = await createCollection(page);
  await openFieldSettings(page);
  await addField(page, "Parking", "Choice (one)", "none, street, garage");
  await addField(page, "In-unit laundry", "Yes / no");
  await addField(page, "Pets", "Choice (several)", "cats, dogs");
  await backToCollection(page, name);
  await page.getByRole("link", { name: "Add your first listing" }).click();
  await fillFromText(page, LISTING_TEXT);

  await expect(visible(page.getByRole("status"))).toContainText("from the text. Check them, then save.");
  await expect(input(page, /^Address/)).toHaveValue("500 Oak St, Oakland, CA");
  await expect(input(page, /^Address/)).toHaveAccessibleDescription("From text");
  await expect(input(page, "Rent / month ($)")).toHaveValue("2450");
  await expect(input(page, "Bedrooms")).toHaveValue("2");
  await expect(input(page, "Bedrooms")).toHaveAccessibleDescription("From text");
  await expect(input(page, "Sq ft")).toHaveValue("900");
  await expect(input(page, "Available")).toHaveValue("2027-01-15");
  // Only the listing's own description, not the whole page.
  await expect(input(page, "Description")).toHaveValue(DESCRIPTION);
  await expect(visible(page.getByRole("group", { name: "Pets" })).getByRole("checkbox", { name: "cats" })).toBeChecked();
  // "valet" isn't one of Parking's options, and laundry isn't mentioned: both stay empty.
  await expect(input(page, "Parking")).toHaveValue("");
  await expect(input(page, "In-unit laundry")).toHaveValue("");
  await expect(input(page, "In-unit laundry")).not.toHaveAccessibleDescription("From text");

  // Editing a filled field drops its mark; nothing was saved yet.
  await input(page, "Bedrooms").fill("3");
  await expect(input(page, "Bedrooms")).not.toHaveAccessibleDescription("From text");
  await fillListingForm(page, { pin: true });
  await page.getByRole("button", { name: "Add listing" }).click();

  const panel = details(page, "500 Oak St, Oakland, CA");
  await expect(panel).toContainText("$2,450/mo");
  await expect(panel).toContainText("3 bd · 1 ba · 900 sq ft");
  await expect(panel.getByRole("group", { name: "Pets" }).getByRole("definition")).toHaveText("cats");
});

test("X1: filling while editing only fills empty fields", async ({ page }) => {
  await createCollection(page);
  await addListing(page, { address: "9 Pine St", price: "2600", description: "My notes on it." });
  await details(page).getByRole("link", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit 9 Pine St" })).toBeVisible();
  await fillFromText(page, LISTING_TEXT);

  await expect(input(page, "Bedrooms")).toHaveValue("2");
  await expect(input(page, /^Address/)).toHaveValue("9 Pine St");
  await expect(input(page, "Rent / month ($)")).toHaveValue("2600");
  await expect(input(page, "Rent / month ($)")).not.toHaveAccessibleDescription("From text");
  await expect(input(page, "Description")).toHaveValue("My notes on it.");
  await page.getByRole("button", { name: "Save changes" }).click();

  const panel = details(page, "9 Pine St");
  await expect(panel).toContainText("$2,600/mo");
  await expect(panel).toContainText("2 bd · 1 ba · 900 sq ft");
});

test("X1: a failed model call shows an error and leaves the form unchanged", async ({ page }) => {
  await createCollection(page);
  await page.getByRole("link", { name: "Add your first listing" }).click();
  await fillFromText(page, "2 bed for $2,000. model error");

  await expect(page.locator("form").getByRole("alert")).toContainText("The model couldn't be reached");
  await expect(input(page, "Bedrooms")).toHaveValue("");
  await expect(input(page, "Rent / month ($)")).toHaveValue("");
  await expect(input(page, "Description")).toHaveValue("");
});

test("X4: Paste & fill reads the clipboard and fills the form in one tap", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL });
  await createCollection(page);
  await page.getByRole("link", { name: "Add your first listing" }).click();
  await expect(visible(page.getByRole("button", { name: "Paste & fill" }))).toBeEnabled();
  await page.evaluate((text) => navigator.clipboard.writeText(text), LISTING_TEXT);
  await visible(page.getByRole("button", { name: "Paste & fill" })).click();

  await expect(visible(page.getByRole("status"))).toContainText("from the text. Check them, then save.");
  await expect(input(page, "Rent / month ($)")).toHaveValue("2450");
  await expect(input(page, "Bedrooms")).toHaveValue("2");
  await expect(input(page, "Bedrooms")).toHaveAccessibleDescription("From text");
  await expect(input(page, "Description")).toHaveValue(DESCRIPTION);
});

test("X4: Paste & fill opens the text box to paste by hand when the clipboard can't be read", async ({ page }) => {
  // No clipboard permission: reading it is refused.
  await createCollection(page);
  await page.getByRole("link", { name: "Add your first listing" }).click();
  await visible(page.getByRole("button", { name: "Paste & fill" })).click();

  const box = input(page, "Listing text");
  await expect(box).toBeFocused();
  await expect(box).toHaveAccessibleDescription(/Couldn't read the clipboard/);
  await box.fill(LISTING_TEXT);
  await visible(page.getByRole("button", { name: "Fill", exact: true })).click();
  await expect(input(page, "Bedrooms")).toHaveValue("2");
});

test("L1: on a phone the add form fits the screen's width and its scroll stays in the page", async ({ page, isMobile }) => {
  test.skip(!isMobile, "about the phone's narrow screen");
  // iOS Safari gives date inputs a minimum width wider than a half-width column. Chromium doesn't,
  // so add a stand-in as a browser default would be: lowest precedence, which the app's own styles
  // must override.
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = ':where(input[type="date"]) { min-width: 260px; }';
      document.head.prepend(style);
    });
  });
  await createCollection(page);
  await openFieldSettings(page);
  await addField(page, "Tour date", "Date");
  await page.goto(page.url().replace(/\/settings$/, "/new"));
  await expect(page.getByRole("heading", { name: /^Add listing/ })).toBeVisible();

  const width = page.viewportSize()!.width;
  for (const name of ["Available", "Tour date", "Rent / month ($)", "Bedrooms", "Link", "Description"]) {
    const box = (await input(page, name).boundingBox())!;
    expect(box.x + box.width, `${name} sticks out past the screen's right edge`).toBeLessThanOrEqual(width);
  }
  // Nothing to scroll sideways.
  const main = page.getByRole("main");
  expect(await main.evaluate((m) => m.scrollWidth - m.clientWidth)).toBe(0);
  // Reaching the end of the form doesn't carry on to the page (Safari would bounce it, sliding the
  // Add listing bar up over blank space).
  expect(await main.evaluate((m) => getComputedStyle(m).overscrollBehaviorY)).toBe("contain");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY)).toBe("none");
});
