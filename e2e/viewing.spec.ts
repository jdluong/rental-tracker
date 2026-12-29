import {
  addField,
  addListing,
  backToCollection,
  closeDetails,
  createCollection,
  details,
  expect,
  listRow,
  openListing,
  listRows,
  mapPin,
  mapPins,
  openFieldSettings,
  showList,
  showMap,
  test,
  uniqueName,
} from "./helpers";

test("V1: the list shows listings newest first, with price, facts and field values", async ({ page }) => {
  const name = await createCollection(page);
  await openFieldSettings(page);
  await addField(page, "Parking", "Choice (one)", "none, street, garage");
  await addField(page, "In-unit laundry", "Yes / no");
  await backToCollection(page, name);

  await addListing(page, { address: "123 Main St", price: "2400", beds: "0", fields: { Parking: "garage", "In-unit laundry": "yes" } });
  await closeDetails(page);
  await addListing(page, { address: "9 Oak Ave", price: "3100", beds: "2", baths: "1", fields: { Parking: "street" } });
  await closeDetails(page);

  await showList(page);
  await expect(listRows(page)).toHaveText([/^9 Oak Ave/, /^123 Main St/]);
  await expect(listRow(page, "9 Oak Ave")).toContainText("$3,100/mo");
  await expect(listRow(page, "9 Oak Ave")).toContainText("2 bd · 1 ba");
  await expect(listRow(page, "123 Main St")).toContainText("Studio");
  await expect(listRow(page, "123 Main St")).toContainText("garage");
  await expect(listRow(page, "123 Main St")).toContainText("In-unit laundry: Yes");
});

test("V2: a pin appears on the map for each listing given a location, and not for others", async ({ page }) => {
  await createCollection(page);

  await addListing(page, { address: "77 Elm St" });
  await closeDetails(page);
  await showList(page);
  await expect(listRow(page, "77 Elm St")).toContainText("not on map");
  await showMap(page);
  await expect(mapPins(page)).toHaveCount(0);

  await addListing(page, { address: "123 Main St", pin: true });
  await closeDetails(page);
  await showMap(page);
  await expect(mapPins(page)).toHaveCount(1);
  await expect(mapPin(page, "123 Main St")).toBeVisible();
  // Hovering a pin on desktop shows the listing's title as a tooltip.
  await expect(mapPin(page, "123 Main St")).toHaveAttribute("title", "123 Main St");
});

test("V3: tapping a pin shows a preview card, and Details opens the full details", async ({ page }) => {
  await createCollection(page);
  await addListing(page, { address: "123 Main St", price: "2400", notes: "Great light", pin: true });
  await closeDetails(page);

  await showMap(page);
  await mapPin(page, "123 Main St").click();
  const preview = page.getByTestId("preview-card");
  await expect(preview).toContainText("123 Main St");
  await expect(preview).toContainText("$2,400/mo");
  await expect(details(page)).toBeHidden();

  await preview.getByRole("button", { name: "Details" }).click();
  await expect(details(page, "123 Main St")).toContainText("Great light");
});

test("V4: the list and the map share one selection", async ({ page }) => {
  // One listing with a pin and one without, so the test never depends on where pins land.
  await createCollection(page);
  await addListing(page, { address: "123 Main St", pin: true });
  await closeDetails(page);
  await addListing(page, { address: "77 Elm St" });
  await closeDetails(page);

  // Opening a row selects its pin and puts the listing in the URL.
  await showList(page);
  await openListing(page, "123 Main St");
  await expect(details(page, "123 Main St")).toBeVisible();
  await expect(mapPin(page, "123 Main St")).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/[?&]listing=/);
  await closeDetails(page);

  // Opening a different row deselects the pin.
  await showList(page);
  await openListing(page, "77 Elm St");
  await expect(mapPin(page, "123 Main St")).toHaveAttribute("aria-pressed", "false");
  await closeDetails(page);

  // Tapping the pin selects its row again.
  await showMap(page);
  await mapPin(page, "123 Main St").click();
  await showList(page);
  await expect(listRow(page, "123 Main St")).toHaveAttribute("aria-current", "true");
  await expect(listRow(page, "77 Elm St")).not.toHaveAttribute("aria-current", "true");
});

test("V4: the open listing survives a page reload", async ({ page }) => {
  await createCollection(page);
  await addListing(page, { address: "123 Main St" });
  await page.reload();
  await expect(details(page, "123 Main St")).toBeVisible();
});


