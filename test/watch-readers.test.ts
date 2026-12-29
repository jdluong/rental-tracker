import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CRITERIA, meetsCriteria, notStated } from "@/lib/watch/criteria";
import { appfolioReader, splitAppfolioAddress } from "@/lib/watch/readers/appfolio";
import { readCwp, readCwpUnitPage } from "@/lib/watch/readers/cwp";
import { readLaManagement, readLaManagementUnitPage } from "@/lib/watch/readers/lamanagement";
import { readRst } from "@/lib/watch/readers/rst";
import type { WatchUnit } from "@/lib/watch/types";
import { readDogs, readLaundry } from "@/lib/watch/wording";

// The sites' real pages, saved Dec 29, 2026 (see test/fixtures/watch/README.md).
const page = (name: string) => readFileSync(`test/fixtures/watch/${name}.html`, "utf8");
const at = (units: WatchUnit[], address: string, unit: string | null = null) =>
  units.find((u) => u.address.startsWith(address) && (unit === null || u.unit === unit));

describe("W1: Century West (CWP)", () => {
  const units = readCwp(page("cwp-listings"));

  it("W1: reads each available unit once, with its facts", () => {
    expect(units).toHaveLength(21);
    expect(new Set(units.map((u) => u.key)).size).toBe(21);
    expect(units.find((u) => u.key === "1033")).toEqual({
      key: "1033",
      url: "https://rentcwp.com/apartment-for-rent/brentwood-2-beds-1.5-baths/1033",
      address: "11676 Chenault Street, Los Angeles, CA 90049",
      unit: "28",
      rent: 2795,
      beds: 2,
      baths: 1.5,
      sqft: null,
      photoUrl: "https://rentcwp.com/pictures/large/bcode/che116-01.jpg?updated=20261204021541",
      laundry: null,
      dogs: null,
      lat: null,
      lng: null,
    });
    expect(at(units, "12340 Rochester Ave", "104")).toMatchObject({ beds: 0, baths: 1, rent: 1695 });
  });

  it("W1: a card repeated on the page is one unit", () => {
    const html = page("cwp-listings");
    expect(readCwp(html + html)).toHaveLength(21);
  });

  it.each([
    ["2188", { laundry: "no", dogs: "yes" }], // "On site laundry room", "Pet Friendly"
    ["1028", { laundry: "no", dogs: "yes" }], // only its description says "on-site laundry"
    ["1466", { laundry: null, dogs: "yes" }], // says nothing about laundry
    ["1197", { laundry: null, dogs: "yes" }], // only the pet policy: "Pets are allowed with prior approval"
  ])("W1: unit page %s states laundry and dogs", (id, expected) => {
    expect(readCwpUnitPage(page(`cwp-unit-${id}`))).toEqual(expected);
  });

  it("W1: a unit page without its details is an error, not 'not stated'", () => {
    expect(() => readCwpUnitPage("<html><body>Page not found</body></html>")).toThrow();
  });
});

