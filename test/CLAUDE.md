# Unit and component tests (Vitest)

The root CLAUDE.md rules apply; this adds how-to.

- **Where**: pure logic and database code in `test/*.test.ts`; component behavior in
  `test/components/*.test.tsx`.
- **Database tests** get a fresh, migrated database from `freshDb()` (`test/db.ts`) and must be
  listed in `databaseTests` in `vitest.config.ts`: they then run twice, on PGlite (local driver) and
  on a real Postgres server through postgres.js (production driver; started by
  `test/postgres-server.ts`, or set `TEST_DATABASE_URL`). A migration that changes existing data
  gets a test that inserts rows in the old shape, as production holds them, then migrates.
- **Component tests** start with `// @vitest-environment jsdom`. Stub server actions
  (`@/app/actions`) and the map (`@/components/map`) with `vi.mock`, using the shared data and
  stand-ins in `test/components/fixtures.tsx`. Mock `next/link` as a plain `<a>`.
- Query with React Testing Library (`screen.getByRole`, `getByLabelText`, `within(...)`) and act with
  `userEvent`. Don't query by class or `nextElementSibling`.
- **Make the setup able to fail**: a test must distinguish right from wrong behavior. E.g. when
  testing that an edit merges values, leave one value untouched and check it survives; when testing
  a limit, use enough items to reach it. No assertions on a mock's own return value or on internal
  state, and prefer one `expect` per fact over `expect(a && b).toBe(true)`.
