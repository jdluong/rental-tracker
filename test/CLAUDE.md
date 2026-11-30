# Unit and component tests (Vitest)

The root CLAUDE.md rules apply; this adds how-to.

- **Where**: pure logic and database code in `test/*.test.ts` (database tests use an in-memory
  PGlite via `openDb({ url: "", pgliteDir: "memory://" })`); component behavior in
  `test/components/*.test.tsx`.
- **Component tests** start with `// @vitest-environment jsdom`. Stub server actions
  (`@/app/actions`) and the map (`@/components/map`) with `vi.mock`, using the shared data and
  stand-ins in `test/components/fixtures.tsx`. Mock `next/link` as a plain `<a>`.
- Query with React Testing Library (`screen.getByRole`, `getByLabelText`, `within(...)`) and act with
  `userEvent`. Don't query by class or `nextElementSibling`.
- **Make the setup able to fail**: a test must distinguish right from wrong behavior. E.g. when
  testing that an edit merges values, leave one value untouched and check it survives; when testing
  a limit, use enough items to reach it. No assertions on a mock's own return value or on internal
  state, and prefer one `expect` per fact over `expect(a && b).toBe(true)`.
