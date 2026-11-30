import "server-only";
import type { Db, Queryable } from "./client";
import {
  convertValue,
  fieldDefsSchema,
  newFieldId,
  type FieldDef,
  type FieldType,
  type FieldValue,
  type FieldValues,
} from "@/lib/fields";
import type { CollectionListing, ListingFacts, PropertyType } from "@/lib/listings";
import type { PhotoUpload } from "@/lib/photos";

export interface CollectionSummary {
  id: string;
  name: string;
  listingCount: number;
}

export interface Collection {
  id: string;
  name: string;
  fields: FieldDef[];
}

export class NotFoundError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID.test(s);

const iso = (col: string) => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

// ---------- collections ----------

export async function listCollections(db: Queryable): Promise<CollectionSummary[]> {
  const rows = await db.query<{ id: string; name: string; listing_count: number }>(
    `select c.id, c.name, count(cl.listing_id)::int as listing_count
       from collections c
       left join collection_listings cl on cl.collection_id = c.id
      group by c.id
      order by c.created_at`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, listingCount: r.listing_count }));
}

function toCollection(r: { id: string; name: string; fields: unknown }): Collection {
  const parsed = fieldDefsSchema.safeParse(r.fields);
  return { id: r.id, name: r.name, fields: parsed.success ? parsed.data : [] };
}

export async function getCollection(db: Queryable, id: string): Promise<Collection | null> {
  if (!isUuid(id)) return null;
  const [row] = await db.query<{ id: string; name: string; fields: unknown }>(
    "select id, name, fields from collections where id = $1",
    [id],
  );
  return row ? toCollection(row) : null;
}

export async function createCollection(db: Queryable, name: string): Promise<string> {
  const [row] = await db.query<{ id: string }>("insert into collections (name) values ($1) returning id", [
    name,
  ]);
  return row.id;
}

export async function renameCollection(db: Queryable, id: string, name: string): Promise<void> {
  const rows = await db.query("update collections set name = $2, updated_at = now() where id = $1 returning id", [
    id,
    name,
  ]);
  if (rows.length === 0) throw new NotFoundError("Collection not found");
}

// ---------- fields ----------

/**
 * Field definitions used in other collections, offered as suggestions when adding a field.
 * Picking one copies its name, type and options; nothing stays linked.
 */
export async function listFieldSuggestions(
  db: Queryable,
  excludeCollectionId: string,
): Promise<Pick<FieldDef, "name" | "type" | "options">[]> {
  const rows = await db.query<{ fields: unknown }>(
    "select fields from collections where id <> $1 order by updated_at desc",
    [excludeCollectionId],
  );
  const seen = new Set<string>();
  const out: Pick<FieldDef, "name" | "type" | "options">[] = [];
  for (const r of rows) {
    for (const f of toCollection({ id: "", name: "", fields: r.fields }).fields) {
      const key = f.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name: f.name, type: f.type, ...(f.options ? { options: f.options } : {}) });
    }
  }
  return out;
}

/** Read-modify-write of a collection's field list, locked against concurrent edits. */
async function withFields(
  db: Db,
  collectionId: string,
  fn: (fields: FieldDef[], tx: Queryable) => Promise<FieldDef[]>,
): Promise<FieldDef[]> {
  return db.transaction(async (tx) => {
    const [row] = await tx.query<{ id: string; name: string; fields: unknown }>(
      "select id, name, fields from collections where id = $1 for update",
      [collectionId],
    );
    if (!row) throw new NotFoundError("Collection not found");
    const next = fieldDefsSchema.parse(await fn(toCollection(row).fields, tx));
    await tx.query("update collections set fields = $2::text::jsonb, updated_at = now() where id = $1", [
      collectionId,
      JSON.stringify(next),
    ]);
    return next;
  });
}

