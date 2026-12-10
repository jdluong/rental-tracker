import {
  addListing,
  closeDetails,
  createCollection,
  details,
  expect,
  listRow,
  listRows,
  mapPin,
  mapPins,
  showList,
  showMap,
  test,
  uniqueName,
} from "./helpers";
import type { Page } from "@playwright/test";

const heart = (scope: ReturnType<Page["locator"]> | Page, title: string) =>
  scope.getByRole("button", { name: `Favorite ${title}` });

test("H1/H2: heart a listing from the list; it shows a heart everywhere and in the overall Favorites", async ({
  page,
}) => {
  const collection = await createCollection(page);
  const address = `${uniqueName("1 Heart St")}`;
  await addListing(page, { address, pin: true });
  await closeDetails(page);
  await showList(page);

  const rowHeart = heart(listRow(page, address), address);
  await expect(rowHeart).toHaveAttribute("aria-pressed", "false");
  await rowHeart.click();
  await expect(rowHeart).toHaveAttribute("aria-pressed", "true");
  await expect(rowHeart).toHaveText("♥");
  // Tapping the heart doesn't open the listing.
  await expect(details(page)).toBeHidden();

  await showMap(page);
  await expect(mapPin(page, address)).toContainText("♥");

  // Saved: still a favorite after a reload.
  await page.reload();
  // The URL still names the selected listing, so its details reopen.
  await closeDetails(page);
  await showList(page);
  await expect(heart(listRow(page, address), address)).toHaveAttribute("aria-pressed", "true");

  // The overall Favorites view lists it, and leads back to it in its collection.
  await page.goto("/");
  await page.getByRole("link", { name: /Favorites/ }).click();
  await expect(page.getByRole("heading", { name: "Favorites", level: 1 })).toBeVisible();
  const favorites = page.getByRole("list", { name: "Favorites" });
  const entry = favorites.getByRole("listitem").filter({ hasText: address });
  await expect(entry).toContainText(`Favorite in ${collection}`);
  await entry.getByRole("link", { name: address }).click();
  await expect(details(page, address)).toBeVisible();
});

test("H1: un-heart a listing from its details; it leaves the overall Favorites", async ({ page }) => {
  await createCollection(page);
  const kept = uniqueName("2 Kept St");
  const dropped = uniqueName("3 Dropped St");
  for (const address of [kept, dropped]) {
    await addListing(page, { address });
    await heart(details(page), address).click();
    await expect(heart(details(page), address)).toHaveAttribute("aria-pressed", "true");
    if (address === kept) await closeDetails(page);
  }

  await heart(details(page, dropped), dropped).click();
  await expect(heart(details(page), dropped)).toHaveAttribute("aria-pressed", "false");

  await page.goto("/favorites");
  const favorites = page.getByRole("list", { name: "Favorites" });
  await expect(favorites.getByRole("link", { name: kept })).toBeVisible();
  await expect(favorites.getByRole("link", { name: dropped })).toHaveCount(0);
});

test("H2: the All | ♥ tabs above the list show every listing or only favorites, in the list and on the map", async ({
  page,
}) => {
  await createCollection(page);
  const loved = uniqueName("1 Loved St");
  const plain = uniqueName("2 Plain St");
  await addListing(page, { address: loved, pin: true });
  await closeDetails(page);
  await addListing(page, { address: plain, pin: true });
  await closeDetails(page);
  await showList(page);
  await heart(listRow(page, loved), loved).click();
  await expect(heart(listRow(page, loved), loved)).toHaveAttribute("aria-pressed", "true");

  const tabs = page.getByRole("tablist", { name: "Show listings" });
  await expect(tabs.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
  await expect(listRows(page)).toHaveCount(2);

  await tabs.getByRole("tab", { name: "Favorites" }).click();
  await expect(tabs.getByRole("tab", { name: "Favorites" })).toHaveAttribute("aria-selected", "true");
  await expect(listRows(page)).toHaveCount(1);
  await expect(listRow(page, loved)).toBeVisible();
  await showMap(page);
  await expect(mapPins(page)).toHaveCount(1);
  await expect(mapPin(page, loved)).toBeVisible();

  // Remembered after a reload. The URL still names the selected listing, so its details reopen.
  await page.reload();
  await closeDetails(page);
  await showList(page);
  await expect(page.getByRole("tablist", { name: "Show listings" }).getByRole("tab", { name: "Favorites" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(listRows(page)).toHaveCount(1);

  await page.getByRole("tablist", { name: "Show listings" }).getByRole("tab", { name: "All" }).click();
  await expect(listRows(page)).toHaveCount(2);
  await showMap(page);
  await expect(mapPins(page)).toHaveCount(2);
});
