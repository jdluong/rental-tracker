import { describe, expect, it } from "vitest";
import { mergeFieldsForCopy, mergeLabelsForCopy, renewDefinitions } from "@/lib/copy-listing";
import { findMatchingListing, normalizeAddress, normalizeListingUrl, normalizeUnit } from "@/lib/listings";
import type { FieldDef } from "@/lib/fields";
import type { LabelDef } from "@/lib/labels";

describe("C4: matching a listing already in the target", () => {
  it("normalizes links: scheme, www, case of the host, trailing slash, fragment and tracking parameters", () => {
    const a = normalizeListingUrl("https://www.Zillow.com/homedetails/123/?utm_source=share&b=2&a=1#photos");
    expect(a).toBe("zillow.com/homedetails/123?a=1&b=2");
    expect(normalizeListingUrl("zillow.com/homedetails/123?a=1&b=2")).toBe(a);
    // A different path or a meaningful parameter is a different listing.
    expect(normalizeListingUrl("zillow.com/homedetails/124?a=1&b=2")).not.toBe(a);
    expect(normalizeListingUrl("zillow.com/homedetails/123?a=1&b=3")).not.toBe(a);
    expect(normalizeListingUrl("")).toBeNull();
    expect(normalizeListingUrl(null)).toBeNull();
  });

  it("normalizes addresses and units", () => {
    expect(normalizeAddress("123 Main Street, San Francisco, CA")).toBe(normalizeAddress("123  main st. san francisco ca"));
    expect(normalizeAddress("10 North Elm Avenue")).toBe("10 n elm ave");
    expect(normalizeUnit("Apt #4B")).toBe("4b");
    expect(normalizeUnit("#4b")).toBe("4b");
    expect(normalizeUnit("Unit 4-B")).toBe("4b");
    expect(normalizeUnit(null)).toBe("");
  });

  it("finds a listing with the same link, or the same address and unit", () => {
    const others = [
      { address: "1 Oak St", unit: null, url: "https://craigslist.org/apa/1.html", title: "byUrl" },
      { address: "9 Pine Ave", unit: "2", url: null, title: "byAddress" },
    ];
    expect(findMatchingListing({ address: "x", unit: null, url: "craigslist.org/apa/1.html" }, others)).toMatchObject({
      listing: { title: "byUrl" },
      reason: "url",
    });
    expect(findMatchingListing({ address: "9 Pine Avenue", unit: "#2", url: "https://a.b/c" }, others)).toMatchObject({
      listing: { title: "byAddress" },
      reason: "address",
    });
    expect(findMatchingListing({ address: "9 Pine Avenue", unit: "3", url: null }, others)).toBeNull();
    expect(findMatchingListing({ address: "9 Pine Avenue", unit: null, url: null }, others)).toBeNull();
  });
});

const parking: FieldDef = { id: "f_park01", name: "Parking", type: "choice", options: ["none", "garage"], visible: true };
const pets: FieldDef = { id: "f_pets01", name: "Pets", type: "multi_choice", options: ["cats", "dogs"], visible: false };
const notesF: FieldDef = { id: "f_note01", name: "Landlord", type: "text", visible: true };

describe("C4: carrying values and labels into the target", () => {
  it("adds copies of missing fields (options, visibility) and leaves fields without a value behind", () => {
    const r = mergeFieldsForCopy([parking, pets, notesF], [], { f_park01: "garage", f_pets01: ["dogs"] });
    expect(r.fields.map((f) => ({ ...f, id: undefined }))).toEqual([
      { name: "Parking", type: "choice", options: ["none", "garage"], visible: true },
      { name: "Pets", type: "multi_choice", options: ["cats", "dogs"], visible: false },
    ]);
    expect(r.fields.map((f) => f.id)).not.toContain("f_park01");
    expect(r.values).toEqual({ [r.fields[0].id]: "garage", [r.fields[1].id]: ["dogs"] });
    expect(r.added).toEqual(["Parking", "Pets"]);
  });

  it("reuses a field with the same name (any case) and type, adding a missing choice and using the target's spelling", () => {
    const target: FieldDef[] = [{ id: "f_tgt001", name: "pets", type: "multi_choice", options: ["Cats"], visible: true }];
    const r = mergeFieldsForCopy([pets], target, { f_pets01: ["cats", "dogs"] });
    expect(r.fields).toEqual([{ ...target[0], options: ["Cats", "dogs"] }]);
    expect(r.values).toEqual({ f_tgt001: ["Cats", "dogs"] });
    // The input isn't changed.
    expect(target[0].options).toEqual(["Cats"]);
  });

  it("adds a separate field when the name is taken by another type", () => {
    const target: FieldDef[] = [{ id: "f_tgt001", name: "Parking", type: "text", visible: true }];
    const r = mergeFieldsForCopy([parking], target, { f_park01: "none" });
    expect(r.fields.map((f) => f.name)).toEqual(["Parking", "Parking (Choice (one))"]);
    expect(r.values).toEqual({ [r.fields[1].id]: "none" });
  });

  it("matches labels by name and adds missing ones with their color", () => {
    const src: LabelDef[] = [
      { id: "lb_a00001", name: "Toured", color: "green" },
      { id: "lb_b00001", name: "Applied", color: "blue" },
      { id: "lb_c00001", name: "Pass", color: "red" },
    ];
    const target: LabelDef[] = [{ id: "lb_t00001", name: "toured", color: "pink" }];
    const r = mergeLabelsForCopy(src, target, ["lb_a00001", "lb_b00001", "lb_gone01"]);
    expect(r.labels.map((l) => [l.name, l.color])).toEqual([
      ["toured", "pink"],
      ["Applied", "blue"],
    ]);
    expect(r.labelIds).toEqual(["lb_t00001", r.labels[1].id]);
    expect(r.labels[1].id).not.toBe("lb_b00001");
  });
});

describe("C3: new ids for a duplicated collection", () => {
  it("gives fields and labels new ids and remaps values and label ids, dropping stale keys", () => {
    const labels: LabelDef[] = [{ id: "lb_a00001", name: "Toured", color: "green" }];
    const r = renewDefinitions([parking, pets], labels);
    expect(r.fields.map((f) => f.id)).not.toContain(parking.id);
    expect(r.fields.map((f) => ({ ...f, id: undefined }))).toEqual([parking, pets].map((f) => ({ ...f, id: undefined })));
    expect(r.values({ f_park01: "none", f_stale1: "x" })).toEqual({ [r.fields[0].id]: "none" });
    expect(r.labelIds(["lb_a00001", "lb_gone01"])).toEqual([r.labels[0].id]);
    expect(r.labels[0].id).not.toBe("lb_a00001");
  });
});
