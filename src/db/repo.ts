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
import { labelDefsSchema, newLabelId, type LabelDef, type LabelInput } from "@/lib/labels";
import {
  findMatchingListing,
  listingDisplayTitle,
  type CollectionListing,
  type ListingFacts,
  type ListingMatchReason,
  type PropertyType,
} from "@/lib/listings";
import { mergeFieldsForCopy, mergeLabelsForCopy, renewDefinitions } from "@/lib/copy-listing";
import type { PhotoUpload } from "@/lib/photos";
import type { Destination, NewDestination, NewFreewayDestination } from "@/lib/destinations";
import { FREEWAY_CATEGORY, freewayLabel, freewayRefSchema } from "@/lib/freeways";
import type { RouteResult } from "@/lib/routes";
import { inArea } from "@/lib/watch/criteria";
import type { Stated, WatchMatch, WatchUnit } from "@/lib/watch/types";

export interface CollectionSummary {
  id: string;
  name: string;
  listingCount: number;
}

export interface Collection {
  id: string;
  name: string;
  fields: FieldDef[];
  labels: LabelDef[];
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

type CollectionRow = { id: string; name: string; fields: unknown; labels?: unknown };

function toCollection(r: CollectionRow): Collection {
  const fields = fieldDefsSchema.safeParse(r.fields);
  const labels = labelDefsSchema.safeParse(r.labels ?? []);
  return {
    id: r.id,
    name: r.name,
    fields: fields.success ? fields.data : [],
    labels: labels.success ? labels.data : [],
  };
}

export async function getCollection(db: Queryable, id: string): Promise<Collection | null> {
  if (!isUuid(id)) return null;
  const [row] = await db.query<CollectionRow>("select id, name, fields, labels from collections where id = $1", [id]);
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

/**
 * Deletes a collection with its fields, labels, and its values, notes and hearts on listings.
 * Listings that are in no other collection are deleted too (with their photos): nothing else
 * would show them. Listings also in another collection stay there. Returns how many listings
 * were deleted.
 */
export async function deleteCollection(db: Db, id: string): Promise<number> {
  if (!isUuid(id)) throw new NotFoundError("Collection not found");
  return db.transaction(async (tx) => {
    const deleted = await tx.query(
      `delete from listings l
        where exists (select 1 from collection_listings cl where cl.listing_id = l.id and cl.collection_id = $1)
          and not exists (select 1 from collection_listings cl where cl.listing_id = l.id and cl.collection_id <> $1)
        returning l.id`,
      [id],
    );
    const rows = await tx.query("delete from collections where id = $1 returning id", [id]);
    if (rows.length === 0) throw new NotFoundError("Collection not found");
    return deleted.length;
  });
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
  label_ids: unknown;
  unavailable: boolean;
  collection_count: number;
  photo_version: string | null;
  added_at: string;
}

/** Selects listings as seen in a collection (`cl`), with any `extra` columns. */
const listingSelect = (extra = "") => `
  select ${extra} l.id, cl.collection_id, l.title, l.address, l.unit, l.lat, l.lng, l.price, l.beds, l.baths, l.sqft,
         l.property_type, to_char(l.available_date, 'YYYY-MM-DD') as available_date, l.url, l.description, l.unavailable,
         ${iso("l.created_at")} as created_at, ${iso("l.updated_at")} as updated_at,
         cl."values", cl.notes, cl.is_favorite, cl.label_ids, ${iso("cl.added_at")} as added_at,
         (select count(*)::int from collection_listings other where other.listing_id = l.id) as collection_count,
         (select ${iso("p.updated_at")} from listing_photos p where p.listing_id = l.id) as photo_version
    from collection_listings cl
    join listings l on l.id = cl.listing_id`;
const LISTING_SELECT = listingSelect();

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
    labelIds: Array.isArray(r.label_ids) ? r.label_ids.filter((x): x is string => typeof x === "string") : [],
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
  labelIds: string[] = [],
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
      `insert into collection_listings (collection_id, listing_id, "values", notes, label_ids)
       values ($1, $2, $3::text::jsonb, $4, $5::text::jsonb)`,
      [collectionId, listing.id, JSON.stringify(values), notes, JSON.stringify(labelIds)],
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
  /** The listing's labels in this collection; left as they are when omitted. */
  labelIds?: string[],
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
              notes = $5, label_ids = coalesce($6::text::jsonb, label_ids), updated_at = now()
        where collection_id = $1 and listing_id = $2 returning listing_id`,
      [
        collectionId,
        listingId,
        JSON.stringify(values),
        JSON.stringify(cleared),
        notes,
        labelIds === undefined ? null : JSON.stringify(labelIds),
      ],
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

// ---------- copies (C3, C4) ----------
// A copy is a new, independent record: new listings, listing_photos and collection_listings rows,
// and new field and label ids. Nothing links it to its original. Cached routes aren't copied;
// they're recalculated (and cached) for the copy when needed. created_by/updated_by are left to
// their defaults, as every other write does until sign-in (A1) gives the server a user.

/** Copies a listing's row (facts, unavailable mark, date created) and its photo. Returns the copy's id. */
async function copyListingRecord(tx: Queryable, listingId: string): Promise<string> {
  const [row] = await tx.query<{ id: string }>(
    `insert into listings (title, address, unit, lat, lng, price, beds, baths, sqft, property_type,
                           available_date, url, description, unavailable, created_at)
     select title, address, unit, lat, lng, price, beds, baths, sqft, property_type,
            available_date, url, description, unavailable, created_at
       from listings where id = $1
     returning id`,
    [listingId],
  );
  if (!row) throw new NotFoundError("Listing not found");
  await tx.query(
    `insert into listing_photos (listing_id, content_type, image, thumbnail, width, height, updated_at)
     select $2, content_type, image, thumbnail, width, height, updated_at from listing_photos where listing_id = $1`,
    [listingId, row.id],
  );
  return row.id;
}

/**
 * C3: a new collection named `name` with copies of the source's fields, labels, display settings
 * and every listing (facts, photo, unavailable mark, favorite, labels, values, notes, date added and
 * date created). Fields and labels get new ids, and values and label ids are remapped to them.
 * One transaction. Returns the new collection's id.
 */
export async function duplicateCollection(db: Db, sourceId: string, name: string): Promise<string> {
  if (!isUuid(sourceId)) throw new NotFoundError("Collection not found");
  return db.transaction(async (tx) => {
    const [src] = await tx.query<CollectionRow & { display: unknown }>(
      "select id, name, fields, labels, display from collections where id = $1 for share",
      [sourceId],
    );
    if (!src) throw new NotFoundError("Collection not found");
    const { fields, labels } = toCollection(src);
    const renewed = renewDefinitions(fields, labels);
    const [created] = await tx.query<{ id: string }>(
      `insert into collections (name, fields, labels, display)
       values ($1, $2::text::jsonb, $3::text::jsonb, $4::text::jsonb) returning id`,
      [name, JSON.stringify(renewed.fields), JSON.stringify(renewed.labels), JSON.stringify(src.display ?? {})],
    );
    const members = await tx.query<{
      listing_id: string;
      is_favorite: boolean;
      label_ids: unknown;
      values: FieldValues;
      notes: string | null;
      status: string;
      added_at: string;
    }>(
      `select listing_id, is_favorite, label_ids, "values", notes, status, added_at::text as added_at
         from collection_listings where collection_id = $1 order by added_at, listing_id`,
      [sourceId],
    );
    for (const m of members) {
      const copyId = await copyListingRecord(tx, m.listing_id);
      const labelIds = Array.isArray(m.label_ids) ? m.label_ids.filter((x): x is string => typeof x === "string") : [];
      await tx.query(
        `insert into collection_listings (collection_id, listing_id, is_favorite, label_ids, "values", notes, status, added_at)
         values ($1, $2, $3, $4::text::jsonb, $5::text::jsonb, $6, $7, $8::timestamptz)`,
        [
          created.id,
          copyId,
          m.is_favorite,
          JSON.stringify(renewed.labelIds(labelIds)),
          JSON.stringify(renewed.values(m.values && typeof m.values === "object" ? m.values : {})),
          m.notes,
          m.status,
          m.added_at,
        ],
      );
    }
    return created.id;
  });
}

/** C4: the target already has this place; the user is asked before copying it again. */
export class DuplicateListingError extends Error {
  constructor(
    public existingTitle: string,
    public reason: ListingMatchReason,
  ) {
    super(`This collection already has ${existingTitle}`);
  }
}

export type CopyTarget = { collectionId: string } | { newCollectionName: string };

/**
 * C4: copies a listing from one collection into another (or into a new collection, created here),
 * as an independent listing with its facts, photo, unavailable mark, favorite, notes, labels and
 * values. Values and labels go to the target's fields and labels of the same name (and type); any
 * the target lacks are added to it first, as are missing choice options. Date added is now; date
 * created is the original's. With `move`, the original then leaves the source collection, and is
 * deleted if that leaves it in no collection (C1). Throws DuplicateListingError when the target has
 * a listing with the same normalized link, or the same address and unit, unless `allowDuplicate`.
 * One transaction. Returns where the copy is.
 */
export async function copyListingToCollection(
  db: Db,
  input: {
    fromCollectionId: string;
    listingId: string;
    to: CopyTarget;
    move?: boolean;
    allowDuplicate?: boolean;
  },
): Promise<{ collectionId: string; listingId: string }> {
  const { fromCollectionId, listingId, to } = input;
  if (!isUuid(fromCollectionId) || !isUuid(listingId)) throw new NotFoundError("Listing is not in this collection");
  if ("collectionId" in to && !isUuid(to.collectionId)) throw new NotFoundError("Collection not found");
  return db.transaction(async (tx) => {
    const targetId = "collectionId" in to ? to.collectionId : await createCollection(tx, to.newCollectionName);
    if (targetId === fromCollectionId) throw new Error("Pick another collection");
    const [target] = await tx.query<CollectionRow>(
      "select id, name, fields, labels from collections where id = $1 for update",
      [targetId],
    );
    if (!target) throw new NotFoundError("Collection not found");
    const [source] = await tx.query<CollectionRow>("select id, name, fields, labels from collections where id = $1", [
      fromCollectionId,
    ]);
    const [member] = await tx.query<
      { values: FieldValues; notes: string | null; is_favorite: boolean; label_ids: unknown; status: string } & Pick<
        ListingRow,
        "address" | "unit" | "url"
      >
    >(
      `select cl."values", cl.notes, cl.is_favorite, cl.label_ids, cl.status, l.address, l.unit, l.url
         from collection_listings cl join listings l on l.id = cl.listing_id
        where cl.collection_id = $1 and cl.listing_id = $2
        for update of cl`,
      [fromCollectionId, listingId],
    );
    if (!source || !member) throw new NotFoundError("Listing is not in this collection");

    if (!input.allowDuplicate) {
      const others = await tx.query<Pick<ListingRow, "title" | "address" | "unit" | "url">>(
        `select l.title, l.address, l.unit, l.url
           from collection_listings cl join listings l on l.id = cl.listing_id
          where cl.collection_id = $1`,
        [targetId],
      );
      const match = findMatchingListing(member, others);
      if (match) throw new DuplicateListingError(listingDisplayTitle(match.listing), match.reason);
    }

    const from = toCollection(source);
    const into = toCollection(target);
    const fields = mergeFieldsForCopy(from.fields, into.fields, member.values ?? {});
    const labelIds = Array.isArray(member.label_ids) ? member.label_ids.filter((x): x is string => typeof x === "string") : [];
    const labels = mergeLabelsForCopy(from.labels, into.labels, labelIds);
    await tx.query(
      `update collections set fields = $2::text::jsonb, labels = $3::text::jsonb, updated_at = now() where id = $1`,
      [targetId, JSON.stringify(fieldDefsSchema.parse(fields.fields)), JSON.stringify(labelDefsSchema.parse(labels.labels))],
    );

    const copyId = await copyListingRecord(tx, listingId);
    await tx.query(
      `insert into collection_listings (collection_id, listing_id, is_favorite, label_ids, "values", notes, status)
       values ($1, $2, $3, $4::text::jsonb, $5::text::jsonb, $6, $7)`,
      [targetId, copyId, member.is_favorite, JSON.stringify(labels.labelIds), JSON.stringify(fields.values), member.notes, member.status],
    );

    if (input.move) {
      await tx.query("delete from collection_listings where collection_id = $1 and listing_id = $2", [
        fromCollectionId,
        listingId,
      ]);
      // C1: a listing is never left in no collection.
      await tx.query(
        "delete from listings l where l.id = $1 and not exists (select 1 from collection_listings cl where cl.listing_id = l.id)",
        [listingId],
      );
    }
    return { collectionId: targetId, listingId: copyId };
  });
}

// ---------- favorites (H1) ----------

/** Hearts (or un-hearts) a listing in one collection. */
export async function setFavorite(db: Queryable, collectionId: string, listingId: string, favorite: boolean): Promise<void> {
  if (!isUuid(collectionId) || !isUuid(listingId)) throw new NotFoundError("Listing is not in this collection");
  const rows = await db.query(
    `update collection_listings set is_favorite = $3, updated_at = now()
      where collection_id = $1 and listing_id = $2 returning listing_id`,
    [collectionId, listingId, favorite],
  );
  if (rows.length === 0) throw new NotFoundError("Listing is not in this collection");
}

/** A listing favorited in one or more collections, as shown in the overall Favorites view. */
export interface FavoriteListing {
  /** The listing as seen in the first collection it's favorited in. */
  listing: CollectionListing;
  /** Every collection it's favorited in. */
  collections: { id: string; name: string }[];
}

/** Every listing favorited in any collection, each once; unavailable ones last. */
export async function listFavorites(db: Queryable): Promise<FavoriteListing[]> {
  const rows = await db.query<ListingRow & { collection_name: string }>(
    `${listingSelect("c.name as collection_name,")}
       join collections c on c.id = cl.collection_id
      where cl.is_favorite
      order by l.unavailable, l.created_at desc, l.id, c.name`,
  );
  const byListing = new Map<string, FavoriteListing>();
  for (const r of rows) {
    const entry = byListing.get(r.id) ?? { listing: toCollectionListing(r), collections: [] };
    entry.collections.push({ id: r.collection_id, name: r.collection_name });
    byListing.set(r.id, entry);
  }
  return [...byListing.values()];
}

/** How many different listings are favorited anywhere. */
export async function countFavorites(db: Queryable): Promise<number> {
  const [row] = await db.query<{ n: number }>(
    "select count(distinct listing_id)::int as n from collection_listings where is_favorite",
  );
  return Number(row.n);
}

// ---------- labels (F2) ----------

/** Read-modify-write of a collection's labels, locked against concurrent edits. */
async function withLabels(
  db: Db,
  collectionId: string,
  fn: (labels: LabelDef[], tx: Queryable) => Promise<LabelDef[]>,
): Promise<LabelDef[]> {
  if (!isUuid(collectionId)) throw new NotFoundError("Collection not found");
  return db.transaction(async (tx) => {
    const [row] = await tx.query<CollectionRow>(
      "select id, name, fields, labels from collections where id = $1 for update",
      [collectionId],
    );
    if (!row) throw new NotFoundError("Collection not found");
    const next = labelDefsSchema.parse(await fn(toCollection(row).labels, tx));
    await tx.query("update collections set labels = $2::text::jsonb, updated_at = now() where id = $1", [
      collectionId,
      JSON.stringify(next),
    ]);
    return next;
  });
}

export class DuplicateLabelError extends Error {}

function assertUniqueName(labels: LabelDef[], name: string, exceptId?: string) {
  if (labels.some((l) => l.id !== exceptId && l.name.toLowerCase() === name.toLowerCase()))
    throw new DuplicateLabelError(`A label named "${name}" already exists`);
}

export function addLabel(db: Db, collectionId: string, input: LabelInput): Promise<LabelDef[]> {
  return withLabels(db, collectionId, async (labels) => {
    assertUniqueName(labels, input.name);
    return [...labels, { id: newLabelId(labels.map((l) => l.id)), name: input.name, color: input.color }];
  });
}

/** Renames or recolors a label. Listings keep it: they refer to its id. */
export function updateLabel(db: Db, collectionId: string, labelId: string, input: LabelInput): Promise<LabelDef[]> {
  return withLabels(db, collectionId, async (labels) => {
    if (!labels.some((l) => l.id === labelId)) throw new NotFoundError("Label not found");
    assertUniqueName(labels, input.name, labelId);
    return labels.map((l) => (l.id === labelId ? { ...l, name: input.name, color: input.color } : l));
  });
}

export function moveLabel(db: Db, collectionId: string, labelId: string, delta: -1 | 1): Promise<LabelDef[]> {
  return withLabels(db, collectionId, async (labels) => {
    const i = labels.findIndex((l) => l.id === labelId);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= labels.length) return labels;
    const out = [...labels];
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  });
}

/** Deletes a label and takes it off every listing in this collection. */
export function deleteLabel(db: Db, collectionId: string, labelId: string): Promise<LabelDef[]> {
  return withLabels(db, collectionId, async (labels, tx) => {
    await tx.query("update collection_listings set label_ids = label_ids - $2::text where collection_id = $1", [
      collectionId,
      labelId,
    ]);
    return labels.filter((l) => l.id !== labelId);
  });
}

/** Puts a label on a listing, or takes it off. Other labels are untouched. */
export async function setListingLabel(
  db: Queryable,
  collectionId: string,
  listingId: string,
  labelId: string,
  on: boolean,
): Promise<void> {
  const collection = await getCollection(db, collectionId);
  if (!collection?.labels.some((l) => l.id === labelId)) throw new NotFoundError("Label not found");
  if (!isUuid(listingId)) throw new NotFoundError("Listing is not in this collection");
  const rows = await db.query(
    `update collection_listings
        set label_ids = case
              when not $4 then label_ids - $3::text
              when label_ids ? $3::text then label_ids
              else label_ids || jsonb_build_array($3::text)
            end,
            updated_at = now()
      where collection_id = $1 and listing_id = $2 returning listing_id`,
    [collectionId, listingId, labelId, on],
  );
  if (rows.length === 0) throw new NotFoundError("Listing is not in this collection");
}

/**
 * Labels used in other collections, offered as suggestions when adding a label.
 * Picking one copies its name and color; nothing stays linked.
 */
export async function listLabelSuggestions(
  db: Queryable,
  excludeCollectionId: string,
): Promise<Pick<LabelDef, "name" | "color">[]> {
  const rows = await db.query<{ labels: unknown }>(
    "select labels from collections where id <> $1 order by updated_at desc",
    [isUuid(excludeCollectionId) ? excludeCollectionId : "00000000-0000-0000-0000-000000000000"],
  );
  const seen = new Set<string>();
  const out: Pick<LabelDef, "name" | "color">[] = [];
  for (const r of rows) {
    for (const l of toCollection({ id: "", name: "", fields: [], labels: r.labels }).labels) {
      const key = l.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name: l.name, color: l.color });
    }
  }
  return out;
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

type LatLngPoint = { lat: number; lng: number };

// ---------- destinations (D1, D4) ----------
// One flat list, shared by both users and every collection.

type DestinationRow = {
  id: string;
  name: string;
  kind: Destination["kind"];
  freeway: unknown;
  address: string | null;
  lat: number | null;
  lng: number | null;
  category: string | null;
  place_id: string | null;
};

const toDestination = (r: DestinationRow): Destination => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  freeway: r.freeway ? freewayRefSchema.parse(typeof r.freeway === "string" ? JSON.parse(r.freeway) : r.freeway) : null,
  address: r.address,
  lat: r.lat === null ? null : Number(r.lat),
  lng: r.lng === null ? null : Number(r.lng),
  category: r.category,
  placeId: r.place_id,
});

const DESTINATION_COLUMNS = "id, name, kind, freeway, address, lat, lng, category, place_id";

/** Every destination, by name. */
export async function listDestinations(db: Queryable): Promise<Destination[]> {
  const rows = await db.query<DestinationRow>(
    `select ${DESTINATION_COLUMNS} from destinations order by lower(name), created_at`,
  );
  return rows.map(toDestination);
}

/** Saves a concrete destination (D4): a named place or address. */
export async function createDestination(db: Queryable, d: NewDestination): Promise<Destination> {
  const [row] = await db.query<DestinationRow>(
    `insert into destinations (name, kind, address, lat, lng, category, place_id)
     values ($1, 'concrete', $2, $3, $4, $5, $6)
     returning ${DESTINATION_COLUMNS}`,
    [d.name, d.address, d.lat, d.lng, d.category, d.placeId],
  );
  return toDestination(row);
}

/** Saves a freeway destination (D6), e.g. "405 N": no location, its address spells out the freeway. */
export async function createFreewayDestination(db: Queryable, d: NewFreewayDestination): Promise<Destination> {
  const [row] = await db.query<DestinationRow>(
    `insert into destinations (name, kind, freeway, address, category)
     values ($1, 'freeway', $2::text::jsonb, $3, $4)
     returning ${DESTINATION_COLUMNS}`,
    [d.name, JSON.stringify(d.freeway), freewayLabel(d.freeway), FREEWAY_CATEGORY],
  );
  return toDestination(row);
}

export async function renameDestination(db: Queryable, id: string, name: string): Promise<void> {
  if (!isUuid(id)) throw new NotFoundError("Destination not found");
  const rows = await db.query("update destinations set name = $2, updated_at = now() where id = $1 returning id", [
    id,
    name,
  ]);
  if (rows.length === 0) throw new NotFoundError("Destination not found");
}

export async function deleteDestination(db: Queryable, id: string): Promise<void> {
  if (!isUuid(id)) return;
  await db.query("delete from destinations where id = $1", [id]);
}

/** Routable destinations by id (located, or freeways: D6); others, and ids that don't exist, are left out. */
export async function getDestinations(db: Queryable, ids: string[]): Promise<Destination[]> {
  const valid = ids.filter(isUuid);
  if (valid.length === 0) return [];
  const rows = await db.query<DestinationRow>(
    `select ${DESTINATION_COLUMNS}
       from destinations where id = any($1::uuid[]) and (lat is not null or kind = 'freeway')`,
    [valid],
  );
  return rows.map(toDestination);
}

/** A listing's location, or null when it has none (or doesn't exist). */
export async function getListingLocation(db: Queryable, listingId: string): Promise<{ lat: number; lng: number } | null> {
  if (!isUuid(listingId)) return null;
  const [row] = await db.query<{ lat: number | null; lng: number | null }>(
    "select lat, lng from listings where id = $1",
    [listingId],
  );
  return row && row.lat !== null && row.lng !== null ? { lat: Number(row.lat), lng: Number(row.lng) } : null;
}

// ---------- route cache (D12) ----------
// A cache only: nothing about routes is stored on listings. Rows last 30 days, and a row whose
// listing or destination has moved since it was computed (beyond a tiny tolerance) is ignored.

/** How long a cached route stays valid. */
export const ROUTE_TTL_DAYS = 30;

/**
 * How far (in degrees, per axis) a location may differ from the one a route was saved with and
 * still count as the same: about 10 cm. Coordinates pass through JavaScript on their way into the
 * cache, and a database that prints floats with 15 digits returns ones like 34.020218299999996 as
 * 34.0202183, so exact equality would never match again. Rounding errs by under 1e-12 degrees; a
 * pin moved on purpose moves by 1e-5 (about 1 m) or more.
 */
export const ROUTE_COORD_TOLERANCE_DEG = 1e-6;

export interface CachedRouteKey {
  destinationId: string;
  tripKey: string;
}

/** Cached routes from a listing, for each (destination, trip) asked about that has one. */
export async function getCachedRoutes(
  db: Queryable,
  listingId: string,
  keys: CachedRouteKey[],
): Promise<(CachedRouteKey & RouteResult)[]> {
  const valid = keys.filter((k) => isUuid(k.destinationId));
  if (!isUuid(listingId) || valid.length === 0) return [];
  const rows = await db.query<{
    destination_id: string;
    trip_key: string;
    duration_s: number;
    distance_m: number;
    polyline: string;
    destination_lat: number;
    destination_lng: number;
    kind: Destination["kind"];
  }>(
    `select rc.destination_id, rc.trip_key, rc.duration_s, rc.distance_m, rc.polyline,
            rc.destination_lat, rc.destination_lng, d.kind
       from route_cache rc
       join listings l on l.id = rc.listing_id
        and abs(l.lat - rc.listing_lat) < $5 and abs(l.lng - rc.listing_lng) < $5
       join destinations d on d.id = rc.destination_id
        and (d.kind = 'freeway'
             or (abs(d.lat - rc.destination_lat) < $5 and abs(d.lng - rc.destination_lng) < $5))
       join unnest($2::uuid[], $3::text[]) as k(destination_id, trip_key)
         on k.destination_id = rc.destination_id and k.trip_key = rc.trip_key
      where rc.listing_id = $1
        and rc.computed_at > now() - make_interval(days => $4)`,
    [
      listingId,
      valid.map((k) => k.destinationId),
      valid.map((k) => k.tripKey),
      ROUTE_TTL_DAYS,
      ROUTE_COORD_TOLERANCE_DEG,
    ],
  );
  return rows.map((r) => ({
    destinationId: r.destination_id,
    tripKey: r.trip_key,
    durationS: Number(r.duration_s),
    distanceM: Number(r.distance_m),
    polyline: r.polyline,
    // D6: a freeway has no place of its own; the route went to this listing's entrance.
    ...(r.kind === "freeway" ? { place: { lat: Number(r.destination_lat), lng: Number(r.destination_lng) } } : {}),
  }));
}

/** Caches a computed route, replacing an older one for the same listing, destination and trip. */
export async function saveRoute(
  db: Queryable,
  route: {
    listingId: string;
    destinationId: string;
    tripKey: string;
    from: { lat: number; lng: number };
    to: { lat: number; lng: number };
  } & RouteResult,
): Promise<void> {
  await db.query(
    `insert into route_cache (listing_id, destination_id, trip_key, listing_lat, listing_lng,
                              destination_lat, destination_lng, duration_s, distance_m, polyline)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (listing_id, destination_id, trip_key) do update set
       listing_lat = excluded.listing_lat, listing_lng = excluded.listing_lng,
       destination_lat = excluded.destination_lat, destination_lng = excluded.destination_lng,
       duration_s = excluded.duration_s, distance_m = excluded.distance_m,
       polyline = excluded.polyline, computed_at = now()`,
    [
      route.listingId,
      route.destinationId,
      route.tripKey,
      route.from.lat,
      route.from.lng,
      route.to.lat,
      route.to.lng,
      route.durationS,
      route.distanceM,
      route.polyline,
    ],
  );
}

/** Drops expired routes, quick routes (D8) included. */
export async function deleteExpiredRoutes(db: Queryable): Promise<void> {
  await db.query("delete from route_cache where computed_at <= now() - make_interval(days => $1)", [ROUTE_TTL_DAYS]);
  await db.query("delete from quick_route_cache where computed_at <= now() - make_interval(days => $1)", [
    ROUTE_TTL_DAYS,
  ]);
}

// ---------- quick routes (D8) ----------
// Routes to a search result, which has no destination yet, keyed by the place's location. Adding
// the place as a destination moves them to route_cache, so they don't need calculating again.


/** The cached quick route from a listing (where it is now) to a place, for a trip, if any. */
export async function getQuickRoute(
  db: Queryable,
  listingId: string,
  place: LatLngPoint,
  tripKey: string,
): Promise<RouteResult | null> {
  if (!isUuid(listingId)) return null;
  const [row] = await db.query<{ duration_s: number; distance_m: number; polyline: string }>(
    `select q.duration_s, q.distance_m, q.polyline
       from quick_route_cache q
       join listings l on l.id = q.listing_id
        and abs(l.lat - q.listing_lat) < $6 and abs(l.lng - q.listing_lng) < $6
      where q.listing_id = $1 and q.trip_key = $2
        and abs(q.place_lat - $3) < $6 and abs(q.place_lng - $4) < $6
        and q.computed_at > now() - make_interval(days => $5)
      order by q.computed_at desc
      limit 1`,
    [listingId, tripKey, place.lat, place.lng, ROUTE_TTL_DAYS, ROUTE_COORD_TOLERANCE_DEG],
  );
  return row
    ? { durationS: Number(row.duration_s), distanceM: Number(row.distance_m), polyline: row.polyline }
    : null;
}

/** Caches a quick route to a place, replacing an older one for the same listing, place and trip. */
export async function saveQuickRoute(
  db: Queryable,
  route: { listingId: string; tripKey: string; from: LatLngPoint; to: LatLngPoint } & RouteResult,
): Promise<void> {
  await db.query(
    `delete from quick_route_cache
      where listing_id = $1 and trip_key = $2 and abs(place_lat - $3) < $5 and abs(place_lng - $4) < $5`,
    [route.listingId, route.tripKey, route.to.lat, route.to.lng, ROUTE_COORD_TOLERANCE_DEG],
  );
  await db.query(
    `insert into quick_route_cache (listing_id, trip_key, listing_lat, listing_lng, place_lat, place_lng,
                                    duration_s, distance_m, polyline)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      route.listingId,
      route.tripKey,
      route.from.lat,
      route.from.lng,
      route.to.lat,
      route.to.lng,
      route.durationS,
      route.distanceM,
      route.polyline,
    ],
  );
}

