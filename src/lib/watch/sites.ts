import { appfolioReader } from "./readers/appfolio";
import { readCwp, readCwpUnitPage } from "./readers/cwp";
import { readLaManagement, readLaManagementUnitPage } from "./readers/lamanagement";
import { readRst } from "./readers/rst";
import type { WatchSite } from "./types";

const STERN = "https://sternproperty.appfolio.com/listings";

/**
 * The watched sites (W1). Each site's robots.txt allows the pages read here (checked Dec 29, 2026);
 * check it before adding a site or a page.
 */
export const WATCH_SITES: WatchSite[] = [
  {
    id: "cwp",
    company: "Century West (CWP)",
    listingsUrl: "https://rentcwp.com/apartments-for-rent",
    photoHosts: ["rentcwp.com"],
    read: readCwp,
    readUnitPage: readCwpUnitPage,
  },
  {
    id: "stern",
    company: "Stern",
    listingsUrl: STERN,
    photoHosts: ["images.cdn.appfolio.com"],
    read: appfolioReader(STERN),
  },
  {
    id: "rst",
    company: "RST",
    listingsUrl: "https://rstrents.com/search",
    photoHosts: ["cdn.it49.com"],
    read: readRst,
  },
  {
    id: "lamanagement",
    company: "LA Management",
    listingsUrl: "https://www.lamanagement.org/properties",
    photoHosts: ["static.wixstatic.com"],
    read: readLaManagement,
    readUnitPage: readLaManagementUnitPage,
  },
];

export const companyName = (siteId: string) => WATCH_SITES.find((s) => s.id === siteId)?.company ?? siteId;
