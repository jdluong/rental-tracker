"use server";

import { refresh } from "next/cache";
import { getDb } from "@/db/client";
import * as repo from "@/db/repo";
import { PhotoError, readPhotoFromForm, type PhotoUpload } from "@/lib/photos";
import { searchPlaces } from "@/lib/place-search";
import { checkSite } from "@/lib/watch/check";
import { WATCH_SITES } from "@/lib/watch/sites";
import type { SiteReport } from "@/lib/watch/types";

// Like every server action, these are behind the site password (src/proxy.ts).

const message = (e: unknown, fallback: string) => {
  if (e instanceof repo.NotFoundError || e instanceof PhotoError) return e.message;
  console.error(fallback, e);
  return fallback;
};

export type CheckSitesResult = { reports: SiteReport[] } | { error: string };

/** W3: reads every watched site, saves the new matches, and says how each site went. */
export async function checkSitesAction(): Promise<CheckSitesResult> {
  try {
    const db = await getDb();
    const known = await repo.listKnownWatchKeys(db);
    const checks = await Promise.all(WATCH_SITES.map((site) => checkSite(site, known.get(site.id) ?? new Set())));
    const reports: SiteReport[] = [];
    for (const { report, found } of checks) {
      reports.push({ ...report, newMatches: await repo.saveWatchMatches(db, report.site, found) });
    }
    refresh();
    return { reports };
  } catch (e) {
    return { error: message(e, "Couldn't check the sites. Try again.") };
  }
}

export type AddMatchResult =
  | { ok: true; collectionId: string; collectionName: string; listingId: string; placed: boolean }
  | { ok: false; error: string };

/** W5: adds a match to a collection as a new listing. `fd` may carry its photo, compressed as for L5. */
export async function addMatchAction(matchId: string, collectionId: string, fd: FormData): Promise<AddMatchResult> {
  try {
    const db = await getDb();
    const [match, collection] = await Promise.all([
      repo.getWatchMatch(db, matchId),
      repo.getCollection(db, collectionId),
    ]);
    if (!match) throw new repo.NotFoundError("This unit is no longer in Review");
    if (!collection) throw new repo.NotFoundError("Collection not found");
    const photo: PhotoUpload | null = await readPhotoFromForm(fd);
    const place = match.lat !== null && match.lng !== null ? { lat: match.lat, lng: match.lng } : await locate(match.address);
    const listingId = await repo.addWatchMatchToCollection(
      db,
      matchId,
      collectionId,
      {
        title: null,
        address: match.address,
        unit: match.unit,
        lat: place?.lat ?? null,
        lng: place?.lng ?? null,
        price: match.rent,
        beds: match.beds,
        baths: match.baths,
        sqft: match.sqft,
        propertyType: null,
        availableDate: null,
        url: match.url,
        description: null,
      },
      photo,
    );
    refresh();
    return { ok: true, collectionId, collectionName: collection.name, listingId, placed: place !== null };
  } catch (e) {
    return { ok: false, error: message(e, "Couldn't add this unit. Try again.") };
  }
}

/** Where an address is, or null: a listing without a pin is fine, and its pin can be placed later. */
async function locate(address: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const [place] = await searchPlaces(address, null);
    return place ? { lat: place.lat, lng: place.lng } : null;
  } catch (e) {
    console.error("Watch: couldn't look up an address", e);
    return null;
  }
}

/** W5: takes a match off the Review page for good. */
export async function deleteMatchAction(matchId: string): Promise<{ error?: string }> {
  try {
    await repo.deleteWatchMatch(await getDb(), matchId);
  } catch (e) {
    return { error: message(e, "Couldn't delete this unit. Try again.") };
  }
  refresh();
  return {};
}