/**
 * A place was just saved as a destination: its quick routes (from any listing, for any trip) become
 * its cached routes (D8, D12).
 */
export async function adoptQuickRoutes(db: Queryable, destinationId: string, place: LatLngPoint): Promise<void> {
  const match = "abs(place_lat - $2) < $4 and abs(place_lng - $3) < $4";
  const params = [destinationId, place.lat, place.lng, ROUTE_COORD_TOLERANCE_DEG, ROUTE_TTL_DAYS];
  await db.query(
    `insert into route_cache (listing_id, destination_id, trip_key, listing_lat, listing_lng,
                              destination_lat, destination_lng, duration_s, distance_m, polyline, computed_at)
     select distinct on (listing_id, trip_key)
            listing_id, $1::uuid, trip_key, listing_lat, listing_lng, place_lat, place_lng,
            duration_s, distance_m, polyline, computed_at
       from quick_route_cache
      where ${match} and computed_at > now() - make_interval(days => $5)
      order by listing_id, trip_key, computed_at desc
     on conflict (listing_id, destination_id, trip_key) do nothing`,
    params,
  );
  await db.query(
    "delete from quick_route_cache where abs(place_lat - $1) < $3 and abs(place_lng - $2) < $3",
    [place.lat, place.lng, ROUTE_COORD_TOLERANCE_DEG],
  );
}

