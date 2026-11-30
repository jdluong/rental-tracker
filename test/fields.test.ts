import { describe, expect, it } from "vitest";
import {
  convertValue,
  formatFieldValue,
  newFieldId,
  parseFieldValue,
  parseOptions,
  type FieldDef,
} from "@/lib/fields";
import { fieldInputName, parseListingForm } from "@/lib/listing-form";
import { listingDisplayTitle } from "@/lib/listings";

const def = (over: Partial<FieldDef>): FieldDef => ({ id: "f_abc123", name: "F", type: "text", visible: true, ...over });

describe("F1: field values", () => {
  it("treats empty input as no value", () => {
    for (const type of ["text", "number", "money", "boolean", "choice", "date", "url"] as const)
      expect(parseFieldValue(def({ type, options: ["a"] }), "  ")).toBeUndefined();
    expect(parseFieldValue(def({ type: "multi_choice", options: ["a"] }), [])).toBeUndefined();
  });

  it("parses numbers and money, rejecting junk", () => {
    expect(parseFieldValue(def({ type: "money" }), "$2,400.50")).toBe(2400.5);
    expect(parseFieldValue(def({ type: "number" }), "1.5")).toBe(1.5);
    expect(() => parseFieldValue(def({ type: "number", name: "Size" }), "big")).toThrow("Size: must be a number");
  });

  it("validates choices, dates, booleans and links", () => {
    const parking = def({ type: "choice", name: "Parking", options: ["none", "garage"] });
    expect(parseFieldValue(parking, "garage")).toBe("garage");
    expect(() => parseFieldValue(parking, "valet")).toThrow(/not one of the options/);
    expect(parseFieldValue(def({ type: "multi_choice", options: ["a", "b"] }), ["b", "a", "b"])).toEqual(["b", "a"]);
    expect(parseFieldValue(def({ type: "date" }), "2027-02-28")).toBe("2027-02-28");
    expect(() => parseFieldValue(def({ type: "date" }), "2027-02-30")).toThrow(/date/);
    expect(parseFieldValue(def({ type: "boolean" }), "no")).toBe(false);
    expect(parseFieldValue(def({ type: "url" }), "zillow.com/x")).toBe("https://zillow.com/x");
    expect(() => parseFieldValue(def({ type: "url" }), "javascript:alert(1)")).toThrow(/http/);
  });
});

describe("F1: field helpers", () => {
  it("formats values for display", () => {
    expect(formatFieldValue(def({ type: "money" }), 2400)).toBe("$2,400");
    expect(formatFieldValue(def({ type: "boolean" }), true)).toBe("Yes");
    expect(formatFieldValue(def({ type: "date" }), "2027-01-05")).toBe("Jan 5, 2027");
    expect(formatFieldValue(def({ type: "text" }), undefined)).toBe("");
  });

  it("converts values on type change, dropping ones that no longer fit", () => {
    expect(convertValue(def({ type: "number" }), "700")).toBe(700);
    expect(convertValue(def({ type: "number" }), "big")).toBeUndefined();
    expect(convertValue(def({ type: "text" }), true)).toBe("yes");
    expect(convertValue(def({ type: "choice", options: ["x"] }), "y")).toBeUndefined();
  });

  it("generates unique ids and parses option lists", () => {
    const ids = new Set(Array.from({ length: 200 }, () => newFieldId()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^f_[a-z0-9]{6}$/);
    expect(parseOptions("none, Street,\n garage, street,,")).toEqual(["none", "Street", "garage"]);
  });

  it("V1: titles listings by title, else address and unit", () => {
    expect(listingDisplayTitle({ title: null, address: "1 Main St", unit: "4" })).toBe("1 Main St #4");
    expect(listingDisplayTitle({ title: "Sunny loft", address: "1 Main St", unit: null })).toBe("Sunny loft");
  });
});

describe("L1/L2: listing form validation", () => {
  const parking = def({ id: "f_park01", name: "Parking", type: "choice", options: ["none", "garage"] });
  const pets = def({ id: "f_pets01", name: "Pets", type: "multi_choice", options: ["cats", "dogs"] });

  function form(entries: Record<string, string | string[]>) {
    const fd = new FormData();
    const base = { address: "1 Main St", lat: "37.7", lng: "-122.4", unit: "", title: "", price: "", beds: "", baths: "", sqft: "", propertyType: "", availableDate: "", urls: "", description: "", notes: "" };
    for (const [k, v] of Object.entries({ ...base, ...entries }))
      for (const x of Array.isArray(v) ? v : [v]) fd.append(k, x);
    return fd;
  }

  it("allows no location, but not half of one", () => {
    const none = parseListingForm(form({ lat: "", lng: "" }), []);
    expect(none.ok && none.facts.lat === null && none.facts.lng === null).toBe(true);
    const half = parseListingForm(form({ lat: "37.7", lng: "" }), []);
    expect(half.ok).toBe(false);
    if (!half.ok) expect(half.errors.join()).toMatch(/both latitude and longitude/);
  });

  it("splits values into set and cleared", () => {
    const r = parseListingForm(form({ [fieldInputName(parking.id)]: "garage", [fieldInputName(pets.id)]: [] }), [parking, pets]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.values).toEqual({ f_park01: "garage" });
      expect(r.cleared).toEqual(["f_pets01"]);
      expect(r.facts).toMatchObject({ address: "1 Main St", lat: 37.7, price: null, urls: [] });
    }
  });

  it("collects every error and returns what was typed", () => {
    const r = parseListingForm(form({ address: " ", price: "-5", [fieldInputName(parking.id)]: "valet" }), [parking]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.join("\n")).toMatch(/Address is required/);
      expect(r.errors.join("\n")).toMatch(/Price must be/);
      expect(r.errors.join("\n")).toMatch(/Parking/);
      expect(r.raw.price).toBe("-5");
    }
  });
});
