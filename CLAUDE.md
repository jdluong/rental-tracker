@AGENTS.md

# Rental Tracker

Product spec: https://claude.ai/artifact/8FiocZD341fLMwCV5w6G4K (P0/P1/P2 requirements, data model,
decisions). Check it before adding features. Refer to requirements by ID (e.g. L5) in commits
and PRs, and when one changes, update its status mark (✅ ◐ ⬜) in the spec and the README summary.

## Commands

- `npm run dev` — dev server on :3000 (embedded PGlite DB in `.data/pglite`; seeds an example collection when empty)
- `npm run db:seed` — add the example collection to the configured database (idempotent)
- `npm run check` — lint + typecheck + unit and component tests (Vitest; in-memory PGlite, jsdom)
- `npm run test:e2e` — production build + Playwright (desktop + phone). Pass `--trace off`.

## Conventions

- Next.js 16 with Cache Components: pages that read the DB await `connection()` inside a
  `<Suspense>` boundary. Visited pages stay mounted (hidden) for instant back navigation, so:
  - client components must handle props changing without a remount (see `CollectionView`), and
  - effects can unmount and re-run on the same DOM; never hand a DOM node to a library twice
    (see `components/map/osm.tsx`).
  - In Playwright, `getByLabel` can match inputs on hidden pages; use `visible()` from `e2e/helpers.ts`.
- SQL lives in `src/db/repo.ts` with `$1` placeholders. Pass jsonb as `JSON.stringify(x)` with a
  `::jsonb` cast so both drivers (postgres.js and PGlite) behave the same.
- Custom field values are keyed by the field's stable id, never its name. Value writes merge keys
  (`values || patch`) rather than replacing the object.
- Never add a migration edit after it ships; append a new entry in `src/db/migrations.ts`.
- Maps: `components/map/index.tsx` picks Google (browser key set) or Leaflet/OSM. Keep both
  providers on the same props, and in both, every pin is a button named after its listing with
  `aria-pressed` for the selection. `listings.lat`/`lng` are nullable (both or neither).
- Secrets: only `NEXT_PUBLIC_*` values may reach the browser. Server keys never get that prefix.

## Tests (required with every change)

- **Every change ships with its tests in the same commit.** A new or changed requirement gets
  tests that cover it; a bug fix gets a test that fails without the fix. Run `npm run check` and
  `npm run test:e2e` before committing; both must pass.
- **Name tests after spec IDs**: `L2: edit a listing's details` (several: `L1/L2: ...`). Tests that
  don't map to a requirement start with `infra:`. A failure should name the requirement that broke.
- **Where tests go**: pure logic and database code in `test/*.test.ts`; component behavior in
  `test/components/*.test.tsx` (start the file with `// @vitest-environment jsdom`; stub server
  actions and the map with `vi.mock`, using `test/components/fixtures.tsx`); user flows in
  `e2e/<section>.spec.ts`, using `test` and the helpers from `e2e/helpers.ts`.
- **Find elements the way a person does**, so moving or restyling things never breaks a test:
  `getByRole` with the visible name, `getByLabel`, `getByText`. Use `data-testid` only for a region
  with no natural name. **Never** locate elements by CSS class, DOM structure (`+`, `>`, `nth-child`,
  `nextElementSibling`), list position (`nth`), or screen coordinates. Asserting an order, e.g.
  `expect(rows).toHaveText([...])`, is fine.
- **If something can't be found by role and name, fix the markup** (give it an accessible name or
  label), not the test. That helps screen readers too.
- **Maps in e2e**: tap anywhere on the location map to place a pin (where doesn't matter); find pins
  with `mapPin(page, listingTitle)` and count them with `mapPins(page)`. Never depend on where a pin
  lands or what its price label says; two pins placed the same way overlap.
- **Assert outcomes, not implementation**: what the user sees, what gets saved or submitted, what a
  function returns. No assertions on internal state, class names, or a mock's own return value.
- **Phones**: details open full screen and the map/list are tabs; close details or switch tabs
  (`closeDetails`, `showList`, `showMap`) the way a person would.
- e2e builds without a Google key (`npm run test:e2e`), so tests never call paid APIs.
- **Failures**: a failed e2e test reruns once and that rerun is recorded to
  `test-results/<test>/video.webm`; watch it to see what happened. A test reported as "flaky"
  (failed, then passed on the rerun) is a bug in the test or the app: find the cause, don't ignore it.