// ---------- property manager watch (W3–W5) ----------
// Its own table, apart from collections and listings. `status` moves from "match" (on the Review page)
// to "added" or "deleted"; rows are kept so a unit never comes back.

type WatchRow = {
  id: string;
  site: string;
  unit_key: string;
  url: string;
  address: string;
  unit: string | null;
  rent: number | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  photo_url: string | null;
  laundry: Stated;
  dogs: Stated;
  lat: number | null;
  lng: number | null;
};

const toWatchMatch = (r: WatchRow): WatchMatch => ({
  id: r.id,
  site: r.site,
  key: r.unit_key,
  url: r.url,
  address: r.address,
  unit: r.unit,
  rent: r.rent,
  beds: r.beds,
  baths: r.baths,
  sqft: r.sqft,
  photoUrl: r.photo_url,
  laundry: r.laundry,
  dogs: r.dogs,
  lat: r.lat,
  lng: r.lng,
});

const WATCH_COLUMNS =
  "id, site, unit_key, url, address, unit, rent, beds, baths, sqft, photo_url, laundry, dogs, lat, lng";

/**
 * The matches waiting on the Review page, newest check first, then cheapest. Ones outside the area (W2)
 * are hidden, not deleted: widening the area brings them back.
 */
export async function listWatchMatches(db: Queryable): Promise<WatchMatch[]> {
  const rows = await db.query<WatchRow>(
    `select ${WATCH_COLUMNS} from watch_units where status = 'match' order by found_at desc, rent, address, unit, id`,
  );
  return rows.map(toWatchMatch).filter((m) => inArea(m.address));
}

