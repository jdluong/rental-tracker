// X4: add a listing from Safari's share sheet. The Shortcut opens /new?url=<listing URL>.
import type { Page } from "@playwright/test";
import { createCollection, details, expect, fillListingForm, test, uniqueName, visible } from "./helpers";

const LISTING_URL = "https://www.example.com/homedetails/500-Oak-St/12345?utm=share&x=1";
const shareHref = (url = LISTING_URL) => `/new?url=${encodeURIComponent(url)}`;

const picker = (page: Page) => visible(page.getByRole("combobox", { name: "Collection" }));
const link = (page: Page) => visible(page.getByLabel("Link", { exact: true }));
const collectionId = (page: Page) => new URL(page.url()).pathname.split("/").at(-1)!;

/**
 * Waits until the open collection is remembered as this device's last one. The page writes that
 * once it's interactive, which can be just after its heading shows.
 */
async function remembered(page: Page, id = collectionId(page)) {
  await expect
    .poll(async () => (await page.context().cookies()).find((c) => c.name === "last_collection")?.value)
    .toBe(id);
  return id;
}

test("X4: /new?url=… opens the add form with Link filled, in the last-opened collection", async ({ page }) => {
  const first = await createCollection(page, uniqueName("Shared A"));
  const firstId = await remembered(page);
  await createCollection(page, uniqueName("Shared B"));
  await remembered(page);
  // Opening the first collection again makes it the last opened, though the second is newer.
  await page.goto(`/c/${firstId}`);
  await expect(page.getByRole("heading", { name: first, level: 1 })).toBeVisible();
  await remembered(page, firstId);

  await page.goto(shareHref());
  await expect(page.getByRole("heading", { name: "Add listing", level: 1 })).toBeVisible();
  await expect(picker(page)).toHaveValue(firstId);
  await expect(link(page)).toHaveValue(LISTING_URL);

  await fillListingForm(page, { address: "500 Oak St", price: "2450", pin: true });
  await visible(page.getByRole("button", { name: "Add listing" })).click();
  await expect(page.getByRole("heading", { name: first, level: 1 })).toBeVisible();
  await expect(
    details(page, "500 Oak St").getByRole("heading", { level: 2 }).getByRole("link", { name: "500 Oak St" }),
  ).toHaveAttribute("href", LISTING_URL);
});

test("X4: the collection picker switches the collection and keeps the link", async ({ page }) => {
  await createCollection(page, uniqueName("Shared A"));
  const firstId = await remembered(page);
  await createCollection(page, uniqueName("Shared B"));
  const secondId = await remembered(page);

  await page.goto(shareHref());
  await expect(picker(page)).toHaveValue(secondId);
  await picker(page).selectOption(firstId);
  await expect(page).toHaveURL((u) => u.searchParams.get("collection") === firstId);
  await expect(picker(page)).toHaveValue(firstId);
  await expect(link(page)).toHaveValue(LISTING_URL);

  // The choice holds after a reload, and the last-opened collection is still the second.
  await page.reload();
  await expect(picker(page)).toHaveValue(firstId);
  await page.goto(shareHref());
  await expect(picker(page)).toHaveValue(secondId);
});

test("X4: with no collection yet, creating one goes on to add the shared listing", async ({ page }) => {
  // /new sends here when there are no collections.
  await page.goto(`/?add=${encodeURIComponent(LISTING_URL)}`);
  await expect(page.getByRole("status")).toContainText("Create a collection first");
  const name = uniqueName("First search");
  await visible(page.getByLabel("New collection", { exact: true })).fill(name);
  await page.getByRole("button", { name: "Create" }).click();

  await expect(page.getByRole("heading", { name: "Add listing", level: 1 })).toBeVisible();
  await expect(picker(page).getByRole("option", { selected: true })).toHaveText(name);
  await expect(link(page)).toHaveValue(LISTING_URL);
});

test("X4: when the Shortcut sends page text with the link, only the web address goes into Link", async ({ page }) => {
  await createCollection(page, uniqueName("Shared"));
  await remembered(page);

  await page.goto(shareHref(`${LISTING_URL}\nSign in\n1 of 15\nMap\nStreet View`));
  await expect(link(page)).toHaveValue(LISTING_URL);
  await expect(page.getByRole("status")).toContainText("only its web address went into Link");

  await page.goto(shareHref("Sign in\n1 of 15\nMap\nStreet View\nSpecial offer"));
  await expect(page.getByRole("heading", { name: "Add listing", level: 1 })).toBeVisible();
  await expect(link(page)).toHaveValue("");
  await expect(page.getByRole("status")).toContainText("wasn't a web address");
});