export function addField(
  db: Db,
  collectionId: string,
  input: { name: string; type: FieldType; options?: string[] },
): Promise<FieldDef[]> {
  return withFields(db, collectionId, async (fields) => {
    if (fields.some((f) => f.name.toLowerCase() === input.name.toLowerCase()))
      throw new Error(`A field named "${input.name}" already exists`);
    const def: FieldDef = {
      id: newFieldId(fields.map((f) => f.id)),
      name: input.name,
      type: input.type,
      visible: true,
      ...(input.options ? { options: input.options } : {}),
    };
    return [...fields, def];
  });
}

/**
 * Updates a field's name, type, options or visibility. When the type or options
 * change, existing values are converted, and values that no longer fit are removed.
 */
export function updateField(
  db: Db,
  collectionId: string,
  fieldId: string,
  patch: { name?: string; type?: FieldType; options?: string[]; visible?: boolean },
): Promise<FieldDef[]> {
  return withFields(db, collectionId, async (fields, tx) => {
    const idx = fields.findIndex((f) => f.id === fieldId);
    if (idx < 0) throw new NotFoundError("Field not found");
    const old = fields[idx];
    if (patch.name && fields.some((f) => f.id !== fieldId && f.name.toLowerCase() === patch.name!.toLowerCase()))
      throw new Error(`A field named "${patch.name}" already exists`);
    const next: FieldDef = { ...old, ...patch };
    if (next.type !== "choice" && next.type !== "multi_choice") delete next.options;

    const shapeChanged =
      next.type !== old.type || JSON.stringify(next.options ?? []) !== JSON.stringify(old.options ?? []);
    if (shapeChanged) {
      const rows = await tx.query<{ listing_id: string; value: FieldValue }>(
        `select listing_id, "values" -> $2 as value from collection_listings
          where collection_id = $1 and "values" ? $2`,
        [collectionId, fieldId],
      );
      for (const r of rows) {
        const converted = convertValue(next, r.value);
        await tx.query(
          converted === undefined
            ? `update collection_listings set "values" = "values" - $3::text where collection_id = $1 and listing_id = $2`
            : `update collection_listings set "values" = jsonb_set("values", array[$3::text], $4::text::jsonb) where collection_id = $1 and listing_id = $2`,
          converted === undefined
            ? [collectionId, r.listing_id, fieldId]
            : [collectionId, r.listing_id, fieldId, JSON.stringify(converted)],
        );
      }
    }
    const out = [...fields];
    out[idx] = next;
    return out;
  });
}

export function moveField(db: Db, collectionId: string, fieldId: string, delta: -1 | 1): Promise<FieldDef[]> {
  return withFields(db, collectionId, async (fields) => {
    const i = fields.findIndex((f) => f.id === fieldId);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= fields.length) return fields;
    const out = [...fields];
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  });
}

/** Deletes a field and its values in this collection only. */
export function deleteField(db: Db, collectionId: string, fieldId: string): Promise<FieldDef[]> {
  return withFields(db, collectionId, async (fields, tx) => {
    await tx.query(`update collection_listings set "values" = "values" - $2::text where collection_id = $1`, [
      collectionId,
      fieldId,
    ]);
    return fields.filter((f) => f.id !== fieldId);
  });
}

// ---------- listings ----------

interface ListingRow {
  id: string;
  collection_id: string;
  title: string | null;
  address: string;
  unit: string | null;
  lat: number | null;
  lng: number | null;
  price: number | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  property_type: PropertyType | null;
  available_date: string | null;
  url: string | null;
  description: string | null;
  created_at: string;
  updated_at: string;
  values: FieldValues;
  notes: string | null;
  is_favorite: boolean;
  unavailable: boolean;
  collection_count: number;
  photo_version: string | null;
  added_at: string;
}

const LISTING_SELECT = `
  select l.id, cl.collection_id, l.title, l.address, l.unit, l.lat, l.lng, l.price, l.beds, l.baths, l.sqft,
         l.property_type, to_char(l.available_date, 'YYYY-MM-DD') as available_date, l.url, l.description, l.unavailable,
         ${iso("l.created_at")} as created_at, ${iso("l.updated_at")} as updated_at,
         cl."values", cl.notes, cl.is_favorite, ${iso("cl.added_at")} as added_at,
         (select count(*)::int from collection_listings other where other.listing_id = l.id) as collection_count,
         (select ${iso("p.updated_at")} from listing_photos p where p.listing_id = l.id) as photo_version
    from collection_listings cl
    join listings l on l.id = cl.listing_id`;

