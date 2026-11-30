# Rental Tracker

A private web app for collecting rental listings into collections, tracking custom data per
collection, and comparing them in a synced list and map.

Spec: [Rental Tracker — Product & Technical Spec](https://claude.ai/artifact/8FiocZD341fLMwCV5w6G4K)

## Status

Maps use Google Maps when `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` is set, otherwise OpenStreetMap.

| # | Requirement (spec P0) | Status |
| --- | --- | --- |
| 1 | Manually add a listing to a collection, placed on the map | Done |
| 2 | Custom fields per collection (8 types), values per listing | Done |
| 3 | List view | Done |
| 4–5 | Map view, tap a pin for a preview and details | Done; Google path untested until a key exists |
| 12 | List and map share one selection | Done |
| 6 | Create / rename collections | Done (delete not yet) |
| — | Open a listing's details, edit a listing | Done |
| 7–11, 13–16 | Labels, favorites, filter/sort/search, remove/delete, add-existing, sign-in | Not started |

![Example collection: list and listing details](docs/screenshot.png)

## Run it locally

Requires Node 20.9+.

```bash
npm install
npm run dev
```

Open http://localhost:3000. No accounts or keys are needed: data is stored in an embedded Postgres
(PGlite) under `.data/pglite`. The first `npm run dev` adds an example collection,
"Example: SF search", with four custom fields and two made-up listings.

To add the example to another database (e.g. Supabase), run `npm run db:seed`. It does nothing if
the example already exists.

## Tests

```bash
npm run check      # lint + typecheck + unit tests
npm run test:e2e   # builds, then drives the app in Chromium (desktop and phone sizes)
```

## How it's built

- **Next.js 16** (App Router, Cache Components) + TypeScript + Tailwind CSS 4.
- **Data:** `src/db/` — plain SQL through a small driver interface. Uses Postgres (Supabase) when
  `DATABASE_URL`/`POSTGRES_URL` is set, otherwise PGlite. Migrations in `src/db/migrations.ts` run
  automatically on first connection.
- **Model** (see the spec's Data model section):
  - `listings` — built-in facts about a place, shared by every collection. `lat`/`lng` are optional:
    a listing without a pin shows in the list only.
  - `collections.fields` — the collection's own field definitions (JSON), each with a stable id.
  - `collection_listings` — membership + per-collection `values` (JSON keyed by field id) and notes.
- **Maps:** `src/components/map/` — one entry point; Google Maps with a browser key, else
  Leaflet/OpenStreetMap. Both implement the same `ListingsMap` and `LocationPicker`.
- **Mutations:** server actions in `src/app/actions.ts`, validated with Zod.

## Deploying

1. Create a Supabase project and set `DATABASE_URL` (or add the Vercel ↔ Supabase integration).
2. Import the repo in Vercel and set `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` and **`APP_PASSWORD`**. Until sign-in ships, it's the only thing
   keeping the app private.
3. Optional: `npm run db:seed` with `DATABASE_URL` set, to add the example collection.
