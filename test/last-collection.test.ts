import { describe, expect, it } from "vitest";
import { lastCollectionCookie, newListingHref, pickCollection, sharedListingUrl, shareTarget } from "@/lib/last-collection";

const collections = [{ id: "oldest" }, { id: "middle" }, { id: "newest" }];

describe("X4: which collection /new adds to", () => {
  it("uses the collection picked in the picker", () => {
    expect(pickCollection(collections, { requested: "oldest", last: "middle" })?.id).toBe("oldest");
  });

  it("otherwise uses the collection last opened on this device", () => {
    expect(pickCollection(collections, { last: "middle" })?.id).toBe("middle");
    expect(pickCollection(collections, { requested: "", last: "middle" })?.id).toBe("middle");
  });

  it("skips ids that are no longer collections, falling back to the newest", () => {
    expect(pickCollection(collections, { requested: "deleted", last: "middle" })?.id).toBe("middle");
    expect(pickCollection(collections, { last: "deleted" })?.id).toBe("newest");
    expect(pickCollection(collections, {})?.id).toBe("newest");
  });

  it("has nothing to pick with no collections", () => {
    expect(pickCollection([], { last: "middle" })).toBeNull();
  });

  it("with no collections, sends the user home to create one, carrying the link", () => {
    const target = shareTarget([], { url: "https://example.com/a?b=1", last: "middle" });
    expect(target).toEqual({ redirect: "/?add=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1" });
    expect(shareTarget([], { url: "" })).toEqual({ redirect: "/" });
    expect(shareTarget(collections, { url: "https://example.com", last: "middle" })).toEqual({
      collection: { id: "middle" },
    });
  });

  it("remembers the collection in a cookie for the whole site", () => {
    expect(lastCollectionCookie("abc")).toMatch(/^last_collection=abc; Path=\/; Max-Age=\d+; SameSite=Lax$/);
  });

  it("builds the /new address with the link encoded", () => {
    const href = newListingHref("https://example.com/a?b=1&c=2", "abc");
    expect(href).toBe("/new?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1%26c%3D2&collection=abc");
    expect(new URL(href, "https://app.test").searchParams.get("url")).toBe("https://example.com/a?b=1&c=2");
    expect(newListingHref("")).toBe("/new");
  });
});

describe("X4: the shared link", () => {
  const url = "https://www.zillow.com/homedetails/1650-Sawtelle-Blvd/123_zpid/?utm=share";

  it("takes the shared address as it is", () => {
    expect(sharedListingUrl(`  ${url} `)).toEqual({ url, extra: false });
    expect(sharedListingUrl("")).toEqual({ url: "", extra: false });
  });

  it("keeps only the web address when the Shortcut sent the page's text with it", () => {
    expect(sharedListingUrl(`${url}\nSign in\n1 of 15`)).toEqual({ url, extra: true });
    expect(sharedListingUrl(`Sign in 1 of 15 ${url} Map`)).toEqual({ url, extra: true });
  });

  it("leaves Link empty when there's no web address at all", () => {
    expect(sharedListingUrl("Sign in\n1 of 15\nMap\nStreet View\nSpecial offer")).toEqual({ url: "", extra: true });
  });
});
