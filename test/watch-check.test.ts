import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkSite } from "@/lib/watch/check";
import { BlockedError, fetchMatchPhoto, fetchPage } from "@/lib/watch/fetch";
import { WATCH_SITES } from "@/lib/watch/sites";

const page = (name: string) => readFileSync(`test/fixtures/watch/${name}.html`, "utf8");
const site = (id: string) => WATCH_SITES.find((s) => s.id === id)!;

/** CWP's site from its saved pages; `fail` maps a unit's id to the error its page gives. */
function cwp(fail: Record<string, Error> = {}) {
  const fetched: string[] = [];
  const fetchHtml = async (url: string) => {
    fetched.push(url);
    if (url.endsWith("/apartments-for-rent")) return page("cwp-listings");
    const id = url.slice(url.lastIndexOf("/") + 1);
    if (fail[id]) throw fail[id];
    return page(`cwp-unit-${id}`);
  };
  return { fetched, fetchHtml, unitPages: () => fetched.slice(1).map((u) => u.slice(u.lastIndexOf("/") + 1)).sort() };
}

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("W3: checking one site", () => {
  it("W1/W2: reads unit pages only for units that otherwise match, and drops the ones with shared laundry", async () => {
    const s = cwp();
    const { report, found } = await checkSite(site("cwp"), new Set(), s.fetchHtml);
    expect(s.unitPages()).toEqual(["1028", "1033", "1197", "1365", "1460", "1466", "2188"]);
    expect(found.map((u) => [u.key, u.laundry, u.dogs])).toEqual([
      ["1466", null, "yes"],
      ["1197", null, "yes"],
      ["1033", null, "yes"],
    ]);
    expect(report).toMatchObject({ status: "ok", unitsRead: 21, matches: 3 });
  });

  it("W5: a known unit isn't returned again or its page fetched, but still counts as a match", async () => {
    const s = cwp();
    const { report, found } = await checkSite(site("cwp"), new Set(["1466", "1197"]), s.fetchHtml);
    expect(found.map((u) => u.key)).toEqual(["1033"]);
    expect(s.unitPages()).not.toContain("1466");
    expect(s.unitPages()).not.toContain("1197");
    expect(report.matches).toBe(3);
  });

  it("W1: Stern's unit pages, which its robots.txt disallows, are never fetched", async () => {
    const fetchHtml = vi.fn(async () => page("stern-listings"));
    const { found } = await checkSite(site("stern"), new Set(), fetchHtml);
    expect(found.some((u) => u.laundry === null)).toBe(true);
    expect(fetchHtml).toHaveBeenCalledExactlyOnceWith("https://sternproperty.appfolio.com/listings");
  });

  it("W3: a blocked site is reported as blocked, with nothing found", async () => {
    const { report, found } = await checkSite(site("rst"), new Set(), async () => {
      throw new BlockedError("403");
    });
    expect(report).toEqual({ site: "rst", company: "RST", status: "blocked", unitsRead: 0, matches: 0 });
    expect(found).toEqual([]);
  });

  it.each([
    ["is down", async () => Promise.reject(new TypeError("fetch failed")), "The site couldn't be read"],
    ["is too slow", async () => Promise.reject(new DOMException("late", "TimeoutError")), "The site took too long to answer"],
    ["lists nothing readable", async () => "<html></html>", "No units found; the page may have changed"],
  ])("W3: a site that %s is an error", async (_, fetchHtml, note) => {
    const { report } = await checkSite(site("rst"), new Set(), fetchHtml);
    expect(report).toMatchObject({ status: "error", note });
  });

  it("W3: a unit page that fails is left for the next check, and the other units are kept", async () => {
    const s = cwp({ "1466": new Error("500") });
    const { report, found } = await checkSite(site("cwp"), new Set(), s.fetchHtml);
    expect(found.map((u) => u.key)).toEqual(["1197", "1033"]);
    expect(report).toMatchObject({ status: "error", note: "1 unit page couldn't be read; the next check tries again" });
  });

  it("W1: once a unit page is blocked, no more are asked for", async () => {
    const blocked = new BlockedError("403");
    const s = cwp({ "2188": blocked, "1466": blocked, "1365": blocked });
    const { report, found } = await checkSite(site("cwp"), new Set(), s.fetchHtml);
    expect(s.unitPages()).toEqual(["1365", "1466", "2188"]);
    expect(found).toEqual([]);
    expect(report.status).toBe("blocked");
  });
});

describe("W1: fetching", () => {
  const answer = (body: string, init?: ResponseInit) => {
    const f = vi.fn(async () => new Response(body, init));
    vi.stubGlobal("fetch", f);
    return f;
  };

  it.each([
    [403, "Forbidden"],
    [503, "Unavailable"],
    [200, "<title>Just a moment...</title>"],
    [200, "Sorry, you have been blocked"],
  ])("W1: status %i with %s is a block", async (status, body) => {
    answer(body, { status });
    await expect(fetchPage("https://rstrents.com/search")).rejects.toBeInstanceOf(BlockedError);
  });

  it("W1: another error status is an error, not a block", async () => {
    answer("Oops", { status: 500 });
    const failure = await fetchPage("https://rstrents.com/search").catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(BlockedError);
  });

  it("W4: photos come only from the site's own photo hosts, over https, and must be images", async () => {
    const f = answer("img", { headers: { "Content-Type": "image/jpeg" } });
    const photo = (photoUrl: string) => fetchMatchPhoto({ site: "rst", photoUrl });
    expect(await photo("http://169.254.169.254/latest/meta-data")).toBeNull();
    expect(await photo("https://evil.example/a.jpg")).toBeNull();
    expect(await photo("http://cdn.it49.com/a.jpg")).toBeNull();
    expect(f).not.toHaveBeenCalled();
    expect(await photo("https://cdn.it49.com/a.jpg")).toMatchObject({ contentType: "image/jpeg" });

    answer("<svg/>", { headers: { "Content-Type": "image/svg+xml" } });
    expect(await photo("https://cdn.it49.com/a.svg")).toBeNull();
  });
});
