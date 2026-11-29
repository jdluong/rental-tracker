import "server-only";
import type { Queryable } from "./client";
import { fieldDefsSchema, type FieldDef } from "@/lib/fields";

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