export async function countWatchMatches(db: Queryable): Promise<number> {
  return (await listWatchMatches(db)).length;
}

export async function getWatchMatch(db: Queryable, id: string): Promise<WatchMatch | null> {
  if (!isUuid(id)) return null;
  const [row] = await db.query<WatchRow>(
    `select ${WATCH_COLUMNS} from watch_units where id = $1 and status = 'match'`,
    [id],
  );
  return row ? toWatchMatch(row) : null;
}

/** W5: the keys of every unit ever matched, by site, whether it's waiting, added or deleted. */
export async function listKnownWatchKeys(db: Queryable): Promise<Map<string, Set<string>>> {
  const rows = await db.query<{ site: string; unit_key: string }>("select site, unit_key from watch_units");
  const known = new Map<string, Set<string>>();
  for (const r of rows) known.set(r.site, (known.get(r.site) ?? new Set()).add(r.unit_key));
  return known;
}

/** Saves new matches and returns how many were new. A unit already known is left exactly as it is. */
export function saveWatchMatches(db: Db, site: string, units: WatchUnit[]): Promise<number> {
  return db.transaction(async (tx) => {
    let saved = 0;
    for (const u of units) {
      const rows = await tx.query(
        `insert into watch_units (site, unit_key, url, address, unit, rent, beds, baths, sqft, photo_url, laundry, dogs, lat, lng)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         on conflict (site, unit_key) do nothing returning id`,
        [site, u.key, u.url, u.address, u.unit, u.rent, u.beds, u.baths, u.sqft, u.photoUrl, u.laundry, u.dogs, u.lat, u.lng],
      );
      saved += rows.length;
    }
    return saved;
  });
}

