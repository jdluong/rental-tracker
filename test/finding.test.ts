import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  clearedFindState,
  DEFAULT_FIND,
  findListings,
  readFindState,
  type FindState,
} from "@/lib/finding";
import { fields, labels, listing } from "./components/fixtures";
import type { CollectionListing } from "@/lib/listings";

const state = (over: Partial<FindState> = {}): FindState => ({ ...DEFAULT_FIND, ...over });
const find = (ls: CollectionListing[], over: Partial<FindState> = {}) =>
  findListings(ls, state(over), fields, labels).map((l) => l.address);

// Given newest added first, as the database returns them.
const cheap = listing({
  address: "1 Cheap St",
  price: 2000,
  beds: 1,
  propertyType: "apartment",
  availableDate: "2027-01-01",
  addedAt: "2026-11-03T10:00:00Z",
  createdAt: "2026-11-03T10:00:00Z",
  values: { f_park01: "street", f_laun01: true, f_pets01: ["cats"], f_comm01: 40 },
  labelIds: ["lb_tour01"],
  notes: "Landlord seemed nice",
});
const mid = listing({
  address: "2 Middle Ave",
  price: 3400,
  beds: 2,
  propertyType: "condo",
  availableDate: "2027-02-15",
  addedAt: "2026-11-02T10:00:00Z",
  createdAt: "2026-11-01T09:00:00Z",
  values: { f_park01: "garage", f_laun01: false, f_pets01: ["dogs"], f_comm01: 20 },
  labelIds: ["lb_appl01"],
  isFavorite: true,
});
const pricey = listing({
  address: "3 Pricey Blvd",
  price: 4800,
  beds: 3,
  propertyType: "house",
  availableDate: null,
  addedAt: "2026-11-01T10:00:00Z",
  createdAt: "2026-11-02T10:00:00Z",
  values: { f_park01: "garage", f_comm01: 25 },
  labelIds: ["lb_appl01", "lb_nope01"],
  description: "Huge yard, south-facing",
});
const noPrice = listing({ address: "4 Mystery Ln", price: null, beds: null, addedAt: "2026-10-31T10:00:00Z" });
const all = [cheap, mid, pricey, noPrice];

describe("S1: filter", () => {
  it("with nothing set, shows everything in the given order (newest added first)", () => {
    expect(find(all)).toEqual(["1 Cheap St", "2 Middle Ave", "3 Pricey Blvd", "4 Mystery Ln"]);
  });

  it("filters by a rent range, inclusive, leaving out listings without a rent", () => {
    expect(find(all, { ranges: { price: { max: "$3,500" } } })).toEqual(["1 Cheap St", "2 Middle Ave"]);
    expect(find(all, { ranges: { price: { min: "3400", max: "4800" } } })).toEqual(["2 Middle Ave", "3 Pricey Blvd"]);
  });

  it("ignores a range bound that isn't a number", () => {
    expect(find(all, { ranges: { price: { min: "cheap" } } })).toHaveLength(4);
  });

  it("filters to favorites only", () => {
    expect(find(all, { favoritesOnly: true })).toEqual(["2 Middle Ave"]);
  });

  it("filters to listings with any of the chosen labels", () => {
    expect(find(all, { labelIds: ["lb_appl01"] })).toEqual(["2 Middle Ave", "3 Pricey Blvd"]);
    expect(find(all, { labelIds: ["lb_tour01", "lb_nope01"] })).toEqual(["1 Cheap St", "3 Pricey Blvd"]);
  });

  it("filters by type and by choice fields, matching any chosen option", () => {
    expect(find(all, { options: { propertyType: ["condo", "house"] } })).toEqual(["2 Middle Ave", "3 Pricey Blvd"]);
    expect(find(all, { options: { "f:f_park01": ["street"] } })).toEqual(["1 Cheap St"]);
    expect(find(all, { options: { "f:f_pets01": ["dogs", "cats"] } })).toEqual(["1 Cheap St", "2 Middle Ave"]);
  });

  it("filters yes/no fields, leaving out listings with no answer", () => {
    expect(find(all, { booleans: { "f:f_laun01": true } })).toEqual(["1 Cheap St"]);
    expect(find(all, { booleans: { "f:f_laun01": false } })).toEqual(["2 Middle Ave"]);
  });

  it("filters by custom number fields and by dates", () => {
    expect(find(all, { ranges: { "f:f_comm01": { max: "25" } } })).toEqual(["2 Middle Ave", "3 Pricey Blvd"]);
    expect(find(all, { ranges: { available: { max: "2027-01-31" } } })).toEqual(["1 Cheap St"]);
    expect(find(all, { ranges: { added: { min: "2026-11-02", max: "2026-11-02" } } })).toEqual(["2 Middle Ave"]);
  });

  it("combines filters: a listing must pass all of them", () => {
    expect(find(all, { ranges: { price: { max: "3500" } }, labelIds: ["lb_appl01"] })).toEqual(["2 Middle Ave"]);
  });

  it("ignores filters on fields the collection no longer has", () => {
    expect(find(all, { options: { "f:f_deleted": ["x"] }, booleans: { "f:f_gone01": true } })).toHaveLength(4);
  });

  it("counts filters that are set, and clearing keeps the sort", () => {
    const s = state({
      favoritesOnly: true,
      labelIds: ["lb_appl01"],
      ranges: { price: { max: "3500" }, beds: { min: "" } },
      sort: { key: "price", dir: "asc" },
    });
    expect(activeFilterCount(s)).toBe(3);
    expect(clearedFindState(s)).toEqual({ ...DEFAULT_FIND, sort: { key: "price", dir: "asc" } });
  });
});

