@AGENTS.md

# Rental Tracker

Product spec: https://claude.ai/artifact/8FiocZD341fLMwCV5w6G4K (P0/P1/P2 requirements, data model,
decisions). Check it before adding features. Refer to requirements by ID (e.g. L5) in commits
and PRs, and when one changes, update its status mark (✅ ◐ ⬜) in the spec and the README summary.

## Commands

- `npm run dev` — dev server on :3000 (embedded PGlite DB in `.data/pglite`; seeds an example collection when empty)
- `npm run db:seed` — add the example collection to the configured database (idempotent)
- `npm run check` — lint + typecheck + unit and component tests (Vitest; database tests run on
  in-memory PGlite and on a throwaway real Postgres; jsdom)
- `npm run test:e2e` — production build + Playwright (desktop + phone) on a throwaway real
  Postgres. Pass `--trace off`.
- `npm run shot:phone -- [path] [out.png]` — screenshot a page of the running app as it looks on the
  owner's iPhone 17 Pro in Safari, framed with its status bar and toolbar (`e2e/iphone-safari.ts`).

## When to show screenshots first

- **Purely visual changes** (sizes, spacing, positions, colors, what shows on phone vs desktop): show
  framed screenshots (`npm run shot:phone`, plus desktop if it changes) and wait for the owner's
  approval before writing tests, committing and pushing.
- **Everything else** (features, behavior, bug fixes, data): test, commit and push without asking.
- A change that is both: screenshot the visual part and wait.
- The owner's words in a request override this: "show me first" or "just push" win.

## Conventions

- Next.js 16 with Cache Components: pages that read the DB await `connection()` inside a
  `<Suspense>` boundary. Visited pages stay mounted (hidden) for instant back navigation, so:
  - client components must handle props changing without a remount (see `CollectionView`), and
  - effects can unmount and re-run on the same DOM; never hand a DOM node to a library twice
    (see `components/map/osm.tsx`).
- SQL lives in `src/db/repo.ts` with `$1` placeholders. Pass jsonb as `JSON.stringify(x)` with a
  `$1::text::jsonb` cast so both drivers (postgres.js and PGlite) store the same JSON.
- Custom field values are keyed by the field's stable id, never its name. Value writes merge keys
  (`values || patch`) rather than replacing the object.
- Never add a migration edit after it ships; append a new entry in `src/db/migrations.ts`.
- Production runs postgres.js against Supabase; local dev runs PGlite. They differ (e.g.
  postgres.js re-encodes a string sent to a `$1::jsonb` param), so database tests run on both and
  e2e runs on a real Postgres.
- Maps: `components/map/index.tsx` picks Google (browser key set) or Leaflet/OSM. Keep both
  providers on the same props, and in both, every pin is a button named after its listing with
  `aria-pressed` for the selection. `listings.lat`/`lng` are nullable (both or neither).
- Secrets: only `NEXT_PUBLIC_*` values may reach the browser. Server keys never get that prefix.

## Tests (required with every change)

- **Every change ships with its tests in the same commit.** A new or changed requirement gets
  tests that cover it; a bug fix gets a test that fails without the fix. Run `npm run check` and
  `npm run test:e2e` before committing; both must pass.
- **Name tests after spec IDs**: `L2: edit a listing's details` (several: `L1/L2: ...`); tests that
  don't map to a requirement start with `infra:`.
- **Find elements the way a person does**: by role and visible name, label, or text. Never by CSS
  class, DOM structure, list position, or screen coordinates. If something can't be found by role
  and name, fix the markup (give it an accessible name), not the test.
- **Assert outcomes, not implementation**: what the user sees, what gets saved or submitted, what a
  function returns.
- How-to details: `test/CLAUDE.md` (unit and component tests) and `e2e/CLAUDE.md` (user flows).
