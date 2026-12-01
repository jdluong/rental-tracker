import type { Page } from "@playwright/test";
import { addListing, closeDetails, createCollection, expect, showMap, test, uniqueName } from "./helpers";

// Place search runs against a local stand-in for Google (e2e/fake-places.ts): any query finds a
// place named after it and "<query> Annex"; a query with "nowhere" finds nothing.

const panel = (page: Page) => page.getByRole("region", { name: "Destinations" });
const saved = (page: Page) => panel(page).getByRole("list", { name: "Saved destinations" });

/** A collection with one listing on the map, with the map showing. */
async function collectionWithMap(page: Page) {
  await createCollection(page);
  await addListing(page, { address: uniqueName("1 Map St"), pin: true });
  await closeDetails(page);
  await showMap(page);
}

async function openDestinations(page: Page) {
  await page.getByRole("button", { name: "Destinations", exact: true }).click();
  await expect(panel(page)).toBeVisible();
}

async function addDestination(page: Page, name: string) {
  await panel(page).getByRole("button", { name: "+ Add destination" }).click();
  await panel(page).getByRole("searchbox", { name: "Search places" }).fill(name);
  const result = panel(page)
    .getByRole("list", { name: "Search results" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
  await result.getByRole("button", { name: "Add" }).click();
  await expect(saved(page).getByText(name, { exact: true })).toBeVisible();
}

test("D10/D11/D4: open the panel from the map, find a place and add it", async ({ page }) => {
  await collectionWithMap(page);
  await openDestinations(page);

  await panel(page).getByRole("button", { name: "+ Add destination" }).click();
  const search = panel(page).getByRole("searchbox", { name: "Search places" });
  await expect(search).toBeFocused();

  const name = uniqueName("Grocer");
  await search.fill(name);
  const results = panel(page).getByRole("list", { name: "Search results" });
  await expect(results.getByText(name, { exact: true })).toBeVisible();
  await expect(results.getByText(`${name} Annex`, { exact: true })).toBeVisible();
  const row = results.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
  await expect(row).toContainText("Grocery store");
  await row.getByRole("button", { name: "Add" }).click();

  // Adding leaves add mode and the place is in the list, with its address.
  await expect(search).toBeHidden();
  await expect(panel(page).getByRole("button", { name: "+ Add destination" })).toBeFocused();
  const entry = saved(page).getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
  await expect(entry).toContainText("10 Example St, Testville, CA");

  // Close and reopen: still there.
  await panel(page).getByRole("button", { name: "Close destinations" }).click();
  await expect(panel(page)).toBeHidden();
  await page.reload();
  // The URL still names the selected listing, so its details reopen.
  await closeDetails(page);
  await showMap(page);
  await openDestinations(page);
  await expect(saved(page).getByText(name, { exact: true })).toBeVisible();
});

test("D11: add mode greys out the list until Cancel, and says when nothing is found", async ({ page }) => {
  await collectionWithMap(page);
  await openDestinations(page);
  const name = uniqueName("Park");
  await addDestination(page, name);

  await panel(page).getByRole("button", { name: "+ Add destination" }).click();
  await expect(panel(page).getByRole("button", { name: `Rename ${name}` })).toBeHidden();
  await panel(page).getByRole("searchbox", { name: "Search places" }).fill("nowhere at all");
  await expect(panel(page).getByText("No places found for “nowhere at all”.")).toBeVisible();

  // A place already saved is marked rather than offered again.
  await panel(page).getByRole("searchbox", { name: "Search places" }).fill(name);
  const again = panel(page)
    .getByRole("list", { name: "Search results" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
  await expect(again).toContainText("Saved");
  await expect(again.getByRole("button", { name: "Add" })).toHaveCount(0);

  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(panel(page).getByRole("searchbox", { name: "Search places" })).toBeHidden();
  await expect(panel(page).getByRole("button", { name: `Rename ${name}` })).toBeVisible();
});

test("D1/D10: destinations are shared by every collection, and can be renamed and deleted", async ({ page }) => {
  await collectionWithMap(page);
  await openDestinations(page);
  const name = uniqueName("Office");
  await addDestination(page, name);

  // Another collection sees the same list.
  await collectionWithMap(page);
  await openDestinations(page);
  await expect(saved(page).getByText(name, { exact: true })).toBeVisible();

  const renamed = uniqueName("Work");
  await panel(page).getByRole("button", { name: `Rename ${name}` }).click();
  await panel(page).getByRole("textbox", { name: `New name for ${name}` }).fill(renamed);
  await panel(page).getByRole("button", { name: "Save" }).click();
  await expect(saved(page).getByText(renamed, { exact: true })).toBeVisible();
  await expect(saved(page).getByText(name, { exact: true })).toBeHidden();

  page.once("dialog", (d) => void d.accept());
  await panel(page).getByRole("button", { name: `Delete ${renamed}` }).click();
  await expect(saved(page).getByText(renamed, { exact: true })).toBeHidden();
  await page.reload();
  // The URL still names the selected listing, so its details reopen.
  await closeDetails(page);
  await showMap(page);
  await openDestinations(page);
  await expect(panel(page).getByText(renamed, { exact: true })).toBeHidden();
});
