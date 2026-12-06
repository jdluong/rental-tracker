# End-to-end tests (Playwright)

The root CLAUDE.md rules apply; this adds how-to.

- One file per spec section (`collections`, `fields`, `listings`, `viewing`, ...). Import `test`,
  `expect` and the helpers from `./helpers`: its `test` fails any test that hits an uncaught page
  error, and the helpers (`createCollection`, `addField`, `addListing`, `fillListingForm`,
  `details`, `listRow`, ...) find everything by role, label or text.
- Use `data-testid` only for a region with no natural name. Asserting an order is fine, e.g.
  `expect(listRows(page)).toHaveText([...])`; locating by position (`nth`) is not.
- Next.js keeps visited pages mounted but hidden, and `getByLabel` also matches hidden inputs: wrap
  it with `visible()`.
- **Maps**: tap anywhere on the location map to place a pin (`fillListingForm(page, { pin: true })`);
  find pins with `mapPin(page, listingTitle)` and count them with `mapPins(page)`. Never depend on
  where a pin lands or what its price label says; two pins placed the same way overlap.
- **Photos**: upload with `getByLabel("Upload photo").setInputFiles(PHOTO_FIXTURE)`, paste with
  `pasteImage(page)`, and check a photo really loaded with `expectImageLoaded(img)`.
- **Phones** (every test also runs on a phone size: the owner's iPhone 17 Pro, with the 402×714 page
  area Safari leaves between its status bar and floating toolbar, see `iphone-safari.ts`): details
  open full screen and list/map are tabs.
  Close details or switch tabs (`closeDetails`, `showList`, `showMap`) the way a person would.
- `npm run test:e2e` builds without a Google key, so tests never call paid APIs, and runs the app
  on a fresh, throwaway real Postgres (`e2e/server.mts`), through the same driver as production.
- **Sign-in**: every test runs on a server without `APP_PASSWORD`, except `sign-in.spec.ts`, which the
  `sign-in` project runs against a second server that has it set (`e2e/site-password.ts`).
- **Failures**: a failed test reruns once and that rerun is recorded to
  `test-results/<test>/video.webm`; watch it to see what happened. A test reported as "flaky"
  (failed, then passed on the rerun) is a bug in the test or the app: find the cause, don't ignore it.
