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
    //
    // First repairs JSON written by the original code through postgres.js (production), which
    // stored each JSON value as a JSON string ('"[...]"'), and turned an edited listing's values
    // into an array of such strings. Correct data is left as it is.
    id: "002_single_link",
    sql: /* sql */ `
      update collections set
        fields  = case when jsonb_typeof(fields)  = 'string' then (fields  #>> '{}')::jsonb else fields end,
        labels  = case when jsonb_typeof(labels)  = 'string' then (labels  #>> '{}')::jsonb else labels end,
        display = case when jsonb_typeof(display) = 'string' then (display #>> '{}')::jsonb else display end
      where 'string' in (jsonb_typeof(fields), jsonb_typeof(labels), jsonb_typeof(display));

      update listings set urls = (urls #>> '{}')::jsonb where jsonb_typeof(urls) = 'string';

      update collection_listings set label_ids = (label_ids #>> '{}')::jsonb
      where jsonb_typeof(label_ids) = 'string';

      -- An array of values: merge its objects in order, later keys winning.
      update collection_listings cl set "values" = case jsonb_typeof(cl."values")
          when 'string' then (cl."values" #>> '{}')::jsonb
          else coalesce((
            select jsonb_object_agg(kv.key, kv.value order by e.ord)
            from jsonb_array_elements(cl."values") with ordinality as e(elem, ord)
            cross join lateral (
              select case when jsonb_typeof(e.elem) = 'string' then (e.elem #>> '{}')::jsonb else e.elem end as obj
            ) parsed
            cross join lateral jsonb_each(case when jsonb_typeof(parsed.obj) = 'object' then parsed.obj else '{}'::jsonb end) kv
          ), '{}'::jsonb)
        end
      where jsonb_typeof(cl."values") in ('string', 'array');

      alter table listings add column url text;
      update listings set url = urls ->> 0 where jsonb_typeof(urls) = 'array' and jsonb_array_length(urls) > 0;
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
  {
    // D1/D4: one flat list of destinations, shared by both users (not per collection). Concrete
    // destinations have a fixed place; fuzzy ones (D5, later) resolve per listing, so no location.
    id: "005_destinations",
    sql: /* sql */ `
      create table destinations (
        id          uuid primary key default gen_random_uuid(),
        name        text not null check (length(trim(name)) > 0),
        kind        text not null default 'concrete' check (kind in ('concrete', 'fuzzy')),
        address     text,
        lat         double precision check (lat between -90 and 90),
        lng         double precision check (lng between -180 and 180),
        -- The place type the search gave it, e.g. "grocery_store".
        category    text,
        created_by  uuid,
        updated_by  uuid,
        created_at  timestamptz not null default now(),
        updated_at  timestamptz not null default now(),
        check ((lat is null) = (lng is null)),
        check (kind <> 'concrete' or lat is not null)
      );
    `,
  },
  {
    // D15: Google's place id, so "Open in Google Maps" opens the exact place. Google allows storing
    // place ids indefinitely. Empty for places found through OpenStreetMap.
    id: "006_destination_place_id",
    sql: /* sql */ `
      alter table destinations add column place_id text;
    `,
  },
  {
    // D7: a destination can override the trip's direction ("to": listing → destination, "from":
    // destination → listing; none follows the trip settings). D12: routes cached per listing,
    // destination and trip (mode, time, direction...), shared by both users. A cache only: rows
    // expire after 30 days, and a row whose listing or destination has moved since is ignored.
    id: "007_routes",
    sql: /* sql */ `
      alter table destinations add column direction text check (direction in ('to', 'from'));

      create table route_cache (
        listing_id      uuid not null references listings(id) on delete cascade,
        destination_id  uuid not null references destinations(id) on delete cascade,
        trip_key        text not null,
        listing_lat     double precision not null,
        listing_lng     double precision not null,
        destination_lat double precision not null,
        destination_lng double precision not null,
        duration_s      integer not null check (duration_s >= 0),
        distance_m      integer not null check (distance_m >= 0),
        polyline        text not null,
        computed_at     timestamptz not null default now(),
        primary key (listing_id, destination_id, trip_key)
      );
    `,
  },
  {
    // D7: the per-destination direction override was dropped; every route follows the trip
    // settings' direction. Cached routes keep working: their key already names the direction.
    id: "008_drop_destination_direction",
    sql: /* sql */ `
      alter table destinations drop column direction;
    `,
  },
  {
    // D8: quick routes to search results, which have no destination yet. Keyed by the place's
    // location; when the place is added as a destination, its quick routes move to route_cache.
    // A cache only, like route_cache: rows expire after 30 days.
    id: "009_quick_route_cache",
    sql: /* sql */ `
      create table quick_route_cache (
        listing_id      uuid not null references listings(id) on delete cascade,
        trip_key        text not null,
        listing_lat     double precision not null,
        listing_lng     double precision not null,
        place_lat       double precision not null,
        place_lng       double precision not null,
        duration_s      integer not null check (duration_s >= 0),
        distance_m      integer not null check (distance_m >= 0),
        polyline        text not null,
        computed_at     timestamptz not null default now()
      );
      create index quick_route_cache_place on quick_route_cache (place_lat, place_lng);
    `,
  },
  {
    // D6: freeway destinations ("405 N"). No fixed location: each listing routes to its own nearest
    // entrance, found when routes are calculated. `freeway` holds what finding it needs (number,
    // route networks, direction), as JSON, so other kinds of destination can follow.
    id: "010_freeway_destinations",
    sql: /* sql */ `
      alter table destinations drop constraint destinations_kind_check;
      alter table destinations add constraint destinations_kind_check
        check (kind in ('concrete', 'fuzzy', 'freeway'));
      alter table destinations add column freeway jsonb;
      alter table destinations add constraint destinations_freeway_check
        check ((kind = 'freeway') = (freeway is not null));
    `,
  },
  {
    // W3–W5: units the property manager watch has matched. A row stays after its unit is added to a
    // collection or deleted, so a later check never brings it back. Deliberately unconnected to the
    // other tables: dropping this one removes the feature's data.
    id: "011_watch_units",
    sql: /* sql */ `
      create table watch_units (
        id         uuid primary key default gen_random_uuid(),
        site       text not null,
        unit_key   text not null,
        status     text not null default 'match' check (status in ('match', 'added', 'deleted')),
        url        text not null,
        address    text not null,
        unit       text,
        rent       integer,
        beds       double precision,
        baths      double precision,
        sqft       integer,
        photo_url  text,
        -- Null: the site doesn't say.
        laundry    text check (laundry in ('yes', 'no')),
        dogs       text check (dogs in ('yes', 'no')),
        lat        double precision,
        lng        double precision,
        found_at   timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        unique (site, unit_key)
      );
    `,
  },
];
