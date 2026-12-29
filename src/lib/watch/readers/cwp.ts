import { capture, parseRent, textOf } from "../html";
import type { UnitPageDetails, WatchUnit } from "../types";
import { readDogs, readLaundry } from "../wording";

const ORIGIN = "https://rentcwp.com";

/** Century West (CWP): one card per unit; laundry and pets are only on the unit's own page. */
export function readCwp(html: string): WatchUnit[] {
  const units = new Map<string, WatchUnit>();
  for (const card of html.split(/<div class="card itemlist/).slice(1)) {
    const path = capture(card, /href=['"](\/apartment-for-rent\/[^'"\s]+\/\d+)['"]/);
    const address = capture(card, /<h5 class="card-text">([\s\S]*?)<\/h5>/);
    if (!path || !address) continue;
    const key = path.slice(path.lastIndexOf("/") + 1);
    if (units.has(key)) continue;
    // "832 3rd Street, #302<br />Santa Monica, CA 90403"
    const [line = "", city = ""] = address.split(/<br\s*\/?>/i).map(textOf);
    const [street, unit] = line.split("#");
    const facts = textOf(capture(card, /<div class="card-footer">([\s\S]*?)<a /) ?? "");
    const beds = capture(facts, /(\d+) Bedrooms?/i);
    const baths = capture(facts, /([\d.]+) Baths?/i);
    const photo = capture(card, /<img src=['"]([^'"]+)['"]/);
    units.set(key, {
      key,
      url: ORIGIN + path,
      address: `${street.replace(/[\s,]+$/, "")}, ${city}`,
      unit: unit?.trim() || null,
      rent: parseRent(facts),
      beds: beds ? Number(beds) : /\b(Single|Studio)\b/i.test(facts) ? 0 : null,
      baths: baths ? Number(baths) : null,
      sqft: null,
      photoUrl: photo ? new URL(photo, ORIGIN).toString() : null,
      laundry: null,
      dogs: null,
      lat: null,
      lng: null,
    });
  }
  return [...units.values()];
}

/** The description, features and pet policy; the rest of the page (its search form, other units) is ignored. */
export function readCwpUnitPage(html: string): UnitPageDetails {
  const details = capture(html, /<h4>Description<\/h4>([\s\S]*?)REQUEST A TOUR/i);
  if (!details) throw new Error("The unit page has no description");
  // Each feature is its own item, so wording can't run from one into the next.
  const text = textOf(details.replace(/<\/(li|p|h4)>/gi, " | "));
  return { laundry: readLaundry(text), dogs: readDogs(text) };
}
