"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import * as repo from "@/db/repo";
import { FIELD_TYPES, hasOptions, parseOptions } from "@/lib/fields";
import { labelInputSchema } from "@/lib/labels";
import { parseListingForm, type RawListingForm } from "@/lib/listing-form";
import { PhotoError, readPhotoFromForm, type PhotoUpload } from "@/lib/photos";
import {
  destinationNameSchema,
  newDestinationSchema,
  searchBiasSchema,
  type PlaceResult,
  type SearchBias,
} from "@/lib/destinations";
import { searchPlaces } from "@/lib/place-search";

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
  redirect(`/c/${id}`);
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

/** Saves a search result as a concrete destination (D4). Returns its id, or why it failed. */
export async function addDestinationAction(
  place: Pick<PlaceResult, "name" | "address" | "lat" | "lng" | "category" | "googlePlaceId">,
): Promise<{ id: string } | { error: string }> {
  const input = newDestinationSchema.safeParse({ ...place, placeId: place.googlePlaceId });
  if (!input.success) return { error: input.error.issues[0].message };
  let id: string;
  try {
    id = (await repo.createDestination(await getDb(), input.data)).id;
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