function toCollectionListing(r: ListingRow): CollectionListing {
  return {
    id: r.id,
    collectionId: r.collection_id,
    title: r.title,
    address: r.address,
    unit: r.unit,
    lat: r.lat === null ? null : Number(r.lat),
    lng: r.lng === null ? null : Number(r.lng),
    price: r.price === null ? null : Number(r.price),
    beds: r.beds === null ? null : Number(r.beds),
    baths: r.baths === null ? null : Number(r.baths),
    sqft: r.sqft === null ? null : Number(r.sqft),
    propertyType: r.property_type,
    availableDate: r.available_date,
    url: r.url,
    description: r.description,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    values: r.values && typeof r.values === "object" ? r.values : {},
    notes: r.notes,
    isFavorite: r.is_favorite,
    unavailable: r.unavailable,
    collectionCount: Number(r.collection_count),
    photoVersion: r.photo_version,
    addedAt: r.added_at,
  };
}

/**
 * Listings in a collection, newest added first (the default "Date added" sort), with listings that
 * are no longer available after all the others.
 */
export async function listCollectionListings(db: Queryable, collectionId: string): Promise<CollectionListing[]> {
  if (!isUuid(collectionId)) return [];
  const rows = await db.query<ListingRow>(
    `${LISTING_SELECT} where cl.collection_id = $1 order by l.unavailable, cl.added_at desc, l.id`,
    [collectionId],
  );
  return rows.map(toCollectionListing);
}

export async function getCollectionListing(
  db: Queryable,
  collectionId: string,
  listingId: string,
): Promise<CollectionListing | null> {
  if (!isUuid(collectionId) || !isUuid(listingId)) return null;
  const [row] = await db.query<ListingRow>(`${LISTING_SELECT} where cl.collection_id = $1 and cl.listing_id = $2`, [
    collectionId,
    listingId,
  ]);
  return row ? toCollectionListing(row) : null;
}

function factParams(f: ListingFacts): unknown[] {
  return [
    f.title,
    f.address,
    f.unit,
    f.lat,
    f.lng,
    f.price,
    f.beds,
    f.baths,
    f.sqft,
    f.propertyType,
    f.availableDate,
    f.url,
    f.description,
  ];
}

/** Creates a listing and adds it to a collection in one transaction. */
export function createListingInCollection(
  db: Db,
  collectionId: string,
  facts: ListingFacts,
  values: FieldValues,
  notes: string | null,
): Promise<string> {
  return db.transaction(async (tx) => {
    const [listing] = await tx.query<{ id: string }>(
      `insert into listings (title, address, unit, lat, lng, price, beds, baths, sqft, property_type,
                             available_date, url, description)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::date, $12, $13)
       returning id`,
      factParams(facts),
    );
    await tx.query(
      `insert into collection_listings (collection_id, listing_id, "values", notes) values ($1, $2, $3::text::jsonb, $4)`,
      [collectionId, listing.id, JSON.stringify(values), notes],
    );
    return listing.id;
  });
}

/**
 * Updates a listing's facts (shared everywhere) and its values and notes in one collection.
 * `values` are merged key by key; keys in `cleared` are removed. Other keys are untouched,
 * so two people editing different fields at once don't overwrite each other.
 */
