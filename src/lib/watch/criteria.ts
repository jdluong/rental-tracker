import type { WatchUnit } from "./types";

/** W2: what counts as a match. Fixed in code for now (settings come with W8). */
export const CRITERIA = { beds: 2, minBaths: 1.5, maxRent: 3800 } as const;

/** Whether nothing the site says rules the unit out. Laundry or dogs "not stated" is kept. */
export function meetsCriteria(u: Pick<WatchUnit, "beds" | "baths" | "rent" | "laundry" | "dogs">): boolean {
  return (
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