describe("W1: AppFolio (Stern)", () => {
  const units = appfolioReader("https://sternproperty.appfolio.com/listings")(page("stern-listings"));

  it("W1: reads every unit with its facts, laundry and dogs from the card", () => {
    expect(units).toHaveLength(43);
    expect(at(units, "148 S Maple Dr")).toMatchObject({
      url: expect.stringMatching(/^https:\/\/sternproperty\.appfolio\.com\/listings\/detail\/[\w-]{36}$/),
      address: "148 S Maple Dr, Beverly Hills, CA 90212",
      unit: "C",
      rent: 3595,
      beds: 2,
      baths: 2,
      sqft: 1200,
      photoUrl: expect.stringMatching(/^https:\/\/images\.cdn\.appfolio\.com\/sternproperty\//),
      laundry: "yes",
      dogs: "yes",
    });
    expect(at(units, "1221 N Sweetzer")).toMatchObject({ beds: 0, laundry: "no" }); // "Laundry Facilities"
    expect(at(units, "3900 W 1st St")).toMatchObject({ laundry: "yes", dogs: "no" }); // "Dogs not allowed"
    expect(at(units, "1828 Prosser")).toMatchObject({ dogs: "yes" }); // "Small dogs allowed"
    expect(at(units, "1623 N. Formosa")).toMatchObject({ rent: 1898 }); // "$1,897.50"
    expect(at(units, "335 N. Orange Grove")).toMatchObject({ sqft: null });
  });

  it("W1: an amenity list cut off at the laundry is not stated, never a guess", () => {
    expect(at(units, "10760 Rose")).toMatchObject({ laundry: null }); // "..., Laundry..."
    expect(at(units, "338 N Mariposa")).toMatchObject({ laundry: null }); // "..., In-..."
  });

  it("W1: links go to the company whose page was read", () => {
    const other = appfolioReader("https://acme.appfolio.com/listings")(page("stern-listings"));
    expect(other[0].url).toMatch(/^https:\/\/acme\.appfolio\.com\/listings\/detail\//);
  });

  it.each([
    ["4402 Mammoth Ave - 8, Sherman Oaks, CA 91423", "4402 Mammoth Ave, Sherman Oaks, CA 91423", "8"],
    ["10776 Rose Ave., 13, Los Angeles, CA 90034", "10776 Rose Ave., Los Angeles, CA 90034", "13"],
    ["1828 Prosser Ave #303, Los Angeles, CA 90025", "1828 Prosser Ave, Los Angeles, CA 90025", "303"],
    ["14450 1/2 Dickens St, Sherman Oaks, CA 91423", "14450 1/2 Dickens St, Sherman Oaks, CA 91423", null],
  ])("W1: splits the unit from %s", (full, address, unit) => {
    expect(splitAppfolioAddress(full)).toEqual({ address, unit });
  });
});

describe("W1: RST", () => {
  const units = readRst(page("rst-search"));

  it("W1: reads every building's units with their coordinates", () => {
    expect(units).toHaveLength(46);
    expect(at(units, "1550 Centinela")).toMatchObject({
      url: "https://rstrents.com/detail/1550-centinela-ave-los-angeles-CA-90025/6a3ad37f7bbe9a1418ab441d",
      address: "1550 Centinela Ave, Los Angeles, CA 90025",
      unit: "210",
      rent: 2795,
      beds: 2,
      baths: 1.5,
      sqft: null,
      photoUrl: expect.stringMatching(/^https:\/\/cdn\.it49\.com\//),
      laundry: "no", // the building's "Laundry Facilities"
      dogs: null,
      lat: 34.0381,
    });
    expect(at(units, "175-181 N. Sycamore")).toMatchObject({ laundry: "yes" }); // "Washer/Dryer in Unit"
    expect(at(units, "3709 Midvale")).toMatchObject({ dogs: "yes" }); // "A cat or a small dog will be considered"
    expect(at(units, "820 Cory Drive")).toMatchObject({ dogs: "no" }); // "firm no pet policy"
    expect(at(units, "1219 Barry Ave")).toMatchObject({ dogs: "no" }); // "Cats OK with deposit"
    expect(at(units, "1242 Barrington")).toMatchObject({
      address: "1242 Barrington Avenue, Los Angeles, CA 90025",
      unit: "307",
    });
  });

  it("W1: a page without its data has no units", () => {
    expect(readRst("<html></html>")).toEqual([]);
  });
});

describe("W1: LA Management", () => {
  const units = readLaManagement(page("lamanagement-properties"));

  it("W1: reads each listing's text, link and photo", () => {
    expect(units.map((u) => [u.address, u.rent, u.beds, u.baths, u.sqft])).toEqual([
      ["1400 Camden Ave, Los Angeles, CA 90025", 2895, 2, 2, 1003],
      ["3721 Midvale Ave, Los Angeles, CA 90034", 1850, 1, 1, 506],
      ["1812 Corinth Ave, Los Angeles, CA 90025", 5300, 4, 3, 1927],
      ["1457 S Westgate Ave, Los Angeles, CA 90025", 2595, 2, 1, 855],
    ]);
    expect(units[0].url).toBe(
      "https://www.lamanagement.org/properties/westwood%2Fwest-la-xlarge-2-bedroom-2-bath-%2B-balcony-%26-2-car-parking",
    );
    expect(units[0].photoUrl).toMatch(/^https:\/\/static\.wixstatic\.com\/media\/a2761f_2abc3befa9ce/);
    expect(new Set(units.map((u) => u.photoUrl)).size).toBe(4);
  });

  it("W1: the unit page gives the unit number, laundry and dogs", () => {
    // "Shared Laundry Room" and "Cat Ok".
    expect(readLaManagementUnitPage(page("lamanagement-unit-camden"))).toEqual({
      unit: "301",
      laundry: "no",
      dogs: "no",
    });
  });
});

describe("W2: laundry wording", () => {
  it.each([
    "In-unit laundry",
    "In Unit Washer & Dryer",
    "In-Unit Was...",
    "Washer/Dryer in Unit",
    "Washer and Dryer in the Unit!",
    "Laundry Room, Dishwasher, In-Unit Washer/Dryer",
    "In‑unit washer",
  ])("W2: %s is in-unit laundry", (text) => expect(readLaundry(text)).toBe("yes"));

  it.each([
    "On site laundry room",
    "Gated building with on-site laundry",
    "shared laundry facility",
    "Laundry on premises",
    "laundry on premise",
    "laundry on-site",
    "Laundry Facilities",
    "In‐building laundry room",
    "Community laundry",
    "coin-operated laundry",
    "No in-unit laundry",
    "Washer/dryer hookups in unit, shared laundry room",
  ])("W2: %s is no in-unit laundry", (text) => expect(readLaundry(text)).toBe("no"));

  it.each(["Dishwasher, Laundry...", "There are washer & dryer hookups", "Dishwasher, Pool", "", null])(
    "W2: %s doesn't state it",
    (text) => expect(readLaundry(text)).toBeNull(),
  );
});

describe("W2: dogs wording", () => {
  it.each([
    "Pet Friendly",
    "Pets are allowed with prior approval",
    "Cats allowed, Dogs allowed",
    "Cats allowed, Small dogs allowed",
    "Allows cats, Allows large dogs",
    "Dogs and cats welcome",
    "Dogs OK, no dogs over 50 lbs",
    "Pets allowed, no pet rent",
  ])("W2: %s allows dogs", (text) => expect(readDogs(text)).toBe("yes"));

  it.each([
    "No pets",
    "No pets allowed",
    "Cats not allowed, Dogs not allowed",
    "Pets are not allowed",
    "Pets allowed: cats only",
    "Pet friendly, no dogs",
    "Cat Ok",
    "We will accept a cat",
  ])("W2: %s doesn't allow dogs", (text) => expect(readDogs(text)).toBe("no"));

  it.each(["Near a dog park", "Hardwood floors", ""])("W2: %s doesn't state it", (text) =>
    expect(readDogs(text)).toBeNull(),
  );
});

describe("W2: criteria", () => {
  const unit = { address: "1 Main St, Los Angeles, CA 90034", beds: 2, baths: 1.5, rent: 3800, laundry: "yes", dogs: "yes" } as const;

  it("W2: keeps a unit right at the limits", () => {
    expect(meetsCriteria(unit)).toBe(true);
  });

  it.each([
    [{ beds: 1 }],
    [{ beds: 3 }],
    [{ beds: null }],
    [{ baths: 1 }],
    [{ baths: null }],
    [{ rent: 3801 }],
    [{ rent: null }],
    [{ dogs: "no" as const }],
    [{ laundry: "no" as const }],
  ])("W2: leaves out a unit with %o", (over) => {
    expect(meetsCriteria({ ...unit, ...over })).toBe(false);
  });

  it("W2: keeps the ZIP codes from Culver City to Sawtelle and Century City, and no others", () => {
    const kept = (zip: string) => meetsCriteria({ ...unit, address: `90210 Main St, Los Angeles, CA ${zip}` });
    expect(CRITERIA.zips.filter(kept)).toEqual(
      ["90025", "90034", "90035", "90064", "90066", "90067", "90230", "90232"],
    );
    // North Hollywood, Encino, Beverly Hills, Brentwood, Westwood, Santa Monica
    expect(["91601", "91436", "90212", "90049", "90024", "90404"].filter(kept)).toEqual([]);
    expect(kept("90034-1234")).toBe(true);
  });

  it("W2: keeps an address without a ZIP code", () => {
    expect(meetsCriteria({ ...unit, address: "10760 Rose Ave, Los Angeles" })).toBe(true);
  });

  it("W2: keeps and marks what the site doesn't state", () => {
    expect(meetsCriteria({ ...unit, dogs: null, laundry: null })).toBe(true);
    expect(notStated({ dogs: null, laundry: null })).toEqual(["Dogs: not stated", "Laundry: not stated"]);
    expect(notStated({ dogs: "yes", laundry: null })).toEqual(["Laundry: not stated"]);
    expect(notStated({ dogs: "yes", laundry: "yes" })).toEqual([]);
  });
});
