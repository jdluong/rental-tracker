import { expect, test, type Locator, type Page } from "@playwright/test";

// Covers spec P0 #1–3 and #6: collections, custom fields, adding listings by hand, the list view,
// and opening a listing's details. Map steps (#4–5) return once a Google Maps key is configured.

// Next.js keeps visited pages mounted but hidden, and getByLabel also matches hidden inputs.
const visible = (l: Locator) => l.filter({ visible: true });

async function createCollection(page: Page, name: string) {
  await page.goto("/");
  await visible(page.getByLabel("New collection")).fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

async function addField(page: Page, name: string, type: string, options?: string) {
  const form = page.getByRole("form", { name: "Add field" });
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Type").selectOption({ label: type });
  if (options) await form.getByLabel("Options").fill(options);
  await form.getByRole("button", { name: "Add field" }).click();
  await expect(page.getByTestId("field-list").getByText(name, { exact: true })).toBeVisible();
  await expect(form.getByLabel("Name")).toHaveValue("");
}

async function addListing(
  page: Page,
  l: { address: string; price: string; beds: string; parking?: string; laundry?: string; notes?: string },
) {
  await page.getByRole("link", { name: /Add (your first )?listing/ }).first().click();
  await visible(page.getByLabel(/^Address/)).fill(l.address);
  await visible(page.getByLabel("Rent / month ($)", { exact: true })).fill(l.price);
  await visible(page.getByLabel("Bedrooms", { exact: true })).fill(l.beds);
  if (l.parking) await visible(page.getByLabel("Parking", { exact: true })).selectOption(l.parking);
  if (l.laundry) await visible(page.getByLabel("In-unit laundry", { exact: true })).selectOption(l.laundry);
  if (l.notes) await visible(page.getByLabel("Notes", { exact: true })).fill(l.notes);
  await page.getByRole("button", { name: "Add listing" }).click();
  await expect(page.getByTestId("listing-detail")).toBeVisible();
}

test("add listings with custom fields, see them in the list, open and edit details", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  const name = `SF search ${Date.now()}`;
  await createCollection(page, name);

  // P0 #2: configure the collection's own fields.
  await page.getByRole("link", { name: "Fields" }).click();
  await addField(page, "Parking", "Choice (one)", "none, street, garage");
  await addField(page, "In-unit laundry", "Yes / no");
  await page.getByRole("link", { name: `← Back to ${name}` }).click();

  // P0 #1: add listings by hand. Saving opens the new listing's details.
  await addListing(page, {
    address: "123 Main St",
    price: "2400",
    beds: "1",
    parking: "garage",
    laundry: "yes",
    notes: "Great light",
  });
  const detail = page.getByTestId("listing-detail");
  await expect(detail.getByRole("heading", { name: "123 Main St" })).toBeVisible();
  await expect(detail).toContainText("$2,400/mo");
  await expect(detail).toContainText("garage");
  await expect(detail).toContainText("Great light");
  await detail.getByRole("button", { name: "Close details" }).click();

  await addListing(page, { address: "9 Oak Ave", price: "3100", beds: "2", parking: "street" });
  await page.getByTestId("listing-detail").getByRole("button", { name: "Close details" }).click();

  // P0 #3: the list shows both, newest first, with field values as chips.
  const rows = page.getByTestId("listing-list").locator("li");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("9 Oak Ave");
  await expect(rows.nth(1)).toContainText("123 Main St");
  await expect(rows.nth(1)).toContainText("In-unit laundry: Yes");

  // Opening a row shows its details and puts it in the URL.
  await rows.nth(1).getByRole("button").click();
  await expect(page.getByTestId("listing-detail").getByRole("heading", { name: "123 Main St" })).toBeVisible();
  await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");
  await expect(page).toHaveURL(/[?&]listing=/);

  // Edit from details: the change shows in the details and the list.
  await page.getByTestId("listing-detail").getByRole("link", { name: "Edit" }).click();
  await visible(page.getByLabel("Rent / month ($)", { exact: true })).fill("2250");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByTestId("listing-detail")).toContainText("$2,250/mo");
  await expect(rows.nth(1)).toContainText("$2,250/mo");

  expect(pageErrors).toEqual([]);
});

test("shows every error at once and keeps what was typed", async ({ page }) => {
  await createCollection(page, `Errors ${Date.now()}`);
  await page.getByRole("link", { name: "Add your first listing" }).click();
  await visible(page.getByLabel("Rent / month ($)", { exact: true })).fill("abc");
  await visible(page.getByLabel("Bedrooms", { exact: true })).fill("2");
  await page.getByRole("button", { name: "Add listing" }).click();
  const alert = page.locator("form").getByRole("alert");
  await expect(alert).toContainText("Address is required");
  await expect(alert).toContainText("Price must be a whole number");
  await expect(visible(page.getByLabel("Rent / month ($)", { exact: true }))).toHaveValue("abc");
  await expect(visible(page.getByLabel("Bedrooms", { exact: true }))).toHaveValue("2");
});

// P0 #4–5: the map. Address search needs a geocoder, so the test places the pin by tapping the map.
test("places a listing on the map and opens it from its pin", async ({ page, isMobile }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await createCollection(page, `Map ${Date.now()}`);

  await page.getByRole("link", { name: "Add your first listing" }).click();
  await visible(page.getByLabel(/^Address/)).fill("123 Main St");
  const picker = visible(page.getByTestId("location-picker"));
  await picker.locator(".leaflet-container").waitFor();
  const box = (await picker.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.4);
  await expect(page.getByText("Pin placed.")).toBeVisible();
  await visible(page.getByLabel("Rent / month ($)", { exact: true })).fill("2400");
  await page.getByRole("button", { name: "Add listing" }).click();
  await page.getByTestId("listing-detail").getByRole("button", { name: "Close details" }).click();

  if (isMobile) await page.getByRole("tab", { name: "Map" }).click();
  const map = page.getByTestId("map-pane");
  await expect(map.locator("[data-pin-id]")).toHaveCount(1);
  await map.getByText("$2.4k").click();
  const preview = page.getByTestId("preview-card");
  await expect(preview).toContainText("123 Main St");
  await preview.getByRole("button", { name: "Details" }).click();
  await expect(page.getByTestId("listing-detail").getByRole("heading", { name: "123 Main St" })).toBeVisible();

  expect(pageErrors).toEqual([]);
});
