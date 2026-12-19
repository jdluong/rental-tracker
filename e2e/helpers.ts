import { expect, test as base, type Locator, type Page } from "@playwright/test";

/**
 * Every e2e test uses this `test`: it fails the test if the page throws an uncaught error, so a
 * crash is never hidden behind a passing assertion.
 *
 * Selector rules (see CLAUDE.md): find things the way a person does, by role and visible name or
 * by label (`getByRole`, `getByLabel`, `getByText`). Use a `data-testid` only for a region with no
 * natural name. Never use CSS classes, element positions, coordinates, or list indexes to locate
 * something.
 */
export const test = base.extend({
  page: async ({ page }, provide) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await provide(page);
    expect(errors, "uncaught errors in the page").toEqual([]);
  },
});
export { expect };

// Next.js keeps visited pages mounted but hidden, and getByLabel also matches hidden inputs.
export const visible = (l: Locator) => l.filter({ visible: true });
const field = (page: Page, label: string | RegExp) =>
  visible(page.getByLabel(label, typeof label === "string" ? { exact: true } : undefined));

/**
 * A name no other test (or earlier run) uses. Random, not just a timestamp and counter: tests run in
 * parallel workers, each with its own counter, and two once got the same name in the same millisecond.
 */
export const uniqueName = (prefix: string) => `${prefix} ${crypto.randomUUID().slice(0, 8)}`;

export async function createCollection(page: Page, name = uniqueName("Search")) {
  await page.goto("/");
  await field(page, "New collection").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  return name;
}

export async function openFieldSettings(page: Page) {
  await page.getByRole("link", { name: /fields (and|&) labels/i }).click();
  await expect(page.getByRole("heading", { name: "Fields and labels", level: 1 })).toBeVisible();
}

/** Picks an item ("Rename", "Duplicate…", "Delete…") from the ⋯ menu beside a collection's name. */
export async function collectionAction(page: Page, name: string, item: string) {
  await visible(page.getByRole("button", { name: `${name}: more actions` })).click();
  await page.getByRole("menu", { name: `${name} actions` }).getByRole("menuitem", { name: item }).click();
}

export async function backToCollection(page: Page, name: string) {
  await page.getByRole("link", { name: `← Back to ${name}` }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}

export async function addField(page: Page, name: string, type: string, options?: string) {
  const form = page.getByRole("form", { name: "Add field" });
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Type").selectOption({ label: type });
  if (options) await form.getByLabel("Options").fill(options);
  await form.getByRole("button", { name: "Add field" }).click();
  await expect(fieldRow(page, name)).toBeVisible();
  await expect(form.getByLabel("Name")).toHaveValue("");
}

/** Adds a label in collection settings. */
export async function addLabel(page: Page, name: string, color: string) {
  const form = page.getByRole("form", { name: "Add label" });
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Color").selectOption({ label: color });
  await form.getByRole("button", { name: "Add label" }).click();
  await expect(labelRow(page, name)).toBeVisible();
  await expect(form.getByLabel("Name")).toHaveValue("");
}

/** A label's row in collection settings. */
export const labelRow = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Labels" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });

/** A field's row in collection settings. */
export const fieldRow = (page: Page, name: string) =>
  page.getByTestId("field-list").getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });

export interface ListingInput {
  address?: string;
  unit?: string;
  title?: string;
  price?: string;
  beds?: string;
  baths?: string;
  sqft?: string;
  type?: string;
  available?: string;
  link?: string;
  description?: string;
  notes?: string;
  /** Custom field values by field name: an option for choice and yes/no fields, a list for multiple choice. */
  fields?: Record<string, string | string[]>;
  /** Place the map pin by tapping the location map. */
  pin?: boolean;
  /** Labels to check, by name. */
  labels?: string[];
}

