import { afterEach, describe, expect, it, vi } from "vitest";
import {
  convertValue,
  formatFieldValue,
  newFieldId,
  parseFieldValue,
  parseOptions,
  type FieldDef,
} from "@/lib/fields";
import { fieldInputName, parseListingForm } from "@/lib/listing-form";
import { listingDisplayTitle, listingFactsSchema } from "@/lib/listings";

afterEach(() => vi.restoreAllMocks());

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

  it("limits text to 2,000 characters", () => {
    expect(parseFieldValue(def({ type: "text" }), "x".repeat(2000))).toHaveLength(2000);
    expect(() => parseFieldValue(def({ type: "text", name: "Notes" }), "x".repeat(2001))).toThrow(/too long/);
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
    expect(convertValue(def({ type: "text" }), false)).toBe("no");
    expect(convertValue(def({ type: "choice", options: ["x"] }), "y")).toBeUndefined();
  });

  it("generates field ids that don't collide with existing ones", () => {
    for (let i = 0; i < 50; i++) expect(newFieldId()).toMatch(/^f_[a-z0-9]{6}$/);
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    const taken = newFieldId();
    // The next draw repeats the taken id, so the generator must draw again.
    random.mockReturnValueOnce(0.5).mockReturnValueOnce(0.25);
    const fresh = newFieldId([taken]);
    expect(fresh).not.toBe(taken);
    expect(fresh).toMatch(/^f_[a-z0-9]{6}$/);
  });

  it("parses option lists", () => {
    expect(parseOptions("none, Street,\n garage, street,,")).toEqual(["none", "Street", "garage"]);
  });

  it("V1: titles listings by title, else address and unit", () => {
    expect(listingDisplayTitle({ title: null, address: "1 Main St", unit: "4" })).toBe("1 Main St #4");
    expect(listingDisplayTitle({ title: "  Sunny loft ", address: "1 Main St", unit: null })).toBe("Sunny loft");
    expect(listingDisplayTitle({ title: "   ", address: "1 Main St", unit: null })).toBe("1 Main St");
  });
});

describe("L1/L2: listing form validation", () => {
  const parking = def({ id: "f_park01", name: "Parking", type: "choice", options: ["none", "garage"] });
  const pets = def({ id: "f_pets01", name: "Pets", type: "multi_choice", options: ["cats", "dogs"] });

  function form(entries: Record<string, string | string[]>) {
    const fd = new FormData();
    const base = { address: "1 Main St", lat: "37.7", lng: "-122.4", unit: "", title: "", price: "", beds: "", baths: "", sqft: "", propertyType: "", availableDate: "", url: "", description: "", notes: "" };
    for (const [k, v] of Object.entries({ ...base, ...entries }))
      for (const x of Array.isArray(v) ? v : [v]) fd.append(k, x);
    return fd;
  }

  it("allows no location, but not half of one", () => {
    const none = parseListingForm(form({ lat: "", lng: "" }), []);
    expect(none.ok).toBe(true);
    if (none.ok) expect([none.facts.lat, none.facts.lng]).toEqual([null, null]);
    const half = parseListingForm(form({ lat: "37.7", lng: "" }), []);
    expect(half.ok).toBe(false);
    if (!half.ok) expect(half.errors.join()).toMatch(/both latitude and longitude/);
  });

  it("reads every checked option of a multiple-choice field", () => {
    const r = parseListingForm(form({ [fieldInputName(pets.id)]: ["cats", "dogs"] }), [pets]);
    expect(r.ok && r.values).toEqual({ f_pets01: ["cats", "dogs"] });
  });

  it("F2: keeps the checked labels that belong to the collection, in the collection's order", () => {
    const labels = [
      { id: "lb_tour01", name: "Toured", color: "green" as const },
      { id: "lb_appl01", name: "Applied", color: "blue" as const },
    ];
    const r = parseListingForm(form({ label: ["lb_appl01", "lb_gone01", "lb_tour01"] }), [], labels);
    expect(r.ok && r.labelIds).toEqual(["lb_tour01", "lb_appl01"]);
    const none = parseListingForm(form({}), [], labels);
    expect(none.ok && none.labelIds).toEqual([]);
  });

  it("limits notes to 5,000 characters", () => {
    expect(parseListingForm(form({ notes: "x".repeat(5000) }), []).ok).toBe(true);
    const r = parseListingForm(form({ notes: "x".repeat(5001) }), []);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/Notes are too long/);
  });

  it("splits values into set and cleared", () => {
    const r = parseListingForm(form({ [fieldInputName(parking.id)]: "garage", [fieldInputName(pets.id)]: [] }), [parking, pets]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.values).toEqual({ f_park01: "garage" });
      expect(r.cleared).toEqual(["f_pets01"]);
      expect(r.facts).toMatchObject({ address: "1 Main St", lat: 37.7, price: null, url: null });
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

describe("L1: built-in listing facts", () => {
  const base = {
    title: "", address: "1 Main St", unit: "", lat: "", lng: "", price: "", beds: "", baths: "",
    sqft: "", propertyType: "", availableDate: "", url: "", description: "",
  };
  const parse = (over: Record<string, string>) => listingFactsSchema.safeParse({ ...base, ...over });

  it("requires whole-dollar rent and whole square feet", () => {
    expect(parse({ price: "2400" }).success).toBe(true);
    expect(parse({ price: "2400.50" }).success).toBe(false);
    expect(parse({ sqft: "650.5" }).success).toBe(false);
    expect(parse({ baths: "1.5" }).success).toBe(true);
  });

  it("checks that a location is on Earth", () => {
    expect(parse({ lat: "90", lng: "180" }).success).toBe(true);
    expect(parse({ lat: "91", lng: "0" }).success).toBe(false);
    expect(parse({ lat: "0", lng: "181" }).success).toBe(false);
  });

  it("L4: takes one link, adding https:// when it's missing", () => {
    const r = parse({ url: "  zillow.com/homedetails/1 " });
    expect(r.success && r.data.url).toBe("https://zillow.com/homedetails/1");
    expect(parse({ url: "" }).success && parse({ url: "" }).data?.url).toBeNull();
    expect(parse({ url: "javascript:alert(1)" }).success).toBe(false);
    expect(parse({ url: "https://a.com b.com" }).success).toBe(false);
  });
});
