import "server-only";
import { meetsCriteria } from "./criteria";
import { BlockedError, fetchPage } from "./fetch";
import type { SiteReport, WatchSite, WatchUnit } from "./types";

/** Unit pages fetched at once, per site. */
const UNIT_PAGES_AT_ONCE = 3;

export interface SiteCheck {
  report: Omit<SiteReport, "newMatches">;
  /** Matches not seen before, to save. */
  found: WatchUnit[];
}

/**
 * Checks one site (W3): reads its listings page, applies the criteria (W2), and reads a unit's own page
 * only when laundry or dogs aren't stated and the unit otherwise matches. `known` holds the keys of units
 * already matched, added or deleted (W5): those are never returned again, nor their pages fetched.
 * Never throws: a site that fails is reported, so it can't stop the others.
 */
export async function checkSite(
  site: WatchSite,
  known: Set<string>,
  fetchHtml: (url: string) => Promise<string> = fetchPage,
): Promise<SiteCheck> {
  const report: SiteCheck["report"] = { site: site.id, company: site.company, status: "ok", unitsRead: 0, matches: 0 };
  let units: WatchUnit[];
  try {
    units = site.read(await fetchHtml(site.listingsUrl));
  } catch (e) {
    if (e instanceof BlockedError) return { report: { ...report, status: "blocked" }, found: [] };
    console.error(`Watch: ${site.id} failed`, e);
    const timedOut = e instanceof Error && e.name === "TimeoutError";
    const note = timedOut ? "The site took too long to answer" : "The site couldn't be read";
    return { report: { ...report, status: "error", note }, found: [] };
  }
  if (units.length === 0) {
    return { report: { ...report, status: "error", note: "No units found; the page may have changed" }, found: [] };
  }

  const candidates = units.filter(meetsCriteria);
  const fresh = candidates.filter((u) => !known.has(u.key));
  const { readUnitPage } = site;
  let blocked = false;
  let unread = 0;
  const found: WatchUnit[] = [];
  const queue = fresh.map((unit, i) => ({ unit, i }));
  const results: (WatchUnit | null)[] = fresh.map(() => null);
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { unit, i } = next;
      if (!readUnitPage || (unit.laundry && unit.dogs)) {
        results[i] = unit;
        continue;
      }
      // Once the site blocks one page, don't ask for more. Units left unread are tried on the next check.
      if (blocked) {
        unread++;
        continue;
      }
      try {
        const page = readUnitPage(await fetchHtml(unit.url));
        results[i] = {
          ...unit,
          unit: unit.unit ?? page.unit ?? null,
          laundry: unit.laundry ?? page.laundry ?? null,
          dogs: unit.dogs ?? page.dogs ?? null,
        };
      } catch (e) {
        unread++;
        if (e instanceof BlockedError) blocked = true;
        else console.error(`Watch: ${unit.url} failed`, e);
      }
    }
  };
  await Promise.all(Array.from({ length: UNIT_PAGES_AT_ONCE }, work));
  for (const u of results) if (u && meetsCriteria(u)) found.push(u);

  return {
    report: {
      ...report,
      status: blocked ? "blocked" : unread ? "error" : "ok",
      unitsRead: units.length,
      matches: candidates.length - fresh.length + found.length,
      ...(unread
        ? { note: `${unread} unit ${unread === 1 ? "page" : "pages"} couldn't be read; the next check tries again` }
        : {}),
    },
    found,
  };
}