describe("S1/L6: listings no longer available", () => {
  const gone = listing({ address: "5 Gone St", price: 1500, unavailable: true, labelIds: ["lb_appl01"] });

  it("always come last, whatever the sort", () => {
    expect(find([gone, cheap, mid], { sort: { key: "price", dir: "asc" } })).toEqual([
      "1 Cheap St",
      "2 Middle Ave",
      "5 Gone St",
    ]);
  });

  it("are left out of searched or filtered results unless asked for", () => {
    expect(find([gone, mid], { labelIds: ["lb_appl01"] })).toEqual(["2 Middle Ave"]);
    expect(find([gone, mid], { query: "st" })).toEqual([]);
    expect(find([gone, mid], { labelIds: ["lb_appl01"], showUnavailable: true })).toEqual(["2 Middle Ave", "5 Gone St"]);
  });
});

describe("S1: sort", () => {
  it("sorts by rent either way, with listings missing a rent last both ways", () => {
    expect(find(all, { sort: { key: "price", dir: "asc" } })).toEqual([
      "1 Cheap St",
      "2 Middle Ave",
      "3 Pricey Blvd",
      "4 Mystery Ln",
    ]);
    expect(find(all, { sort: { key: "price", dir: "desc" } })).toEqual([
      "3 Pricey Blvd",
      "2 Middle Ave",
      "1 Cheap St",
      "4 Mystery Ln",
    ]);
  });

  it("sorts by custom fields and by date created", () => {
    expect(find(all, { sort: { key: "f:f_comm01", dir: "asc" } })).toEqual([
      "2 Middle Ave",
      "3 Pricey Blvd",
      "1 Cheap St",
      "4 Mystery Ln",
    ]);
    expect(find([cheap, mid, pricey], { sort: { key: "created", dir: "asc" } })).toEqual([
      "2 Middle Ave",
      "3 Pricey Blvd",
      "1 Cheap St",
    ]);
    expect(find([cheap, mid, pricey], { sort: { key: "f:f_park01", dir: "asc" } })).toEqual([
      "2 Middle Ave",
      "3 Pricey Blvd",
      "1 Cheap St",
    ]);
  });

  it("falls back to date added when sorting by a field that's gone", () => {
    expect(find(all, { sort: { key: "f:f_deleted", dir: "asc" } })).toEqual([
      "1 Cheap St",
      "2 Middle Ave",
      "3 Pricey Blvd",
      "4 Mystery Ln",
    ]);
  });
});

describe("S2: search", () => {
  it("matches the address, notes, description, field values and label names, ignoring case", () => {
    expect(find(all, { query: "middle" })).toEqual(["2 Middle Ave"]);
    expect(find(all, { query: "LANDLORD" })).toEqual(["1 Cheap St"]);
    expect(find(all, { query: "yard" })).toEqual(["3 Pricey Blvd"]);
    expect(find(all, { query: "garage" })).toEqual(["2 Middle Ave", "3 Pricey Blvd"]);
    expect(find(all, { query: "toured" })).toEqual(["1 Cheap St"]);
  });

  it("needs every word, anywhere in the listing", () => {
    expect(find(all, { query: "garage applied pass" })).toEqual(["3 Pricey Blvd"]);
    expect(find(all, { query: "garage toured" })).toEqual([]);
  });

  it("doesn't match values of hidden fields", () => {
    const secret = listing({ address: "6 Secret St", values: { f_secr01: "555-0100" } });
    expect(find([secret], { query: "555" })).toEqual([]);
  });
});

describe("S1: remembered state", () => {
  it("reads saved state, filling in what's missing and ignoring what's malformed", () => {
    expect(readFindState({ query: "yard" })).toEqual({ ...DEFAULT_FIND, query: "yard" });
    expect(readFindState({ query: 42 })).toEqual(DEFAULT_FIND);
    expect(readFindState(undefined)).toEqual(DEFAULT_FIND);
  });
});
