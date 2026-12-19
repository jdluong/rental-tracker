"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import * as repo from "@/db/repo";
import { FIELD_TYPES, hasOptions, parseOptions } from "@/lib/fields";
import { labelInputSchema } from "@/lib/labels";
import { newListingHref } from "@/lib/last-collection";
import { parseListingForm, type RawListingForm } from "@/lib/listing-form";
import { PhotoError, readPhotoFromForm, type PhotoUpload } from "@/lib/photos";
import {
  destinationNameSchema,
  newDestinationSchema,
  newFreewayDestinationSchema,
  searchBiasSchema,
  type PlaceResult,
  type SearchBias,
} from "@/lib/destinations";
import { searchPlaces } from "@/lib/place-search";
import {
  nextTripTime,
  tripKey,
  tripSettingsSchema,
  validTimeZone,
  type RouteResult,
} from "@/lib/routes";
import { computeRoute, NoRoutesKeyError } from "@/lib/route-service";
import { findFreewayPoint } from "@/lib/freeway-service";
import { fillFromText, FillFromTextError } from "@/lib/fill-from-text-service";

// NOTE: these actions are callable by anyone who can reach the server.
// Until sign-in ships (P0 #16), set APP_PASSWORD on any deployed instance (see src/proxy.ts).

export type FormState = { error?: string; ok?: boolean } | undefined;

const nameSchema = z.string().trim().min(1, "Name is required").max(80, "Name is too long (80 characters max)");

function message(e: unknown): string {
  if (e instanceof z.ZodError) return e.issues[0]?.message ?? "Invalid input";
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}

async function requireCollection(id: string) {
  const db = await getDb();
  const collection = await repo.getCollection(db, id);
  if (!collection) throw new repo.NotFoundError("Collection not found");
  return { db, collection };
}

// ---------- collections ----------

export async function createCollectionAction(_: FormState, fd: FormData): Promise<FormState> {
  const name = nameSchema.safeParse(fd.get("name") ?? "");
  if (!name.success) return { error: name.error.issues[0].message };
  const id = await repo.createCollection(await getDb(), name.data);
  // X4: created on the way to adding a shared listing: carry on to its form.
  const addUrl = fd.get("addUrl");
  redirect(typeof addUrl === "string" && addUrl ? newListingHref(addUrl, id) : `/c/${id}`);
}