/** Takes a match off the Review page for good. Throws if it's already gone (e.g. handled in another tab). */
async function closeWatchMatch(db: Queryable, id: string, status: "added" | "deleted"): Promise<void> {
  const rows = isUuid(id)
    ? await db.query("update watch_units set status = $2, updated_at = now() where id = $1 and status = 'match' returning id", [
        id,
        status,
      ])
    : [];
  if (rows.length === 0) throw new NotFoundError("This unit is no longer in Review");
}

export async function deleteWatchMatch(db: Queryable, id: string): Promise<void> {
  await closeWatchMatch(db, id, "deleted");
}

/**
 * W5: creates a listing from a match in a collection, with its photo, and takes the match off the Review
 * page. All or nothing, so a failure leaves the match in Review and two presses can't add it twice.
 */
export function addWatchMatchToCollection(
  db: Db,
  id: string,
  collectionId: string,
  facts: ListingFacts,
  photo: PhotoUpload | null,
): Promise<string> {
  return db.transaction(async (tx) => {
    await closeWatchMatch(tx, id, "added");
    if (!(await getCollection(tx, collectionId))) throw new NotFoundError("Collection not found");
    // Runs in this transaction instead of opening its own.
    const nested: Db = { ...tx, transaction: (fn) => fn(tx), close: async () => {} };
    const listingId = await createListingInCollection(nested, collectionId, facts, {}, null);
    if (photo) await setListingPhoto(tx, listingId, photo);
    return listingId;
  });
}
