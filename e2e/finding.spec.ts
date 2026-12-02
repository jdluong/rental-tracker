import {
  addListing,
  closeDetails,
  createCollection,
  expect,
  listRows,
  mapPin,
  mapPins,
  showList,
  showMap,
  showSearch,
  test,
  uniqueName,
  visible,
} from "./helpers";
import type { Page } from "@playwright/test";

/** A collection with three pinned listings: rents 2,000 / 3,000 / 4,000, one favorite. */
async function threeListings(page: Page) {
  await createCollection(page);
  for (const [address, price, notes] of [
    ["1 Low St", "2000", "Quiet street"],
    ["2 Mid St", "3000", "Near the park"],
    ["3 High St", "4000", "Roof deck"],
  ]) {
    await addListing(page, { address, price, notes, pin: true });
    await closeDetails(page);
  }
  await showList(page);
  await page.getByRole("list", { name: "Listings" }).getByRole("button", { name: "Favorite 2 Mid St" }).click();
  await expect(listRows(page)).toHaveCount(3);
}

const search = (page: Page) => page.getByRole("searchbox", { name: "Search listings" });
const rowTitles = (page: Page) => listRows(page).filter({ hasText: /\d \w+ St/ });

test("S1: filter by rent and favorites; the map shows only the matching listings", async ({ page }) => {
  await threeListings(page);
  await page.getByRole("button", { name: /^Filters/ }).click();
  const panel = page.getByRole("region", { name: "Filters" });
  await panel.getByRole("group", { name: "Rent ($)" }).getByLabel("Max").fill("3500");
  await expect(rowTitles(page)).toHaveCount(2);
  await expect(page.getByRole("status")).toHaveText("Showing 2 of 3 listings");

  await showMap(page);
  await expect(mapPins(page)).toHaveCount(2);
  await expect(mapPin(page, "3 High St")).toHaveCount(0);

  await showSearch(page);
  await panel.getByLabel("Favorites only").check();
  await expect(mapPins(page)).toHaveCount(1);
  await expect(mapPin(page, "2 Mid St")).toBeVisible();
});

test("S1: sort by rent either way, remembered after a reload", async ({ page }) => {
  await threeListings(page);
  await page.getByLabel("Sort by").selectOption({ label: "Rent" });
  await expect(rowTitles(page)).toContainText(["1 Low St", "2 Mid St", "3 High St"]);
  await page.getByRole("button", { name: "Sort direction: Low to high" }).click();
  await expect(rowTitles(page)).toContainText(["3 High St", "2 Mid St", "1 Low St"]);

  await page.reload();
  // The URL still names the last listing opened, so its details reopen.
  await closeDetails(page);
  await showList(page);
  await expect(page.getByLabel("Sort by")).toHaveValue("price");
  await expect(rowTitles(page)).toContainText(["3 High St", "2 Mid St", "1 Low St"]);
});

test("S2: search notes and addresses; list and map follow; clearing brings everything back", async ({ page }) => {
  await threeListings(page);
  await search(page).fill("park");
  await expect(rowTitles(page)).toContainText(["2 Mid St"]);
  await expect(rowTitles(page)).toHaveCount(1);
  await showMap(page);
  await expect(mapPins(page)).toHaveCount(1);

  await showSearch(page);
  await search(page).fill("penthouse");
  await showList(page);
  await expect(page.getByText("No listings match.")).toBeVisible();
  await page.getByRole("list", { name: "Listings" }).getByRole("button", { name: "Clear search and filters" }).click();
  await expect(rowTitles(page)).toHaveCount(3);
  await expect(search(page)).toHaveValue("");
});

test("UI16: on a phone's Map tab, search and sort tuck away behind a search button", async ({ page, isMobile }) => {
  await createCollection(page);
  await addListing(page, { address: uniqueName("1 Tuck St"), pin: true });
  await closeDetails(page);
  const search = visible(page.getByRole("searchbox", { name: "Search listings" }));
  const toggle = page.getByRole("button", { name: /^Search and sort/ });
  await showMap(page);
  if (!isMobile) {
    // Desktop shows list and map together, with search and sort always there.
    await expect(search).toBeVisible();
    await expect(toggle).toBeHidden();
    return;
  }
  // The map gets the room: search and sort are tucked away.
  const mapTop = async () => (await page.getByTestId("map-pane").boundingBox())!.y;
  await expect(search).toHaveCount(0);
  const tucked = await mapTop();
  await toggle.click();
  await expect(search).toBeVisible();
  expect(await mapTop()).toBeGreaterThan(tucked + 40);
  // A search narrowing the pins shows on the button, even once tucked away again.
  await search.fill("zzz-nothing");
  await toggle.click();
  await expect(search).toHaveCount(0);
  await expect(toggle).toHaveAccessibleName("Search and sort, filtered");
  // The List tab always shows them.
  await showList(page);
  await expect(search).toBeVisible();
});
