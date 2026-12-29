import "server-only";
import { WATCH_SITES } from "./sites";
import type { WatchMatch } from "./types";

/** The site refused: a bot check, a block, or "too many requests". Never retried or worked around. */
export class BlockedError extends Error {}

const TIMEOUT_MS = 15_000;
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
};

/** WATCH_BASE_URL sends every request to a local stand-in as <base>/<host>/<path>; only tests set it. */
function address(url: string): string {
  const base = process.env.WATCH_BASE_URL;
  const u = new URL(url);
  return base ? `${base}/${u.host}${u.pathname}${u.search}` : url;
}

/** Fetches a page of a watched site. */
export async function fetchPage(url: string): Promise<string> {
  const res = await fetch(address(url), {
    headers: { ...HEADERS, Accept: "text/html" },
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const html = await res.text();
  if ([403, 429, 503].includes(res.status) || /<title>\s*Just a moment|you have been blocked/i.test(html)) {
    throw new BlockedError(`The site refused the request (${res.status})`);
  }
  if (!res.ok) throw new Error(`The site answered with an error (${res.status})`);
  return html;
}

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"];

/** A match's photo from its site, or null when it can't be had. Only from the site's own photo hosts. */
export async function fetchMatchPhoto(
  match: Pick<WatchMatch, "site" | "photoUrl">,
): Promise<{ contentType: string; body: ReadableStream<Uint8Array> } | null> {
  const hosts = WATCH_SITES.find((s) => s.id === match.site)?.photoHosts ?? [];
  if (!match.photoUrl || !URL.canParse(match.photoUrl)) return null;
  const url = new URL(match.photoUrl);
  if (url.protocol !== "https:" || !hosts.includes(url.host)) return null;
  try {
    const res = await fetch(address(match.photoUrl), {
      headers: { ...HEADERS, Accept: PHOTO_TYPES.join(",") },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const contentType = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!res.ok || !res.body || !PHOTO_TYPES.includes(contentType)) return null;
    return { contentType, body: res.body };
  } catch {
    return null;
  }
}
