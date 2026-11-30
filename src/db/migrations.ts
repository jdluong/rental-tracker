// Schema migrations, applied in order by `migrate()` in ./client.ts.
// Kept as TypeScript strings (not .sql files) so they are bundled with the
// server code on Vercel without extra file-tracing config.
// Never edit a migration that has shipped; add a new one instead.

export const migrations: { id: string; sql: string }[] = [
  {
    id: "001_init",
    sql: /* sql */ `
      create table collections (
        id          uuid primary key default gen_random_uuid(),
        name        text not null check (length(trim(name)) > 0),
        -- Array of FieldDef (see src/lib/fields.ts), owned by this collection.
        fields      jsonb not null default '[]'::jsonb,
        -- Array of LabelDef. Unused until labels ship (P0 #7).
        labels      jsonb not null default '[]'::jsonb,
        -- Display settings: hidden built-in fields, future pin style.
        display     jsonb not null default '{}'::jsonb,
        created_by  uuid,
        updated_by  uuid,
        created_at  timestamptz not null default now(),
        updated_at  timestamptz not null default now()
      );

      -- One rental unit: built-in facts only, shared by every collection it is in.
      create table listings (
        id              uuid primary key default gen_random_uuid(),
        title           text,
        address         text not null check (length(trim(address)) > 0),
        unit            text,
        -- Map position. Optional until the map ships (needs a Google Maps key); both or neither.
        lat             double precision check (lat between -90 and 90),
        lng             double precision check (lng between -180 and 180),
        price           integer check (price >= 0),
        beds            double precision check (beds >= 0),
        baths           double precision check (baths >= 0),
        sqft            integer check (sqft >= 0),
        property_type   text check (property_type in ('apartment','house','condo','townhouse','room','other')),
        available_date  date,
        urls            jsonb not null default '[]'::jsonb,
        photos          jsonb not null default '[]'::jsonb,
        description     text,
        created_by      uuid,
        updated_by      uuid,
        created_at      timestamptz not null default now(),
        updated_at      timestamptz not null default now(),
        check ((lat is null) = (lng is null))
      );

      -- A listing's membership in a collection, plus everything specific to that collection.
      create table collection_listings (
        collection_id  uuid not null references collections(id) on delete cascade,
        listing_id     uuid not null references listings(id) on delete cascade,
        is_favorite    boolean not null default false,
        label_ids      jsonb not null default '[]'::jsonb,
        -- Custom field values keyed by FieldDef.id, e.g. {"f_8x2k": "garage"}.
        "values"       jsonb not null default '{}'::jsonb,
        notes          text,
        status         text not null default 'active' check (status in ('active','needs_review')),
        added_at       timestamptz not null default now(),
        created_by     uuid,
        updated_by     uuid,
        updated_at     timestamptz not null default now(),
        primary key (collection_id, listing_id)
      );

      create index collection_listings_listing_idx on collection_listings (listing_id);
      create index collection_listings_favorite_idx on collection_listings (listing_id) where is_favorite;
    `,
  },
  {
    // L4: one link per listing. Keeps the first of any existing links.
    id: "002_single_link",
    sql: /* sql */ `
      alter table listings add column url text;
      update listings set url = urls ->> 0 where jsonb_array_length(urls) > 0;
      alter table listings drop column urls;
    `,
  },
  {
    // L6: a listing that's no longer available (e.g. rented). Per listing, so it shows everywhere.
    id: "003_unavailable",
    sql: /* sql */ `
      alter table listings add column unavailable boolean not null default false;
    `,
  },
  {
    // L5: one photo per listing, compressed in the browser. Stored in the database (not file
    // storage) so it works the same locally, in previews and in tests, and goes with the listing.
    id: "004_listing_photos",
    sql: /* sql */ `
      create table listing_photos (
        listing_id   uuid primary key references listings(id) on delete cascade,
        content_type text not null check (content_type in ('image/webp', 'image/jpeg', 'image/png')),
        image        bytea not null,
        thumbnail    bytea not null,
        width        integer not null check (width > 0),
        height       integer not null check (height > 0),
        updated_at   timestamptz not null default now()
      );
      alter table listings drop column photos;
    `,
  },
];
