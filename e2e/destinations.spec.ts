import type { Locator, Page } from "@playwright/test";
import { addListing, closeDetails, createCollection, details, expect, showMap, test, uniqueName, visible } from "./helpers";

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

/** On a phone, expands the destinations sheet from its handle (UI15); desktop has none. */
async function expandSheet(page: Page) {
  const handle = panel(page).getByRole("button", { name: "Expand destinations" });
  if (await handle.isVisible()) await handle.click();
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
  await result.getByRole("button", { name: "Add", exact: true }).click();
  await expect(saved(page).getByText(name, { exact: true })).toBeVisible();
}

test("D10/D11/D4/D15: open the panel from the map, find a place and add it", async ({ page }) => {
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
  await row.getByRole("button", { name: "Add", exact: true }).click();

  // Adding leaves add mode and the place is in the list, with its address.
  await expect(search).toBeHidden();
  await expect(panel(page).getByRole("button", { name: "+ Add destination" })).toBeFocused();
  const entry = saved(page).getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
  await expect(entry).toContainText("10 Example St, Testville, CA");

  // D15: it links to that exact place in Google Maps (the stand-in's place id), in a new tab.
  const maps = entry.getByRole("link", { name: `Open ${name} in Google Maps` });
  await expect(maps).toHaveAttribute("target", "_blank");
  const href = new URL((await maps.getAttribute("href"))!);
  expect(href.hostname).toBe("www.google.com");
  expect(href.searchParams.get("query_place_id")).toBe(`fake-0-${name}`);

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

test("D11: the saved list stays usable in add mode; it says when nothing is found", async ({ page }) => {
  await collectionWithMap(page);
  await openDestinations(page);
  const name = uniqueName("Park");
  await addDestination(page, name);

  await panel(page).getByRole("button", { name: "+ Add destination" }).click();
  await expect(panel(page).getByRole("button", { name: `Rename ${name}` })).toBeEnabled();
  await panel(page).getByRole("searchbox", { name: "Search places" }).fill("nowhere at all");
  await expect(panel(page).getByText("No places found for “nowhere at all”.")).toBeVisible();

  // A place already saved is marked rather than offered again.
  await panel(page).getByRole("searchbox", { name: "Search places" }).fill(name);
  const again = panel(page)
    .getByRole("list", { name: "Search results" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
  await expect(again).toContainText("Saved");
  await expect(again.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);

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

/** An element's box once it has stopped moving (e.g. after the map's pan animation). */
async function settledBox(l: import("@playwright/test").Locator) {
  let last = JSON.stringify(await l.boundingBox());
  await expect
    .poll(async () => {
      await new Promise((r) => setTimeout(r, 150));
      const now = JSON.stringify(await l.boundingBox());
      const still = now === last;
      last = now;
      return still;
    })
    .toBe(true);
  return JSON.parse(last) as { x: number; y: number; width: number; height: number };
}

/** Whether two boxes overlap. */
const overlaps = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test("D14: saved destinations have pins; pressing one highlights it, brought into view only if needed", async ({
  page,
}) => {
  await collectionWithMap(page);
  await openDestinations(page);
  const long = uniqueName("The Very Long Name Public Library");
  const short = uniqueName("Gym");
  await addDestination(page, long);
  await addDestination(page, short);

  const map = page.getByTestId("map-pane");
  const pin = (name: string) => map.getByRole("button", { name, exact: true });
  const longPin = pin(`Destination: ${long}`);
  // Every saved destination has a pin while the panel is open; long names are cut short.
  await expect(longPin).toHaveCount(1);
  await expect(pin(`Destination: ${short}`)).toHaveCount(1);
  await expect(longPin).toHaveAttribute("aria-pressed", "false");
  const compact = (await longPin.boundingBox())!.width;
  // The name is cut off past 6.8rem (about 13–15 characters): the whole pin stays under 150px.
  expect(compact).toBeLessThan(150);

  // Pressing its row highlights it with its full name, in view and clear of the panel.
  await saved(page).getByRole("button", { name: new RegExp(`^${long}`) }).click();
  await expect(longPin).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await longPin.boundingBox())!.width).toBeGreaterThan(compact + 40);
  const inView = async () => {
    const p = (await longPin.boundingBox())!;
    const m = (await map.boundingBox())!;
    const inside = p.x >= m.x && p.y >= m.y && p.x + p.width <= m.x + m.width && p.y + p.height <= m.y + m.height;
    return inside && !overlaps(p, (await panel(page).boundingBox())!);
  };
  await expect.poll(inView).toBe(true);

  // Already in view: pressing it again leaves the map where it is.
  const listingPin = map.getByTestId("map-pin");
  const before = await settledBox(listingPin);
  await saved(page).getByRole("button", { name: new RegExp(`^${long}`) }).click();
  await page.waitForTimeout(500);
  expect(await listingPin.boundingBox()).toEqual(before);

  // Choosing a pin on the map selects its row in the panel (keyboard: the pins share a spot here).
  await pin(`Destination: ${short}`).focus();
  await page.keyboard.press("Enter");
  await expect(saved(page).getByRole("button", { name: new RegExp(`^${short}`) })).toHaveAttribute("aria-pressed", "true");
  await expect(saved(page).getByRole("button", { name: new RegExp(`^${long}`) })).toHaveAttribute("aria-pressed", "false");

  // A pressed search result gets a pin of its own.
  await panel(page).getByRole("button", { name: "+ Add destination" }).click();
  const other = uniqueName("Museum");
  await panel(page).getByRole("searchbox", { name: "Search places" }).fill(other);
  await panel(page)
    .getByRole("list", { name: "Search results" })
    .getByRole("button", { name: new RegExp(`^${other} Annex`) })
    .click();
  await expect(pin(`Search result: ${other} Annex`)).toHaveAttribute("aria-pressed", "true");

  // Closing the panel hides every destination pin.
  await panel(page).getByRole("button", { name: "Close destinations" }).click();
  await expect(map.getByTestId("destination-pin")).toHaveCount(0);
});

test("D11: search results open over the saved list without moving it", async ({ page }) => {
  await collectionWithMap(page);
  await openDestinations(page);
  const name = uniqueName("Bakery");
  await addDestination(page, name);
  const row = saved(page).getByRole("button", { name: new RegExp(`^${name}`) });
  await panel(page).getByRole("button", { name: "+ Add destination" }).click();
  // On a phone, add mode expands the sheet (UI15): measure once it has finished growing.
  const before = await settledBox(row);
  await panel(page).getByRole("searchbox", { name: "Search places" }).fill(uniqueName("Cafe"));
  const results = panel(page).getByRole("list", { name: "Search results" });
  await expect(results).toBeVisible();
  expect((await settledBox(row)).y).toBe(before.y);
});

test("D13: destinations on the home page: add, filter, rename and delete, shared with the panel", async ({
  page,
}) => {
  await page.goto("/");
  const home = page.getByRole("region", { name: "Destinations" });
  const homeSaved = home.getByRole("list", { name: "Saved destinations" });
  const name = uniqueName("Library");
  await home.getByRole("button", { name: "+ Add destination" }).click();
  await home.getByRole("searchbox", { name: "Search places" }).fill(name);
  const result = home
    .getByRole("list", { name: "Search results" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
  // No listing is selected on the home page: Add, but no Route.
  await expect(result.getByRole("button", { name: "Route" })).toHaveCount(0);
  await result.getByRole("button", { name: "Add", exact: true }).click();
  await expect(homeSaved.getByText(name, { exact: true })).toBeVisible();
  // No travel times on the home page.
  await expect(home.getByRole("checkbox")).toHaveCount(0);

  // D11: "Filter saved…" leaves only the matches (other tests add destinations too).
  const other = uniqueName("Pharmacy");
  await home.getByRole("button", { name: "+ Add destination" }).click();
  await home.getByRole("searchbox", { name: "Search places" }).fill(other);
  await home
    .getByRole("list", { name: "Search results" })
    .getByRole("listitem")
    .filter({ has: page.getByText(other, { exact: true }) })
    .getByRole("button", { name: "Add", exact: true })
    .click();
  await expect(homeSaved.getByText(other, { exact: true })).toBeVisible();
  const filter = home.getByRole("searchbox", { name: "Filter saved destinations" });
  await expect(filter).toHaveAttribute("placeholder", "Filter saved…");
  await filter.fill(name);
  await expect(homeSaved.getByRole("listitem")).toHaveCount(1);
  await expect(homeSaved).toContainText(name);
  await filter.fill(`${name} nothing-like-it`);
  await expect(home).toContainText("No saved destinations match");
  await filter.fill("");

  // Renamed here, it's renamed in a collection's panel too, and checked there (added on this device).
  const renamed = uniqueName("City library");
  await home.getByRole("button", { name: `Rename ${name}` }).click();
  await home.getByRole("textbox", { name: `New name for ${name}` }).fill(renamed);
  await home.getByRole("button", { name: "Save" }).click();
  await expect(homeSaved.getByText(renamed, { exact: true })).toBeVisible();
  await collectionWithMap(page);
  await openDestinations(page);
  await expect(panel(page).getByRole("checkbox", { name: `Travel time to ${renamed}` })).toBeChecked();
  await expandSheet(page); // A phone's sheet shows the filter once expanded (UI15).
  await panel(page).getByRole("searchbox", { name: "Filter saved destinations" }).fill(renamed);
  await expect(saved(page).getByRole("listitem")).toHaveCount(1);

  // Deleted on the home page, it's gone everywhere.
  await page.goto("/");
  page.once("dialog", (d) => d.accept());
  await visible(page.getByRole("button", { name: `Delete ${renamed}` })).click();
  await expect(homeSaved.getByText(renamed, { exact: true })).toHaveCount(0);
  await expect(homeSaved.getByText(other, { exact: true })).toBeVisible();
});

// Travel times and routes (D2, D3, D7, D9, D12). Routes come from a local stand-in for Google's
// Routes API (e2e/fake-places.ts): driving from the listing to a destination takes 12 min, the
// way back 14 min, and walking 40 min.

const destinationRow = (page: Page, name: string) =>
  saved(page).getByRole("button", { name: new RegExp(`^${name}`) });

test("D2/D9/D12: travel times are calculated on request, and cached ones come back on their own", async ({
  page,
}) => {
  await collectionWithMap(page);
  await openDestinations(page);
  const name = uniqueName("Office");
  await addDestination(page, name);

  // Added here, so it's checked; nothing is calculated until asked.
  await expect(panel(page).getByRole("checkbox", { name: `Travel time to ${name}` })).toBeChecked();
  await expect(destinationRow(page, name)).toContainText("Not calculated yet");
  await panel(page).getByRole("button", { name: "Calculate 1 route" }).click();
  await expect(destinationRow(page, name)).toContainText("12 min · 5.2 mi");
  await expect(panel(page).getByRole("button", { name: "Calculate routes" })).toBeDisabled();

  // After a reload the cached time shows without calculating again.
  await page.reload();
  await closeDetails(page);
  await showMap(page);
  await openDestinations(page);
  await expect(destinationRow(page, name)).toContainText("12 min · 5.2 mi");
  await expect(panel(page).getByRole("button", { name: "Calculate routes" })).toBeDisabled();

  // Unchecked: no time and no pin on the map, and the choice is remembered.
  const pinOnMap = page.getByTestId("map-pane").getByRole("button", { name: `Destination: ${name}` });
  await expect(pinOnMap).toHaveCount(1);
  await panel(page).getByRole("checkbox", { name: `Travel time to ${name}` }).uncheck();
  await expect(destinationRow(page, name)).not.toContainText("min");
  await expect(pinOnMap).toHaveCount(0);
  await page.reload();
  await closeDetails(page);
  await showMap(page);
  await openDestinations(page);
  await expect(panel(page).getByRole("checkbox", { name: `Travel time to ${name}` })).not.toBeChecked();
  await expect(pinOnMap).toHaveCount(0);
});

test("D7: each trip setting gives its own route, and switching back reuses the cached one", async ({ page }) => {
  await collectionWithMap(page);
  await openDestinations(page);
  const name = uniqueName("Gym");
  await addDestination(page, name);
  await panel(page).getByRole("button", { name: "Calculate 1 route" }).click();
  await expect(destinationRow(page, name)).toContainText("12 min");
  // The direction is a trip setting, not a per-destination toggle.
  await expect(panel(page).getByRole("button", { name: /Direction/ })).toHaveCount(0);

  // From the destination back to the listing.
  await panel(page).getByRole("button", { name: /^Trip settings/ }).click();
  await panel(page).getByRole("combobox", { name: "Direction" }).selectOption({ label: "Destination → listing" });
  await expect(destinationRow(page, name)).toContainText("Not calculated yet");
  await panel(page).getByRole("button", { name: "Calculate 1 route" }).click();
  await expect(destinationRow(page, name)).toContainText("14 min");

  // Walking.
  await panel(page).getByRole("radio", { name: "Walk" }).check();
  await expect(panel(page).getByRole("button", { name: /^Trip settings/ })).toContainText("Walk");
  await panel(page).getByRole("button", { name: "Calculate 1 route" }).click();
  await expect(destinationRow(page, name)).toContainText("40 min");

  // Back to driving: that route is still cached.
  await panel(page).getByRole("radio", { name: "Drive" }).check();
  await expect(destinationRow(page, name)).toContainText("14 min");
  await expect(panel(page).getByRole("button", { name: "Calculate routes" })).toBeDisabled();
});

test("D8: Route draws a search result's route on the map, and adding it keeps the route", async ({ page }) => {
  await collectionWithMap(page);
  await openDestinations(page);
  const checked = uniqueName("Office");
  await addDestination(page, checked);
  await panel(page).getByRole("button", { name: "Calculate 1 route" }).click();
  await expect(destinationRow(page, checked)).toContainText("12 min");
  const map = page.getByTestId("map-pane");
  await expect(map.getByRole("img", { name: `Route to ${checked}` })).toBeVisible();

  await panel(page).getByRole("button", { name: "+ Add destination" }).click();
  const name = uniqueName("Bakery");
  await panel(page).getByRole("searchbox", { name: "Search places" }).fill(name);
  const result = panel(page)
    .getByRole("list", { name: "Search results" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
  await result.getByRole("button", { name: "Route" }).click();
  // The stand-in: 12 min from the listing north to the place (the trip's direction).
  await expect(result).toContainText("12 min · 5.2 mi");
  // On the map: the result's outlined pin and its route, highlighted, beside the checked route.
  await expect(map.getByRole("button", { name: `Search result: ${name}` })).toHaveAttribute("aria-pressed", "true");
  await expect(map.getByRole("img", { name: `Route to ${name}` })).toHaveAttribute("aria-current", "true");
  await expect(map.getByRole("img", { name: `Route to ${checked}` })).not.toHaveAttribute("aria-current", "true");

  // Added, it keeps its route: nothing to calculate.
  await result.getByRole("button", { name: "Add", exact: true }).click();
  await expect(destinationRow(page, name)).toContainText("12 min · 5.2 mi");
  await expect(panel(page).getByRole("button", { name: "Calculate routes" })).toBeDisabled();
  await expect(map.getByRole("button", { name: `Destination: ${name}` })).toHaveAttribute("aria-pressed", "true");
  await expect(map.getByRole("img", { name: `Route to ${name}` })).toHaveAttribute("aria-current", "true");
});

test("D3: routes show on the map, faint, with the pressed destination's highlighted", async ({ page }) => {
  await collectionWithMap(page);
  await openDestinations(page);
  const first = uniqueName("Cafe");
  const second = uniqueName("Pool");
  await addDestination(page, first);
  await addDestination(page, second);
  const map = page.getByTestId("map-pane");
  await expect(map.getByRole("img", { name: /^Route to/ })).toHaveCount(0);

  await panel(page).getByRole("button", { name: "Calculate 2 routes" }).click();
  const firstLine = map.getByRole("img", { name: `Route to ${first}` });
  const secondLine = map.getByRole("img", { name: `Route to ${second}` });
  await expect(firstLine).toHaveCount(1);
  await expect(secondLine).toHaveCount(1);
  await expect(firstLine).not.toHaveAttribute("aria-current", "true");

  await destinationRow(page, first).click();
  await expect(firstLine).toHaveAttribute("aria-current", "true");
  await expect(secondLine).not.toHaveAttribute("aria-current", "true");
  await destinationRow(page, second).click();
  await expect(secondLine).toHaveAttribute("aria-current", "true");
  await expect(firstLine).not.toHaveAttribute("aria-current", "true");

  // Each route shows its travel time right under its destination's pin, so it reads as that
  // destination's time.
  await expect(map.getByRole("img", { name: `12 min to ${first}` })).toHaveText("12 min");
  // Both measured at the same moment: the map may still be panning to the pressed pin.
  const timeLabel = map.getByRole("img", { name: `12 min to ${second}` });
  const pinOf = map.getByRole("button", { name: `Destination: ${second}` });
  await expect
    .poll(async () => {
      const [label, pin] = await Promise.all([timeLabel.boundingBox(), pinOf.boundingBox()]);
      if (!label || !pin) return "not drawn";
      const gap = label.y - (pin.y + pin.height);
      const offCenter = Math.abs(label.x + label.width / 2 - (pin.x + pin.width / 2));
      return gap >= -1 && gap < 8 && offCenter < 2 ? "under the pin" : `gap ${gap}, off center ${offCenter}`;
    })
    .toBe("under the pin");

  // Routes belong to the panel: closing it takes them off the map.
  await panel(page).getByRole("button", { name: "Close destinations" }).click();
  await expect(map.getByRole("img", { name: /^Route to/ })).toHaveCount(0);
});

test.describe("D3: hovering routes", () => {
  // Wide enough that both routes' time labels sit clear of the panel.
  test.use({ viewport: { width: 1600, height: 900 } });

  test("D3/UI13: pointing at a route, its travel time or its row highlights the route", async ({ page, isMobile }) => {
    test.skip(isMobile, "phones have no pointer to hover with");
    await collectionWithMap(page);
    await openDestinations(page);
    const first = uniqueName("Bank");
    await addDestination(page, first);
    // The second search result sits further away, so the two routes don't overlap.
    const query = uniqueName("Deli");
    const second = `${query} Annex`;
    await panel(page).getByRole("button", { name: "+ Add destination" }).click();
    await panel(page).getByRole("searchbox", { name: "Search places" }).fill(query);
    await panel(page)
      .getByRole("list", { name: "Search results" })
      .getByRole("listitem")
      .filter({ has: page.getByText(second, { exact: true }) })
      .getByRole("button", { name: "Add", exact: true })
      .click();
    await expect(saved(page).getByText(second, { exact: true })).toBeVisible();
    await panel(page).getByRole("button", { name: "Calculate 2 routes" }).click();

    const map = page.getByTestId("map-pane");
    const firstLine = map.getByRole("img", { name: `Route to ${first}` });
    const secondLine = map.getByRole("img", { name: `Route to ${second}` });
    await expect(secondLine).toHaveCount(1);
    // Zoomed out a step, as a person would to see both routes clear of the panel (the listing's pin
    // can sit right of center: it was centered beside the details card when the listing was added).
    await map.getByRole("button", { name: "Zoom out" }).click();

    // The time label is part of its route: pointing at it highlights the route.
    await map.getByRole("img", { name: `12 min to ${first}` }).hover();
    await expect(firstLine).toHaveAttribute("aria-current", "true");
    await expect(secondLine).not.toHaveAttribute("aria-current", "true");

    // Moving off it lets go.
    await panel(page).getByRole("heading", { name: "Destinations" }).hover();
    await expect(firstLine).not.toHaveAttribute("aria-current", "true");

    // Pointing at the line itself. Its time label sits on its middle, so tell the line directly.
    await secondLine.dispatchEvent("mouseover");
    await expect(secondLine).toHaveAttribute("aria-current", "true");
    await expect(firstLine).not.toHaveAttribute("aria-current", "true");
    await secondLine.dispatchEvent("mouseout");
    await expect(secondLine).not.toHaveAttribute("aria-current", "true");

    // UI13: hovering a destination's row in the panel highlights its route too, without pressing it.
    const secondRow = saved(page).getByRole("listitem").filter({ has: page.getByText(second, { exact: true }) });
    await secondRow.hover();
    await expect(secondLine).toHaveAttribute("aria-current", "true");
    await expect(firstLine).not.toHaveAttribute("aria-current", "true");
    await expect(secondRow.getByRole("button", { name: new RegExp(`^${second}`) })).toHaveAttribute("aria-pressed", "false");
    await panel(page).getByRole("heading", { name: "Destinations" }).hover();
    await expect(secondLine).not.toHaveAttribute("aria-current", "true");
  });
});

/** A control's background as the browser paints it, in RGB (Tailwind's colors are oklch()). */
const rgb = (l: Locator) =>
  l.evaluate((el) => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.fillStyle = getComputedStyle(el).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
  });

/** The destinations color: clearly more blue than red or green (once a color change has faded in). */
async function expectBlue(l: Locator) {
  await expect(async () => {
    const [r, g, b] = await rgb(l);
    expect(b).toBeGreaterThan(r + 80);
    expect(b).toBeGreaterThan(g + 40);
  }).toPass({ timeout: 2000 });
}

test("UI8: the Destinations button is in the destinations color, unlike the other map controls", async ({ page }) => {
  await collectionWithMap(page);
  await expectBlue(page.getByRole("button", { name: "Destinations", exact: true }));
  // The map's own controls stay white.
  expect(await rgb(page.getByRole("button", { name: "Zoom in" }))).toEqual([255, 255, 255]);
});

test("UI25: Calculate is in the destinations color while there are routes to calculate", async ({ page }) => {
  await collectionWithMap(page);
  await openDestinations(page);
  await addDestination(page, uniqueName("Office"));
  const calculate = panel(page).getByRole("button", { name: "Calculate 1 route" });
  await expectBlue(calculate);
  await calculate.click();
  // Nothing left to calculate: back to a plain light button (white, or light grey under the mouse).
  const done = panel(page).getByRole("button", { name: "Calculate routes" });
  await expect(done).toBeDisabled();
  await expect.poll(async () => Math.min(...(await rgb(done)))).toBeGreaterThan(240);
});

test("UI9: on desktop the destinations card is top-aligned, as tall as its content, at most 70% of the map", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Desktop layout; a phone keeps the bottom sheet");
  await collectionWithMap(page);
  await openDestinations(page);
  for (const n of ["Gym", "Work", "Park"]) await addDestination(page, uniqueName(n));
  const map = (await page.getByTestId("map-pane").boundingBox())!;
  let card = (await panel(page).boundingBox())!;
  expect(card.y - map.y).toBeLessThan(20);
  expect(card.y + card.height).toBeLessThan(map.y + map.height - 40);

  // A short window: the card stops at 70% of the map and its list scrolls inside.
  await page.setViewportSize({ width: 1280, height: 560 });
  await expect
    .poll(async () => {
      const m = (await page.getByTestId("map-pane").boundingBox())!;
      card = (await panel(page).boundingBox())!;
      return card.height <= m.height * 0.7 + 1;
    })
    .toBe(true);
  const list = panel(page).getByRole("list", { name: "Saved destinations" });
  await list.getByRole("listitem").last().scrollIntoViewIfNeeded();
  await expect(list.getByRole("listitem").last()).toBeInViewport();
  await expect(panel(page).getByRole("button", { name: "+ Add destination" })).toBeVisible();
});

test("UI9/UI21: with the details card open, the destinations card stays on the map; the selected pin stays clear", async ({
  page,
  isMobile,
}) => {
  await createCollection(page);
  const title = uniqueName("1 Clear St");
  await addListing(page, { address: title, pin: true });
  const pin = page.getByTestId("map-pane").getByRole("button", { name: title });
  if (isMobile) {
    // Phone: details are full screen; the bottom sheet is the only card over the map.
    await closeDetails(page);
    await showMap(page);
  }
  await openDestinations(page);
  const cards = isMobile ? [panel(page)] : [panel(page), details(page)];
  if (!isMobile) {
    const dest = (await panel(page).boundingBox())!;
    const det = (await details(page).boundingBox())!;
    // Details float on the left, destinations on the right, side by side.
    expect(det.x + det.width).toBeLessThanOrEqual(dest.x);
  }
  await expect
    .poll(async () => {
      const p = (await pin.boundingBox())!;
      for (const c of cards) if (overlaps(p, (await c.boundingBox())!)) return "under a card";
      return "clear";
    })
    .toBe("clear");
});

test("UI12: the listing preview card sits at the top of the map (left on desktop, centered on a phone), clear of the controls and cards", async ({
  page,
  isMobile,
}) => {
  await collectionWithMap(page);
  const map = page.getByTestId("map-pane");
  const card = page.getByTestId("preview-card");
  await expect(card).toBeVisible();
  const clearOf = async (others: import("@playwright/test").Locator[]) => {
    const c = (await card.boundingBox())!;
    const m = (await map.boundingBox())!;
    if (c.y > m.y + 80) return "not at the top";
    if (isMobile) {
      if (Math.abs(c.x + c.width / 2 - (m.x + m.width / 2)) > 2) return "not centered";
      // A phone's card is about 20% smaller than desktop's (at most 19rem wide, about 52px tall).
      if (c.width > 305 || c.height > 58) return `too big: ${c.width}×${c.height}`;
    } else if (c.x > m.x + 80) return "not at the left";
    if (c.x < m.x || c.x + c.width > m.x + m.width) return "outside the map";
    for (const o of others) if (overlaps(c, (await o.boundingBox())!)) return `over ${await o.textContent()}`;
    return "clear";
  };
  const controls = [page.getByRole("button", { name: "Zoom in" }), page.getByRole("button", { name: "Zoom out" })];
  await expect
    .poll(() => clearOf([...controls, page.getByRole("button", { name: "Destinations", exact: true })]))
    .toBe("clear");

  // With the destinations card open, it stays clear of that too.
  await openDestinations(page);
  await expect.poll(() => clearOf([...controls, panel(page)])).toBe("clear");

  // Hidden while the listing's details are open.
  await card.getByRole("button", { name: "Details" }).click();
  await expect(details(page)).toBeVisible();
  await expect(card).toBeHidden();
});

test("UI14: on a phone, the whole sheet scrolls as one, so the list isn't squeezed under the controls", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The phone's bottom sheet");
  await collectionWithMap(page);
  await openDestinations(page);
  const names = ["Gym", "Work", "Park", "Cafe", "Pool"].map((n) => uniqueName(n));
  for (const n of names) await addDestination(page, n);

  const tripSettings = panel(page).getByRole("button", { name: /^Trip settings/ });
  await expect(tripSettings).toBeInViewport();
  // Scroll the sheet to our last destination, the way a swipe would.
  const last = saved(page).getByRole("listitem").filter({ has: page.getByText(names[4], { exact: true }) });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  // The controls scrolled away with it, and the title stayed put.
  await expect(tripSettings).not.toBeInViewport();
  await expect(panel(page).getByRole("heading", { name: "Destinations" })).toBeInViewport();
  // Scrolling inside the sheet doesn't move the page.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("UI15: on a phone the sheet peeks with its controls on one row, expands to half the map, and grows for search", async ({
  page,
  isMobile,
}) => {
  await collectionWithMap(page);
  await openDestinations(page);
  const handle = panel(page).getByRole("button", { name: /^(Expand|Collapse) destinations$/ });
  const trip = panel(page).getByRole("button", { name: /^Trip settings/ });
  const calculate = panel(page).getByRole("button", { name: /^Calculate/ });
  const add = panel(page).getByRole("button", { name: "+ Add destination" });

  if (!isMobile) {
    // Desktop keeps its card: no handle, controls stacked.
    await expect(handle).toBeHidden();
    const [t, a] = [(await trip.boundingBox())!, (await add.boundingBox())!];
    expect(a.y).toBeGreaterThan(t.y + t.height);
    return;
  }

  const heights = async () => ({
    sheet: (await panel(page).boundingBox())!.height,
    map: (await page.getByTestId("map-pane").boundingBox())!.height,
  });
  // Peek: the controls and about a row, a quarter of the screen (at least 11rem = 176px).
  const atPeek = async () => {
    const h = await heights();
    return h.sheet <= Math.max(page.viewportSize()!.height * 0.25, 176) + 1;
  };
  const share = async () => {
    const h = await heights();
    return h.sheet / h.map;
  };
  await expect.poll(atPeek).toBe(true);
  // One row: the trip summary, Calculate and + Add side by side.
  const boxes = await Promise.all([trip, calculate, add].map(async (l) => (await l.boundingBox())!));
  const middles = boxes.map((b) => b.y + b.height / 2);
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(12);

  // Peek leaves out the empty filter field, to show more rows; expanded (half the map) shows it.
  const filter = panel(page).getByRole("searchbox", { name: "Filter saved destinations" });
  for (const n of ["Gym", "Work", "Park"]) await addDestination(page, uniqueName(n));
  await expect.poll(atPeek).toBe(true);
  await expect(filter).toBeHidden();
  await handle.click();
  await expect(handle).toHaveAccessibleName("Collapse destinations");
  await expect.poll(share).toBeGreaterThan(0.45);
  await expect.poll(share).toBeLessThanOrEqual(0.51);
  await expect(filter).toBeVisible();
  await handle.click();
  await expect.poll(atPeek).toBe(true);

  // Searching to add one makes it tall, for the results and the keyboard; Cancel brings it back.
  await add.click();
  await expect.poll(share).toBeGreaterThan(0.8);
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect.poll(atPeek).toBe(true);
});

test("UI18: the Destinations button sits at the bottom left on a phone, the top right on desktop", async ({
  page,
  isMobile,
}) => {
  await collectionWithMap(page);
  const m = (await page.getByTestId("map-pane").boundingBox())!;
  const b = (await page.getByRole("button", { name: "Destinations", exact: true }).boundingBox())!;
  if (isMobile) {
    expect(b.x - m.x).toBeLessThan(30);
    // Near the bottom, but high enough to clear Google's logo in that corner.
    const gap = m.y + m.height - (b.y + b.height);
    expect(gap).toBeGreaterThanOrEqual(36);
    expect(gap).toBeLessThan(80);
  } else {
    expect(m.x + m.width - (b.x + b.width)).toBeLessThan(30);
    expect(b.y - m.y).toBeLessThan(30);
  }
});

test("D6: add a freeway and direction; each listing routes to its own nearest entrance", async ({ page }, testInfo) => {
  // Listings land in Palms, Los Angeles (the test build's map center), near the 405 and the 10.
  // Destinations are shared by every test, and a freeway can be saved once: each project uses its own.
  const phone = testInfo.project.name === "phone";
  const near = phone ? { query: "the 10 west", name: "10 W", label: "I-10 West" } : { query: "I-405 north", name: "405 N", label: "I-405 North" };
  const far = phone ? { query: "5 sb", name: "5 S", label: "I-5 South" } : { query: "US-101 north", name: "101 N", label: "US-101 North" };
  await collectionWithMap(page);
  await openDestinations(page);

  async function addFreeway(f: { query: string; name: string; label: string }) {
    await panel(page).getByRole("button", { name: "+ Add destination" }).click();
    await panel(page).getByRole("searchbox", { name: "Search places" }).fill(f.query);
    const freeways = panel(page).getByRole("list", { name: "Freeways" });
    await expect(freeways).toContainText(f.label);
    // Saved by an earlier attempt of this test: it's offered as saved, not added twice.
    const add = freeways.getByRole("button", { name: `Add ${f.name}` });
    if (await add.isVisible()) await add.click();
    else await panel(page).getByRole("button", { name: "Cancel" }).click();
    await expect(saved(page).getByText(f.name, { exact: true })).toBeVisible();
    await panel(page).getByRole("checkbox", { name: `Travel time to ${f.name}` }).check();
  }

  await addFreeway(near);
  await expect(destinationRow(page, near.name)).toContainText(`${near.label} · Freeway entrance`);
  // No entrance known before calculating, so no pin yet.
  const pin = page.getByTestId("map-pane").getByRole("button", { name: `Destination: ${near.name}` });
  await expect(pin).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Calculate 1 route" }).click();
  await expect(destinationRow(page, near.name)).toContainText(/\d+ min/);
  await expect(pin).toHaveCount(1);

  // The 5 and the 101 are more than 5 miles away (over 12 km).
  await addFreeway(far);
  await panel(page).getByRole("button", { name: "Calculate 1 route" }).click();
  await expect(destinationRow(page, far.name)).toContainText(`No ${far.name} entrance within 5 miles`);
});
