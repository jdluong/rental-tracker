import type { WatchUnit } from "./types";

/** W2: what counts as a match. Fixed in code for now (settings come with W8). */
export const CRITERIA = {
  beds: 2,
  minBaths: 1.5,
  maxRent: 3800,
  /** Culver City to Sawtelle and Century City, and what's between them. */
  zips: ["90025", "90034", "90035", "90064", "90066", "90067", "90230", "90232"],
};

/** Whether an address is in the area. One without a ZIP code is kept, to judge by eye. */
export function inArea(address: string): boolean {
  const zip = /\b(\d{5})(?:-\d{4})?\s*$/.exec(address)?.[1];
  return !zip || CRITERIA.zips.includes(zip);
}

/** Whether nothing the site says rules the unit out. Laundry or dogs "not stated" is kept. */
export function meetsCriteria(u: Pick<WatchUnit, "address" | "beds" | "baths" | "rent" | "laundry" | "dogs">): boolean {
  return (
    inArea(u.address) &&
    u.beds === CRITERIA.beds &&
    u.baths !== null &&
    u.baths >= CRITERIA.minBaths &&
    u.rent !== null &&
    u.rent <= CRITERIA.maxRent &&
    u.laundry !== "no" &&
    u.dogs !== "no"
  );
}

/** The markers for what to check on the site, e.g. "Laundry: not stated". */
export function notStated(u: Pick<WatchUnit, "laundry" | "dogs">): string[] {
  return [...(u.dogs === null ? ["Dogs: not stated"] : []), ...(u.laundry === null ? ["Laundry: not stated"] : [])];
}