export async function renameCollectionAction(collectionId: string, _: FormState, fd: FormData): Promise<FormState> {
  const name = nameSchema.safeParse(fd.get("name") ?? "");
  if (!name.success) return { error: name.error.issues[0].message };
  try {
    await repo.renameCollection(await getDb(), collectionId, name.data);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { ok: true };
}

/** Deletes a collection (and listings in no other collection), then goes home. */
export async function deleteCollectionAction(collectionId: string) {
  await repo.deleteCollection(await getDb(), collectionId);
  redirect("/");
}

/** C3: duplicates a collection with all its listings, then opens the copy. */
export async function duplicateCollectionAction(collectionId: string, _: FormState, fd: FormData): Promise<FormState> {
  const name = nameSchema.safeParse(fd.get("name") ?? "");
  if (!name.success) return { error: name.error.issues[0].message };
  let id: string;
  try {
    id = await repo.duplicateCollection(await getDb(), collectionId, name.data);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/c/${id}`);
}

// ---------- fields ----------

const fieldInputSchema = z
  .object({
    name: nameSchema,
    type: z.enum(FIELD_TYPES),
    options: z.string().default(""),
  })
  .transform((v, ctx) => {
    const options = hasOptions(v.type) ? parseOptions(v.options) : undefined;
    if (options && options.length === 0) {
      ctx.addIssue({ code: "custom", message: "Add at least one option, separated by commas" });
      return z.NEVER;
    }
    return { name: v.name, type: v.type, options };
  });

export async function addFieldAction(collectionId: string, _: FormState, fd: FormData): Promise<FormState> {
  const input = fieldInputSchema.safeParse({
    name: fd.get("name") ?? "",
    type: fd.get("type") ?? "",
    options: fd.get("options") ?? "",
  });
  if (!input.success) return { error: input.error.issues[0].message };
  try {
    await repo.addField(await getDb(), collectionId, input.data);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { ok: true };
}

export async function updateFieldAction(
  collectionId: string,
  fieldId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  const input = fieldInputSchema.safeParse({
    name: fd.get("name") ?? "",
    type: fd.get("type") ?? "",
    options: fd.get("options") ?? "",
  });
  if (!input.success) return { error: input.error.issues[0].message };
  try {
    await repo.updateField(await getDb(), collectionId, fieldId, {
      name: input.data.name,
      type: input.data.type,
      ...(input.data.options ? { options: input.data.options } : {}),
    });
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { ok: true };
}

export async function setFieldVisibleAction(collectionId: string, fieldId: string, visible: boolean) {
  await repo.updateField(await getDb(), collectionId, fieldId, { visible });
  refresh();
}

export async function moveFieldAction(collectionId: string, fieldId: string, delta: -1 | 1) {
  await repo.moveField(await getDb(), collectionId, fieldId, delta);
  refresh();
}

export async function deleteFieldAction(collectionId: string, fieldId: string) {
  await repo.deleteField(await getDb(), collectionId, fieldId);
  refresh();
}

// ---------- labels (F2) ----------

function readLabelInput(fd: FormData) {
  return labelInputSchema.safeParse({ name: fd.get("name") ?? "", color: fd.get("color") ?? "" });
}

export async function addLabelAction(collectionId: string, _: FormState, fd: FormData): Promise<FormState> {
  const input = readLabelInput(fd);
  if (!input.success) return { error: input.error.issues[0].message };
  try {
    await repo.addLabel(await getDb(), collectionId, input.data);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { ok: true };
}

export async function updateLabelAction(
  collectionId: string,
  labelId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  const input = readLabelInput(fd);
  if (!input.success) return { error: input.error.issues[0].message };
  try {
    await repo.updateLabel(await getDb(), collectionId, labelId, input.data);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { ok: true };
}

export async function moveLabelAction(collectionId: string, labelId: string, delta: -1 | 1) {
  await repo.moveLabel(await getDb(), collectionId, labelId, delta);
  refresh();
}

export async function deleteLabelAction(collectionId: string, labelId: string) {
  await repo.deleteLabel(await getDb(), collectionId, labelId);
  refresh();
}

// ---------- listings ----------

export type ListingFormState = { errors?: string[]; raw?: RawListingForm } | undefined;

/** Creates (listingId = null) or updates a listing in a collection, then returns to the collection. */
export async function saveListingAction(
  collectionId: string,
  listingId: string | null,
  _: ListingFormState,
  fd: FormData,
): Promise<ListingFormState> {
  let savedId: string;
  try {
    const { db, collection } = await requireCollection(collectionId);
    const parsed = parseListingForm(fd, collection.fields, collection.labels);
    // Check the photo before saving anything, so a bad photo can't leave a half-saved listing.
    let photo: PhotoUpload | null = null;
    try {
      photo = await readPhotoFromForm(fd);
    } catch (e) {
      if (!(e instanceof PhotoError)) throw e;
      return { errors: [...(parsed.ok ? [] : parsed.errors), e.message], raw: parsed.ok ? undefined : parsed.raw };
    }
    if (!parsed.ok) return { errors: parsed.errors, raw: parsed.raw };
    if (listingId) {
      await repo.updateListingInCollection(
        db,
        collectionId,
        listingId,
        parsed.facts,
        parsed.values,
        parsed.cleared,
        parsed.notes,
        parsed.labelIds,
      );
      savedId = listingId;
    } else {
      savedId = await repo.createListingInCollection(
        db,
        collectionId,
        parsed.facts,
        parsed.values,
        parsed.notes,
        parsed.labelIds,
      );
    }
    if (photo) await repo.setListingPhoto(db, savedId, photo);
    else if (fd.get("removePhoto") === "1") await repo.deleteListingPhoto(db, savedId);
  } catch (e) {
    return { errors: [message(e)] };
  }
  redirect(`/c/${collectionId}?listing=${savedId}`);
}

export type FillFromTextResult = { ok: true; values: RawListingForm } | { ok: false; error: string };

/**
 * X1: reads pasted listing text with the collection's fields and returns the values found, for the
 * form to show. Saves nothing.
 */
export async function fillFromTextAction(collectionId: string, text: string): Promise<FillFromTextResult> {
  try {
    const { collection } = await requireCollection(collectionId);
    return { ok: true, values: await fillFromText(z.string().parse(text), collection.fields) };
  } catch (e) {
    if (e instanceof FillFromTextError || e instanceof repo.NotFoundError) return { ok: false, error: e.message };
    console.error("Fill from text failed", e);
    return { ok: false, error: "Couldn't fill from the text. Try again." };
  }
}

export async function setListingUnavailableAction(listingId: string, unavailable: boolean) {
  await repo.setListingUnavailable(await getDb(), listingId, unavailable);
  refresh();
}

export async function deleteListingAction(listingId: string) {
  await repo.deleteListing(await getDb(), listingId);
  refresh();
}

export async function removeListingFromCollectionAction(collectionId: string, listingId: string) {
  await repo.removeListingFromCollection(await getDb(), collectionId, listingId);
  refresh();
}

// ---------- copy or move to another collection (C4) ----------

export type CopyListingResult =
  | { ok: true; collectionId: string; collectionName: string; listingId: string }
  | { duplicate: { title: string; reason: "url" | "address" } }
  | { error: string };

const copyListingSchema = z.object({
  fromCollectionId: z.string(),
  listingId: z.string(),
  to: z.union([z.object({ collectionId: z.string() }), z.object({ newCollectionName: nameSchema })]),
  move: z.boolean().default(false),
  allowDuplicate: z.boolean().default(false),
});

/**
 * C4: copies (or moves) a listing to another collection, or to a new one. Reports a listing already
 * there with the same link or address and unit instead of copying, unless `allowDuplicate`.
 */
export async function copyListingAction(input: z.input<typeof copyListingSchema>): Promise<CopyListingResult> {
  const parsed = copyListingSchema.safeParse(input);
  if (!parsed.success) return { error: message(parsed.error) };
  try {
    const db = await getDb();
    const copy = await repo.copyListingToCollection(db, parsed.data);
    const target = await repo.getCollection(db, copy.collectionId);
    refresh();
    return { ok: true, collectionId: copy.collectionId, collectionName: target?.name ?? "", listingId: copy.listingId };
  } catch (e) {
    if (e instanceof repo.DuplicateListingError) return { duplicate: { title: e.existingTitle, reason: e.reason } };
    return { error: message(e) };
  }
}

// ---------- favorites (H1) and labels on a listing (F2) ----------

export async function setFavoriteAction(collectionId: string, listingId: string, favorite: boolean) {
  await repo.setFavorite(await getDb(), collectionId, listingId, favorite);
  refresh();
}

export async function setListingLabelAction(collectionId: string, listingId: string, labelId: string, on: boolean) {
  await repo.setListingLabel(await getDb(), collectionId, listingId, labelId, on);
  refresh();
}

/** Sets or replaces a listing's photo from the details panel. Returns an error message, if any. */
export async function setListingPhotoAction(listingId: string, fd: FormData): Promise<string | undefined> {
  try {
    const photo = await readPhotoFromForm(fd);
    if (!photo) return "No photo was received";
    await repo.setListingPhoto(await getDb(), listingId, photo);
  } catch (e) {
    return message(e);
  }
  refresh();
}

export async function removeListingPhotoAction(listingId: string) {
  await repo.deleteListingPhoto(await getDb(), listingId);
  refresh();
}

// ---------- destinations (D1, D4, D11) ----------

export type PlaceSearchResult = { places: PlaceResult[] } | { error: string };

/** Searches places for a new destination, preferring ones near `bias` (D11). */
export async function searchPlacesAction(query: string, bias: SearchBias | null): Promise<PlaceSearchResult> {
  const q = z.string().max(200).safeParse(query);
  if (!q.success) return { places: [] };
  const b = bias === null ? null : searchBiasSchema.safeParse(bias);
  try {
    return { places: await searchPlaces(q.data, b?.success ? b.data : null) };
  } catch (e) {
    console.error("Place search failed:", e);
    return { error: "Search failed. Try again in a moment." };
  }
}

/**
 * Saves a search result as a concrete destination (D4), keeping any quick routes to it (D8).
 * Returns its id, or why it failed.
 */
export async function addDestinationAction(
  place: Pick<PlaceResult, "name" | "address" | "lat" | "lng" | "category" | "googlePlaceId">,
): Promise<{ id: string } | { error: string }> {
  const input = newDestinationSchema.safeParse({ ...place, placeId: place.googlePlaceId });
  if (!input.success) return { error: input.error.issues[0].message };
  let id: string;
  try {
    const db = await getDb();
    id = (await repo.createDestination(db, input.data)).id;
    // D8: routes already found for this place with Route are now its cached routes.
    // Best effort: the destination is saved either way.
    await repo.adoptQuickRoutes(db, id, input.data).catch((e) => console.error("Keeping quick routes failed:", e));
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { id };
}

/** D6: saves a freeway destination, e.g. "405 N". Returns its id, or why it failed. */
export async function addFreewayDestinationAction(input: {
  name: string;
  freeway: { number: string; networks: string[]; direction: string };
}): Promise<{ id: string } | { error: string }> {
  const parsed = newFreewayDestinationSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  let id: string;
  try {
    id = (await repo.createFreewayDestination(await getDb(), parsed.data)).id;
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { id };
}

export async function renameDestinationAction(id: string, name: string): Promise<string | undefined> {
  const input = destinationNameSchema.safeParse(name);
  if (!input.success) return input.error.issues[0].message;
  try {
    await repo.renameDestination(await getDb(), id, input.data);
  } catch (e) {
    return message(e);
  }
  refresh();
}

export async function deleteDestinationAction(id: string) {
  await repo.deleteDestination(await getDb(), id);
  refresh();
}

// ---------- travel times and routes (D2, D3, D7, D8, D9, D12) ----------

const routeRequestSchema = z.object({
  listingId: z.string().max(100),
  settings: tripSettingsSchema,
  /** The browser's time zone: trip times (e.g. 9:00 AM) are its local times. */
  timeZone: z.string().max(100),
  /** The checked destinations (D9). */
  destinationIds: z.array(z.string().max(100)).max(50),
});
export type RouteRequest = z.input<typeof routeRequestSchema>;

/** A route for one destination, with the trip key it's cached under. */
export type RouteAnswer = { destinationId: string; tripKey: string } & RouteResult;

export type RoutesResult =
  | {
      routes: RouteAnswer[];
      /** Destinations Google found no route to with these settings. */
      none?: { destinationId: string; tripKey: string }[];
      /** Freeway destinations with no entrance (or exit) within reach of the listing (D6). */
      noFreewayPoint?: { destinationId: string; tripKey: string }[];
      /** Destinations whose route request failed (try again). */
      failed?: { destinationId: string; tripKey: string }[];
    }
  | { error: string };

function parseRouteRequest(req: RouteRequest) {
  const input = routeRequestSchema.safeParse(req);
  if (!input.success) return null;
  const tz = validTimeZone(input.data.timeZone);
  const trip = tripKey(input.data.settings, tz);
  const keys = [...new Set(input.data.destinationIds)].map((id) => ({ destinationId: id, tripKey: trip }));
  return { ...input.data, timeZone: tz, keys };
}

/** D12: the routes already cached for the selected listing. Never calls Google. */
export async function getCachedRoutesAction(req: RouteRequest): Promise<RoutesResult> {
  const r = parseRouteRequest(req);
  if (!r) return { error: "Invalid route request" };
  try {
    return { routes: await repo.getCachedRoutes(await getDb(), r.listingId, r.keys) };
  } catch (e) {
    console.error("Loading cached routes failed:", e);
    return { error: "Couldn't load travel times." };
  }
}

/**
 * D12: calculates the routes not cached yet, on request only, and caches them. A calculation
 * runs to the end and is cached even if the person has moved on to another listing.
 */
export async function calculateRoutesAction(req: RouteRequest): Promise<RoutesResult> {
  const r = parseRouteRequest(req);
  if (!r) return { error: "Invalid route request" };
  const db = await getDb();
  const from = await repo.getListingLocation(db, r.listingId);
  if (!from) return { error: "This listing has no location on the map." };
  const destinations = new Map((await repo.getDestinations(db, r.keys.map((k) => k.destinationId))).map((d) => [d.id, d]));
  const keys = r.keys.filter((k) => destinations.has(k.destinationId));
  const cached = await repo.getCachedRoutes(db, r.listingId, keys);
  const has = new Set(cached.map((c) => `${c.destinationId}|${c.tripKey}`));
  const missing = keys.filter((k) => !has.has(`${k.destinationId}|${k.tripKey}`));
  const when = nextTripTime(r.settings, r.timeZone);

  // Each outcome: a route, null when Google found none, or "no-freeway-point" (D6).
  const outcomes = await Promise.allSettled(
    missing.map(async (k): Promise<RouteResult | null | "no-freeway-point"> => {
      const d = destinations.get(k.destinationId)!;
      let place: { lat: number; lng: number } | null;
      if (d.freeway) {
        // D6: this listing's nearest entrance (to the freeway) or exit (from it), from ramps
        // extracted ahead of time: no request.
        place = findFreewayPoint(d.freeway, from, r.settings.direction === "to" ? "entrance" : "exit");
        if (!place) return "no-freeway-point";
      } else {
        place = { lat: d.lat!, lng: d.lng! };
      }
      const route =
        r.settings.direction === "to"
          ? await computeRoute(from, place, r.settings, when)
          : await computeRoute(place, from, r.settings, when);
      if (route) await repo.saveRoute(db, { listingId: r.listingId, ...k, from, to: place, ...route });
      return route && { ...route, place };
    }),
  );
  if (outcomes.some((o) => o.status === "rejected" && o.reason instanceof NoRoutesKeyError)) {
    return { error: new NoRoutesKeyError().message };
  }
  const routes: RouteAnswer[] = [...cached];
  const none: { destinationId: string; tripKey: string }[] = [];
  const noFreewayPoint: { destinationId: string; tripKey: string }[] = [];
  const failed: { destinationId: string; tripKey: string }[] = [];
  outcomes.forEach((o, i) => {
    const { destinationId, tripKey } = missing[i];
    if (o.status === "rejected") {
      console.error("Route request failed:", o.reason);
      failed.push({ destinationId, tripKey });
    } else if (o.value === "no-freeway-point") noFreewayPoint.push({ destinationId, tripKey });
    else if (o.value) routes.push({ destinationId, tripKey, ...o.value });
    else none.push({ destinationId, tripKey });
  });
  if (missing.length > 0) await repo.deleteExpiredRoutes(db).catch(() => {});
  return { routes, none, noFreewayPoint, failed };
}

const quickRouteRequestSchema = z.object({
  listingId: z.string().max(100),
  settings: tripSettingsSchema,
  timeZone: z.string().max(100),
  place: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
});
export type QuickRouteRequest = z.input<typeof quickRouteRequestSchema>;

/** D8: the route to a search result; null when Google found none. */
export type QuickRouteResult = { route: RouteResult | null } | { error: string };

/**
 * D8: a quick route from the selected listing to a search result, in the trip's direction and with
 * its mode and time. Only on request (the Route button). The place has no destination yet, so the
 * route is cached under its location: asking again is free, and adding the place as a destination
 * keeps the route (see addDestinationAction).
 */
export async function quickRouteAction(req: QuickRouteRequest): Promise<QuickRouteResult> {
  const input = quickRouteRequestSchema.safeParse(req);
  if (!input.success) return { error: "Invalid route request" };
  const { listingId, settings, place } = input.data;
  const db = await getDb();
  const from = await repo.getListingLocation(db, listingId);
  if (!from) return { error: "This listing has no location on the map." };
  const timeZone = validTimeZone(input.data.timeZone);
  const trip = tripKey(settings, timeZone);
  const cached = await repo.getQuickRoute(db, listingId, place, trip);
  if (cached) return { route: cached };
  const when = nextTripTime(settings, timeZone);
  try {
    const route =
      settings.direction === "to"
        ? await computeRoute(from, place, settings, when)
        : await computeRoute(place, from, settings, when);
    if (route) {
      await repo.saveQuickRoute(db, { listingId, tripKey: trip, from, to: place, ...route });
      await repo.deleteExpiredRoutes(db).catch(() => {});
    }
    return { route };
  } catch (e) {
    if (e instanceof NoRoutesKeyError) return { error: e.message };
    console.error("Quick route failed:", e);
    return { error: "Couldn't calculate. Try again in a moment." };
  }
}

// ---------- geocoding fallback ----------

export interface AddressResult {
  label: string;
  lat: number;
  lng: number;
}

/**
 * Address search used only when no Google Maps key is configured.
 * Uses OpenStreetMap's Nominatim, which allows light personal use
 * (max 1 request per second, identifying User-Agent).
 */
export async function searchAddressAction(query: string): Promise<AddressResult[]> {
  const q = query.trim().slice(0, 200);
  if (q.length < 3) return [];
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", q);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "5");
  url.searchParams.set("countrycodes", process.env.GEOCODE_COUNTRY_CODES ?? "us");
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "rental-tracker/0.1 (personal, low-volume)" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { display_name: string; lat: string; lon: string }[];
    return data.map((d) => ({ label: d.display_name, lat: Number(d.lat), lng: Number(d.lon) }));
  } catch {
    return [];
  }
}