test("UI11: on desktop, hovering a list row highlights its pin without opening anything", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Phones have no hover");
  await createCollection(page);
  const a = uniqueName("1 Hover St");
  const b = uniqueName("2 Other St");
  await addListing(page, { address: a, pin: true });
  await closeDetails(page);
  await addListing(page, { address: b, pin: true });
  await closeDetails(page);
  // The last one added stays selected; the first isn't, so its pin starts out plain.
  await expect(mapPin(page, a)).toHaveAttribute("aria-pressed", "false");
  const pin = mapPin(page, a);
  const width = async () => (await pin.boundingBox())!.width;
  const normal = await width();
  await listRow(page, a).hover();
  await expect.poll(width).toBeGreaterThan(normal * 1.15);
  await expect(details(page)).toBeHidden();
  // The selected listing's card stays as it was; hovering opens none for the hovered one.
  await expect(page.getByTestId("preview-card")).toContainText(b);
  await expect(page.getByTestId("preview-card")).not.toContainText(a);
  await listRow(page, b).hover();
  await expect.poll(width).toBeLessThan(normal * 1.05);
});

test("UI17: a listing pin is a bigger speech bubble whose tail points at its place", async ({ page }) => {
  await createCollection(page);
  const address = uniqueName("1 Bubble St");
  await addListing(page, { address, pin: true });
  await closeDetails(page);
  await showMap(page);
  const pin = mapPin(page, address);
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  // Tapping the empty map, away from the pin, clears the selection.
  const map = page.getByTestId("map-pane");
  const mapBox = (await map.boundingBox())!;
  await map.click({ position: { x: 20, y: mapBox.height / 2 } });
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  // 15% bigger than the old 22px-tall pin.
  const box = (await pin.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(25);
  // The tail hangs below the bubble and is part of the pin: tapping its tip selects the listing.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height + 3);
  await expect(pin).toHaveAttribute("aria-pressed", "true");
});

test("V5: a listing opens in Google Maps from its details (not from its list row)", async ({ page }) => {
  await createCollection(page);
  const address = uniqueName("88 Maps St");
  const panel = await addListing(page, { address });
  const query = (href: string | null) => new URL(href!).searchParams.get("query");

  const fromDetails = panel.getByRole("link", { name: "View in Google Maps" });
  await expect(fromDetails).toHaveAttribute("target", "_blank");
  expect(query(await fromDetails.getAttribute("href"))).toBe(address);

  await closeDetails(page);
  await showList(page);
  await expect(listRow(page, address)).toBeVisible();
  await expect(listRow(page, address).getByRole("link", { name: /Google Maps/ })).toHaveCount(0);
});

test("UI21: on desktop, details open as a card over the map without moving it, and fold to their header", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Phones show details full screen");
  await createCollection(page);
  const address = uniqueName("1 Card St");
  await addListing(page, { address, pin: true });
  await closeDetails(page);
  const pin = mapPin(page, address);
  const map = page.getByTestId("map-pane");
  // Settled: selected, and the map done panning to it (two reads 300ms apart agree).
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  let pinBefore = await pin.boundingBox();
  await expect
    .poll(async () => {
      const last = pinBefore;
      await page.waitForTimeout(300);
      pinBefore = await pin.boundingBox();
      return JSON.stringify(pinBefore) === JSON.stringify(last);
    })
    .toBe(true);
  const mapBefore = await map.boundingBox();

  await page.getByRole("button", { name: "Details", exact: true }).click();
  await expect(details(page)).toBeVisible();
  await page.waitForTimeout(500);
  // The card floats over the map: the map keeps its size. The selected pin is never left under
  // the card; when the card opened clear of it, the map didn't move at all.
  expect(await map.boundingBox()).toEqual(mapBefore);
  const card = (await details(page).boundingBox())!;
  const pinAfter = (await pin.boundingBox())!;
  expect(pinAfter.x).toBeGreaterThanOrEqual(card.x + card.width);
  if (pinBefore!.x >= card.x + card.width) expect(pinAfter).toEqual(pinBefore);

  // Folding keeps the title and the listing selected; the rest of the details hide.
  await expect(details(page).getByText("Labels", { exact: true })).toBeVisible();
  await details(page).getByRole("button", { name: "Collapse details" }).click();
  await expect(details(page).getByText("Labels", { exact: true })).toBeHidden();
  await expect(details(page).getByRole("heading", { name: address })).toBeVisible();
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  await details(page).getByRole("button", { name: "Expand details" }).click();
  await expect(details(page).getByText("Labels", { exact: true })).toBeVisible();
});

test("UI26: on a phone, the details header has no fold button, only a bigger close", async ({ page, isMobile }) => {
  await createCollection(page);
  const address = uniqueName("1 Header St");
  await addListing(page, { address });
  const close = details(page).getByRole("button", { name: "Close details" });
  await expect(close).toBeVisible();
  const fold = details(page).getByRole("button", { name: "Collapse details" });
  if (isMobile) {
    // Full screen, with nothing to fold to: only close, at a 44px tap size.
    await expect(fold).toBeHidden();
    const box = (await close.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  } else {
    // Desktop keeps its fold button.
    await expect(fold).toBeVisible();
  }
  await close.click();
  await expect(details(page)).toBeHidden();
});
