/** Property manager watch (W1–W5): what a site reader gives, and what a check reports. */

/** What a site says about something: yes, no, or nothing (null: "not stated"). */
export type Stated = "yes" | "no" | null;

/** One unit as read from a property manager's site (W1). */
export interface WatchUnit {
  /** The site's own id for the unit. With the site's id, it's how a unit is remembered (W5). */
  key: string;
  url: string;
  address: string;
  unit: string | null;
  rent: number | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  photoUrl: string | null;
  laundry: Stated;
  dogs: Stated;
  lat: number | null;
  lng: number | null;
}

/** What a unit's own page adds to its listings-page entry. */
export type UnitPageDetails = Partial<Pick<WatchUnit, "laundry" | "dogs" | "unit">>;

export interface WatchSite {
  /** Stored with each match; never change one that has shipped. */
  id: string;
  company: string;
  listingsUrl: string;
  /** The hosts this site's photos come from; photos anywhere else are not fetched. */
  photoHosts: string[];
  /** Reads the listings page into units. */
  read: (html: string) => WatchUnit[];
  /**
   * Reads a unit's own page, asked for only when the listings page doesn't state laundry or dogs and
   * the unit otherwise matches. Left out where robots.txt disallows the page or it adds nothing.
   */
  readUnitPage?: (html: string) => UnitPageDetails;
}

/** A saved match, as shown on the Review page (W4). */
export interface WatchMatch extends WatchUnit {
  id: string;
  site: string;
}

/** A match with its company's name, looked up on the server so the readers stay out of the browser. */
export type ReviewMatch = WatchMatch & { company: string };

/** One site's line after a check (W3). */
export interface SiteReport {
  site: string;
  company: string;
  status: "ok" | "blocked" | "error";
  unitsRead: number;
  /** Units listed now that meet the criteria, including ones already added or deleted. */
  matches: number;
  /** Matches this check put on the Review page. */
  newMatches: number;
  note?: string;
}
