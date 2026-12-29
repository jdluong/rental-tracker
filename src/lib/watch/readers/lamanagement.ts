import { capture, parseCount, parseRent, textOf } from "../html";
import type { UnitPageDetails, WatchUnit } from "../types";
import { readDogs, readLaundry } from "../wording";

const ORIGIN = "https://www.lamanagement.org";

/**
 * LA Management (a Wix site): each listing is a photo, "$2,895 mo", "Sq Ft:", 1003, a title with the beds
 * and baths, an address, and a link. Read by that text and order, since Wix's class names are generated.
 */
export function readLaManagement(page: string): WatchUnit[] {
  const html = page.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  const units = new Map<string, WatchUnit>();
  // Every listing starts at its rent; its photo comes just before that. (The photo's own link is a
  // leftover that names the same unit on every listing, so the link after the rent is the one to use.)
  const starts = [...html.matchAll(/>\s*(\$[\d,]+)\s*(?:\/\s*)?mo\b/gi)];
  starts.forEach((start, i) => {
    const body = html.slice(start.index + 1, starts[i + 1]?.index);
    const before = html.slice(i ? starts[i - 1].index : 0, start.index);
    const slug = capture(body, /href="https:\/\/www\.lamanagement\.org\/properties\/([^"]+)"/);
    const listing = textOf(body.slice(0, body.search(/<a\b[^>]*href="[^"]*\/properties\//)));
    const title = textOf(capture(body, /<h2[^>]*>([\s\S]*?)<\/h2>/) ?? "");
    const address = title && capture(listing.slice(listing.indexOf(title) + title.length), /(\d[^$]*?, [A-Z]{2} \d{5})/);
    if (!slug || !address || units.has(slug)) return;
    const beds = capture(title, /(\d+) ?(?:Bed|BR|BD)/i);
    const baths = capture(title, /([\d.]+) ?Ba/i);
    const photo = [...before.matchAll(/https:\/\/static\.wixstatic\.com\/media\/([\w~.]+)\/v1\//g)].at(-1)?.[1];
    units.set(slug, {
      key: slug,
      url: `${ORIGIN}/properties/${slug}`,
      address,
      unit: null,
      rent: parseRent(start[1]),
      beds: beds ? Number(beds) : /\bstudio\b/i.test(title) ? 0 : null,
      baths: baths ? Number(baths) : null,
      sqft: parseCount(capture(listing, /Sq Ft:\s*([\d,]+)/i)),
      // Wix resizes on request; the page itself only asks for a small one.
      photoUrl: photo ? `https://static.wixstatic.com/media/${photo}/v1/fill/w_1200,h_800,al_c,q_85/photo.jpg` : null,
      laundry: readLaundry(title),
      dogs: readDogs(title),
      lat: null,
      lng: null,
    });
  });
  return [...units.values()];
}

/** The description ("Located at 1400 Camden Avenue, #301 ..."), pets and features. */
export function readLaManagementUnitPage(html: string): UnitPageDetails {
  // Each text block is its own item, so wording can't run from one into the next.
  const text = textOf(html.replace(/<\/(p|h2)>/gi, " | "));
  const details = capture(text, /\bDescription \|([\s\S]*?)(?:\| Viewing Request|$)/);
  if (!details) throw new Error("The unit page has no description");
  const unit = capture(details, /Located at [^|]*?\|?[^|]*?#\s*([\w-]+)/i);
  return { laundry: readLaundry(details), dogs: readDogs(details), ...(unit ? { unit } : {}) };
}
