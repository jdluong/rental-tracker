import {
  addListing,
  closeDetails,
  createCollection,
  details,
  expect,
  listRow,
  mapPin,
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