/** Fills the listing form with whatever is given; leaves the rest as it is. */
export async function fillListingForm(page: Page, l: ListingInput) {
  if (l.address !== undefined) await field(page, /^Address/).fill(l.address);
  if (l.pin) {
    // Any tap on the map places the pin; where doesn't matter. The map loads after the page and
    // starts listening for taps just after its controls appear, so wait for them, and tap again
    // if the first tap came too early (as a person would).
    const picker = visible(page.getByTestId("location-picker"));
    await expect(picker.getByRole("button", { name: "Zoom in" })).toBeVisible();
    await expect(async () => {
      await picker.click();
      await expect(visible(page.getByText(/Pin placed/))).toBeVisible({ timeout: 1000 });
    }).toPass();
  }
  const text: [keyof ListingInput, string][] = [
    ["unit", "Unit"],
    ["title", "Title"],
    ["price", "Rent / month ($)"],
    ["beds", "Bedrooms"],
    ["baths", "Bathrooms"],
    ["sqft", "Sq ft"],
    ["available", "Available"],
    ["link", "Link"],
    ["description", "Description"],
    ["notes", "Notes"],
  ];
  for (const [key, label] of text) {
    const v = l[key];
    if (typeof v === "string") await field(page, label).fill(v);
  }
  if (l.type) await field(page, "Type").selectOption({ label: l.type });
  for (const [name, value] of Object.entries(l.fields ?? {})) {
    if (Array.isArray(value)) {
      const group = visible(page.getByRole("group", { name }));
      for (const box of await group.getByRole("checkbox").all()) {
        const option = await box.getAttribute("value");
        await box.setChecked(value.includes(option ?? ""));
      }
      continue;
    }
    const input = field(page, name);
    const tag = await input.evaluate((el) => el.tagName);
    if (tag === "SELECT") await input.selectOption(value);
    else await input.fill(value);
  }
  if (l.labels) {
    const group = visible(page.getByRole("group", { name: "Labels" }));
    for (const name of l.labels) await group.getByRole("checkbox", { name, exact: true }).check();
  }
}

/** Adds a listing from the collection page and returns its open details panel. */
export async function addListing(page: Page, l: ListingInput & { address: string }) {
  await page.getByRole("link", { name: /^(\+ Add( listing)?|Add your first listing)$/ }).first().click();
  await expect(page.getByRole("heading", { name: /^Add listing/ })).toBeVisible();
  await fillListingForm(page, l);
  await page.getByRole("button", { name: "Add listing" }).click();
  const panel = details(page);
  await expect(panel).toBeVisible();
  return panel;
}

/** The open listing details panel. */
export const details = (page: Page, title?: string) =>
  page.getByRole("dialog", title ? { name: title } : undefined);

export async function closeDetails(page: Page) {
  await details(page).getByRole("button", { name: "Close details" }).click();
  await expect(details(page)).toBeHidden();
}

/** A listing's row in the list, by its title. */
export const listRow = (page: Page, title: string) =>
  page
    .getByRole("list", { name: "Listings" })
    .getByRole("listitem")
    .filter({ has: page.getByText(title, { exact: true }) });

/** Opens a listing from its row in the list (the row's main button; the other one is its heart). */
export async function openListing(page: Page, title: string) {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await listRow(page, title).getByRole("button", { name: new RegExp(`^${escaped}`) }).click();
}

export const listRows = (page: Page) => page.getByRole("list", { name: "Listings" }).getByRole("listitem");

/** Phones show the list or the map, not both. */
export async function showList(page: Page) {
  const tab = page.getByRole("tab", { name: /^List/ });
  if (await tab.isVisible()) await tab.click();
}
export async function showMap(page: Page) {
  const tab = page.getByRole("tab", { name: "Map" });
  if (await tab.isVisible()) await tab.click();
}

/** On a phone's Map tab, search and sort are tucked away (UI16): bring them back, as a person would. */
export async function showSearch(page: Page) {
  const toggle = page.getByRole("button", { name: /^Search and sort/ });
  if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
}

/** A listing's pin on the collection map, by the listing's title. */
export const mapPin = (page: Page, title: string) => page.getByTestId("map-pane").getByRole("button", { name: title });
export const mapPins = (page: Page) => page.getByTestId("map-pane").getByTestId("map-pin");

/** A small PNG used as a listing photo in tests. */
export const PHOTO_FIXTURE = "e2e/fixtures/house.png";

/** Pastes an image file the way "Copy image" then paste does: a paste event carrying the file. */
export async function pasteImage(page: Page, path = PHOTO_FIXTURE) {
  const { readFileSync } = await import("node:fs");
  const base64 = readFileSync(path).toString("base64");
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], "copied.png", { type: "image/png" }));
    document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, base64);
}

/** Waits until an <img> has actually loaded a real image (not a broken link). */
export async function expectImageLoaded(img: Locator) {
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
}

/**
 * How far a dropdown's arrow sits in from the box's right edge, in CSS pixels: the gap between the
 * rightmost dark pixel of its screenshot (the arrow; the border is light) and the edge.
 */
export async function dropdownArrowInset(page: Page, select: Locator): Promise<number> {
  const png = (await select.screenshot()).toString("base64");
  const box = (await select.boundingBox())!;
  return page.evaluate(
    async ({ png, width }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, img.width, img.height);
      let right = -1;
      for (let y = 0; y < img.height; y++)
        for (let x = img.width - 1; x > right; x--) {
          const i = (y * img.width + x) * 4;
          if (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2] < 140) right = x;
        }
      const scale = img.width / width;
      return (img.width - 1 - right) / scale;
    },
    { png, width: box.width },
  );
}
