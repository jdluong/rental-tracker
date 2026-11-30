@AGENTS.md

# Rental Tracker

Product spec: https://claude.ai/artifact/8FiocZD341fLMwCV5w6G4K (P0/P1/P2 requirements, data model,
decisions). Check it before adding features. Refer to requirements by ID (e.g. L5) in commits
and PRs, and when one changes, update its status mark (✅ ◐ ⬜) in the spec and the README summary.

## Commands

- `npm run dev` — dev server on :3000 (embedded PGlite DB in `.data/pglite`; seeds an example collection when empty)
- `npm run db:seed` — add the example collection to the configured database (idempotent)
- `npm run check` — lint + typecheck + unit tests (Vitest, runs against in-memory PGlite)
- `npm run test:e2e` — production build + Playwright (desktop + phone). Pass `--trace off`.

## Conventions

- Next.js 16 with Cache Components: pages that read the DB await `connection()` inside a
  `<Suspense>` boundary. Visited pages stay mounted (hidden) for instant back navigation, so:
  - client components must handle props changing without a remount (see `CollectionView`), and
  - effects can unmount and re-run on the same DOM; never hand a DOM node to a library twice
    (see `components/map/osm.tsx`).
  - In Playwright, `getByLabel` can match inputs on hidden pages; add `.filter({ visible: true })`.
- SQL lives in `src/db/repo.ts` with `$1` placeholders. Pass jsonb as `JSON.stringify(x)` with a
  `::jsonb` cast so both drivers (postgres.js and PGlite) behave the same.
- Custom field values are keyed by the field's stable id, never its name. Value writes merge keys
  (`values || patch`) rather than replacing the object.
- Never add a migration edit after it ships; append a new entry in `src/db/migrations.ts`.
- Maps: `components/map/index.tsx` picks Google (browser key set) or Leaflet/OSM. Keep both
  providers on the same props. `listings.lat`/`lng` are nullable (both or neither).
- e2e builds without a Google key (`npm run test:e2e`), so tests never call paid APIs.
- Secrets: only `NEXT_PUBLIC_*` values may reach the browser. Server keys never get that prefix.
