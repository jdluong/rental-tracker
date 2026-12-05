// X4: /new?url=… adds a listing to the collection most recently opened on this device. Opening a
// collection writes its id to a cookie, so the server can pick it when /new loads.

export const LAST_COLLECTION_COOKIE = "last_collection";

/** The cookie that remembers `id` as this device's last-opened collection, for a year. */
export function lastCollectionCookie(id: string): string {
  return `${LAST_COLLECTION_COOKIE}=${encodeURIComponent(id)}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

/**
 * The collection /new adds to: the one asked for (the picker), else the last one opened here, else
 * the newest. Ids that aren't a collection (deleted since) are skipped. Null with no collections.
 * `collections` are oldest first, as listCollections returns them.
 */
export function pickCollection<C extends { id: string }>(
  collections: C[],
  { requested, last }: { requested?: string | null; last?: string | null },
): C | null {
  const find = (id: string | null | undefined) => (id ? collections.find((c) => c.id === id) : undefined);
  return find(requested) ?? find(last) ?? collections.at(-1) ?? null;
}

/**
 * Where /new goes: the collection to add to, or, with no collections, home to create one first,
 * carrying the shared link along (see NewCollectionForm's addUrl).
 */
export function shareTarget<C extends { id: string }>(
  collections: C[],
  { url, requested, last }: { url: string; requested?: string | null; last?: string | null },
): { collection: C } | { redirect: string } {
  const collection = pickCollection(collections, { requested, last });
  if (collection) return { collection };
  return { redirect: url ? `/?${new URLSearchParams({ add: url })}` : "/" };
}

/** The /new address for adding `url` to a collection. */
export function newListingHref(url: string, collectionId?: string): string {
  const params = new URLSearchParams();
  if (url) params.set("url", url);
  if (collectionId) params.set("collection", collectionId);
  const query = params.toString();
  return query ? `/new?${query}` : "/new";
}

/**
 * The listing's address from /new's url parameter. A misbuilt Shortcut can send the page's text
 * with it (or instead of it): only the first http(s) address is kept, and `extra` says whether
 * anything else was dropped.
 */
export function sharedListingUrl(param: string): { url: string; extra: boolean } {
  const text = param.trim();
  if (!text) return { url: "", extra: false };
  const match = /https?:\/\/[^\s<>"']+/i.exec(text);
  if (!match) return { url: "", extra: true };
  const url = URL.canParse(match[0]) ? match[0] : "";
  return { url, extra: url !== text };
}
