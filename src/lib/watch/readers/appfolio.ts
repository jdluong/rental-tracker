import { capture, parseCount, parseRent, textOf } from "../html";
import type { WatchUnit } from "../types";
import { readDogs, readLaundry } from "../wording";

/** "4402 Mammoth Ave - 8, Sherman Oaks, CA 91423" → the address without the unit, and the unit. */
export function splitAppfolioAddress(full: string): { address: string; unit: string | null } {
  const parts = full.split(",").map((p) => p.trim());
  // "10776 Rose Ave., 13, Los Angeles, CA 90034": the unit is a part of its own.
  if (parts.length >= 4) {
    const [street, unit, ...rest] = parts;
    return { address: [street, ...rest].join(", "), unit: unit.replace(/^(apt|unit|#)\.?\s*/i, "") };
  }
  // "... Ave - 8" or "... Ave #303"
  const m = /^(.*?)(?:\s+-\s+|\s*#\s*)(\S+)$/.exec(parts[0]);
  return m ? { address: [m[1], ...parts.slice(1)].join(", "), unit: m[2] } : { address: full.trim(), unit: null };
}

/**
 * Any AppFolio company's listings page, e.g. https://sternproperty.appfolio.com/listings.
 *
 * Laundry and dogs come from the card alone: AppFolio's robots.txt allows /listings but not the units'
 * own pages (/listings/detail/...). The card cuts long text off, so laundry is sometimes "not stated".
 */
export const appfolioReader =
  (listingsUrl: string) =>
  (html: string): WatchUnit[] => {
    const units = new Map<string, WatchUnit>();
    for (const card of html.split(/<div class="listing-item result/).slice(1)) {
      const key = capture(card, /href="\/listings\/detail\/([\w-]+)"/);
      const fullAddress = textOf(capture(card, /js-listing-address">([\s\S]*?)<\/span>/) ?? "");
      if (!key || !fullAddress || units.has(key)) continue;
      const fact = (label: string) =>
        textOf(capture(card, new RegExp(`<dt[^>]*>${label}</dt>\\s*<dd[^>]*>([\\s\\S]*?)</dd>`, "i")) ?? "");
      const bedBath = fact("Bed / Bath");
      const beds = capture(bedBath, /([\d.]+) bd/i);
      const baths = capture(bedBath, /([\d.]+) ba/i);
      const photo = capture(card, /data-original="([^"]+)"/);
      const description = textOf(capture(card, /js-listing-description">([\s\S]*?)<\/p>/) ?? "");
      const amenities = textOf(capture(card, /Amenities:([\s\S]*?)(?:<br|<\/p>)/) ?? "");
      const pets = textOf(capture(card, /Pet Policy:([\s\S]*?)<\/p>/) ?? "");
      units.set(key, {
        key,
        url: new URL(`/listings/detail/${key}`, listingsUrl).toString(),
        ...splitAppfolioAddress(fullAddress),
        rent: parseRent(fact("Rent")),
        beds: beds ? Number(beds) : /studio/i.test(bedBath) ? 0 : null,
        baths: baths ? Number(baths) : null,
        sqft: parseCount(fact("Square Feet")),
        photoUrl: photo ? textOf(photo) : null,
        laundry: readLaundry(amenities, description),
        // The pet policy is a field of its own; only without one does the rest of the card count.
        dogs: readDogs(pets) ?? readDogs(amenities, description),
        lat: null,
        lng: null,
      });
    }
    return [...units.values()];
  };