export function updateListingInCollection(
  db: Db,
  collectionId: string,
  listingId: string,
  facts: ListingFacts,
  values: FieldValues,
  cleared: string[],
  notes: string | null,
): Promise<void> {
  return db.transaction(async (tx) => {
    const updated = await tx.query(
      `update listings set title = $2, address = $3, unit = $4, lat = $5, lng = $6, price = $7, beds = $8,
              baths = $9, sqft = $10, property_type = $11, available_date = $12::date, url = $13,
              description = $14, updated_at = now()
        where id = $1 returning id`,
      [listingId, ...factParams(facts)],
    );
    if (updated.length === 0) throw new NotFoundError("Listing not found");
    const member = await tx.query(
      `update collection_listings
          set "values" = ("values" || $3::text::jsonb)
                         - coalesce((select array_agg(k) from jsonb_array_elements_text($4::text::jsonb) k), '{}'::text[]),
              notes = $5, updated_at = now()
        where collection_id = $1 and listing_id = $2 returning listing_id`,
      [collectionId, listingId, JSON.stringify(values), JSON.stringify(cleared), notes],
    );
    if (member.length === 0) throw new NotFoundError("Listing is not in this collection");
  });
}

/** Marks a listing as no longer available (or available again), in every collection. */
export async function setListingUnavailable(db: Queryable, listingId: string, unavailable: boolean): Promise<void> {
  const rows = await db.query("update listings set unavailable = $2, updated_at = now() where id = $1 returning id", [
    listingId,
    unavailable,
  ]);
  if (rows.length === 0) throw new NotFoundError("Listing not found");
}

/** Deletes a listing everywhere: from every collection, with its values, notes and photo. */
export async function deleteListing(db: Queryable, listingId: string): Promise<void> {
  if (!isUuid(listingId)) throw new NotFoundError("Listing not found");
  const rows = await db.query("delete from listings where id = $1 returning id", [listingId]);
  if (rows.length === 0) throw new NotFoundError("Listing not found");
}

/**
 * Removes a listing from one collection, with that collection's values and notes for it.
 * The listing itself stays, along with its place in any other collection.
 */
export async function removeListingFromCollection(db: Queryable, collectionId: string, listingId: string): Promise<void> {
  if (!isUuid(collectionId) || !isUuid(listingId)) throw new NotFoundError("Listing is not in this collection");
  const rows = await db.query(
    "delete from collection_listings where collection_id = $1 and listing_id = $2 returning listing_id",
    [collectionId, listingId],
  );
  if (rows.length === 0) throw new NotFoundError("Listing is not in this collection");
}

// ---------- photos (L5) ----------
// Bytes travel as base64 text so both drivers (postgres.js and PGlite) behave the same.

const toBase64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

/** Sets or replaces a listing's photo. */
export async function setListingPhoto(db: Queryable, listingId: string, photo: PhotoUpload): Promise<void> {
  if (!isUuid(listingId)) throw new NotFoundError("Listing not found");
  const exists = await db.query("select 1 from listings where id = $1", [listingId]);
  if (exists.length === 0) throw new NotFoundError("Listing not found");
  await db.query(
    `insert into listing_photos (listing_id, content_type, image, thumbnail, width, height, updated_at)
     values ($1, $2, decode($3, 'base64'), decode($4, 'base64'), $5, $6, clock_timestamp())
     on conflict (listing_id) do update set content_type = excluded.content_type, image = excluded.image,
       thumbnail = excluded.thumbnail, width = excluded.width, height = excluded.height,
       updated_at = excluded.updated_at`,
    [listingId, photo.contentType, toBase64(photo.image), toBase64(photo.thumbnail), photo.width, photo.height],
  );
}

export async function deleteListingPhoto(db: Queryable, listingId: string): Promise<void> {
  if (!isUuid(listingId)) return;
  await db.query("delete from listing_photos where listing_id = $1", [listingId]);
}

/** A listing's photo (or its thumbnail), or null when it has none. */
export async function getListingPhoto(
  db: Queryable,
  listingId: string,
  size: "full" | "thumb",
): Promise<{ contentType: string; bytes: Buffer } | null> {
  if (!isUuid(listingId)) return null;
  const [row] = await db.query<{ content_type: string; data: string }>(
    `select content_type, encode(${size === "thumb" ? "thumbnail" : "image"}, 'base64') as data
       from listing_photos where listing_id = $1`,
    [listingId],
  );
  return row ? { contentType: row.content_type, bytes: Buffer.from(row.data, "base64") } : null;
}
