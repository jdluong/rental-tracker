# Rental Tracker

A private web app for collecting rental listings into collections, tracking custom data per
collection, and comparing them in a synced list and map.

Spec: [Rental Tracker — Product & Technical Spec](https://claude.ai/artifact/8FiocZD341fLMwCV5w6G4K)

## Status

Maps use Google Maps when `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` is set, otherwise OpenStreetMap.

Requirement status is tracked in the spec, where each P0 item has an ID and a mark
(✅ done · ◐ partly done · ⬜ not started). Summary:

| Status | P0 requirements |
| --- | --- |
| ✅ Done | C1 collections: create, rename, delete · C3 duplicate a collection · C4 copy or move a listing to another collection · L1–L6 listings: add, edit, delete, notes, one link, photos (paste or upload), no longer available · F1 custom fields · F2 labels · H1–H2 favorites (hearts, "All | ♥" tabs above the list, overall Favorites view) · V1–V6 list, map, pin details, synced selection, open in Google Maps, Street View in details (Google map only) · S1 filter and sort · S2 search (list and map show the same results) |
| ◐ Partly | A1 access (shared password until sign-in) |

| Status | P1 requirements |
| --- | --- |
| ✅ Done | D1 one shared list of destinations · D2 travel time from the selected listing · D3 routes on the map with their travel times, highlighted when pressed or hovered · D4 concrete destinations (a named place or address) · D6 freeway entrances ("405 N"; the 405, 5, 10 and 101: each listing routes to its nearest entrance, from OpenStreetMap ramps) · D7 trip settings · D8 quick route on a search result (its time and a highlighted route on the map, kept when the place is added) · D9 check which destinations to route to · D10 destinations panel on the map · D11 add a destination by place search, and "Filter saved…" · D12 routes calculated on request and cached · D13 destinations on the home page, beside the collections (add, filter, rename, delete) · D14 a pin for every destination on the map (press one to highlight it; tap a pin to select its row) · D15 open a destination in Google Maps · X1 fill a listing from pasted text (Claude Haiku fills the empty fields; nothing saves until Save) · X4 add a listing from Safari's share sheet (an iPhone Shortcut opens `/new?url=…`; Paste & fill; sign-in page) · W1–W5 property manager watch (Check sites reads four managers' own sites; matches wait on `/review` to add to a collection or delete for good) |

| Status | Polish |
| --- | --- |
| ✅ Done | UI3 delete as a trash-can icon · UI8 Destinations button in the destinations color · UI9 shorter destinations card, both cards as map insets · UI11 hovering a list row highlights its pin · UI12 listing preview card in the map's top-left corner · UI13 hovering a destination row highlights its route · UI14 the destinations sheet scrolls as one · UI15 compact phone sheet with peek and expanded heights · UI16 search and sort tucked away on a phone's Map tab · UI17 bigger, easier-to-spot listing pins (white speech bubbles) · UI18 Destinations button at the bottom left on a phone · UI19 collection header with name, Add listing, Manage fields and labels and Back to home · UI20 search and filters inset on desktop · UI21 listing details as a floating, collapsible card over the map on desktop · UI22 compact details header and a named Details section · UI23 a ⋯ menu beside the collection name (Rename, Duplicate…, Delete…) · UI24 dropdown arrows inset from the edge · UI25 Calculate routes in the destinations color · UI26 no fold chevron and a bigger ✕ in a phone's details |

C2 (add a listing to another collection) moved to the backlog.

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
  - `collections.fields` / `labels` — the collection's own field and label definitions (JSON), each
    with a stable id.
  - `collection_listings` — membership + per-collection `values` (JSON keyed by field id), notes,
    labels and the heart (`is_favorite`).
- **Maps:** `src/components/map/` — one entry point; Google Maps with a browser key, else
  Leaflet/OpenStreetMap. Both implement the same `ListingsMap` and `LocationPicker`.
- **Mutations:** server actions in `src/app/actions.ts`, validated with Zod.
- **Destinations (P1):** `destinations` table, one list shared by every collection, managed on the
  home page and in each collection's map panel (both use `DestinationsPanel.tsx`'s list and search). Place search runs
  on the server (`src/lib/place-search.ts`): Google Places Text Search with the server key, else
  OpenStreetMap. The e2e tests point it at a local stand-in (`e2e/fake-places.ts`).
- **Travel times and routes (P1):** Google Routes API (Compute Routes) on the server, only when
  "Calculate N routes" is pressed (`src/lib/route-service.ts`). Results go in `route_cache`, keyed by
  listing, destination and trip (mode, tolls, leave/arrive, day, time, time zone, direction), for 30
  days. Trip settings (including the direction, for every route) and the checked destinations are
  remembered per device. Route on a search result (D8) caches its route in `quick_route_cache`,
  keyed by the place's location (it has no destination yet); adding the place moves its quick routes
  to `route_cache`, so they aren't calculated again. Needs `GOOGLE_MAPS_SERVER_KEY` (there's no free fallback). The e2e
  stand-in answers route requests too.
- **Fill from text (X1):** "Fill from text" on the add and edit forms sends the pasted text (up to
  60,000 characters, enough for a whole listing page; the result says when text was cut) and the collection's field definitions to Claude Haiku (`claude-haiku-5-5`) in
  one call from the server (`src/lib/fill-from-text-service.ts`), with a fixed-shape JSON schema. The
  answer is checked with the form's own schemas (`src/lib/fill-from-text.ts`): values that don't fit
  a field, or choices that aren't its options, are dropped. Only empty inputs are filled, marked
  "From text" until edited; an address goes into the address search to pick its match. An empty
  description gets the listing's own description, copied out by the model, never the whole pasted
  page. Each call logs its token counts ("Fill from text: N input + M output tokens") in the server
  logs. Needs
  `ANTHROPIC_API_KEY`; without it the button is disabled. Tests never call the real API: the e2e
  server points the SDK at a local stand-in (`e2e/fake-anthropic.ts`). "Paste & fill" (X4) reads the
  clipboard and fills from it in one tap; if the clipboard can't be read, the text box opens to paste
  by hand.
- **Property manager watch (W1–W5):** the Review page (`/review`) reads property managers' own sites when
  **Check sites** is pressed, and lists the units that meet the criteria (`src/lib/watch/criteria.ts`, including the ZIP codes to look in).
  Each site has a reader in `src/lib/watch/readers/` that turns its page into units; the sites are listed
  in `src/lib/watch/sites.ts`. Only pages the site's robots.txt allows are read, and a bot check or block
  is reported as "blocked", never worked around. AppFolio (Stern) allows its listings page but not its
  units' own pages, and cuts long amenity lists off there, so its laundry is sometimes "not stated".
  Matches live in `watch_units`, a table of their own; a row stays after its unit is added or deleted,
  so the unit never comes back. To remove the feature, revert its commit; the unused table is harmless.
  The e2e tests read saved pages (`test/fixtures/watch`) through a local stand-in (`e2e/fake-sites.ts`).

## Deploying

1. Create a Supabase project and set `DATABASE_URL` (or add the Vercel ↔ Supabase integration).
2. Import the repo in Vercel and set **`APP_PASSWORD`** (sensitive). Until accounts (A1) ship, it's
   the only thing keeping the app private: a sign-in page asks for it, and a device stays signed in
   for 90 days (an HttpOnly cookie holding a signed expiry, never the password). Changing it signs
   everyone out.
3. Google (see the spec's Setup section): `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` (Maps JavaScript +
   Places API (New), restricted to your domains), `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`, and for P1
   destinations and travel times `GOOGLE_MAPS_SERVER_KEY` (Routes API and Places API (New), sensitive;
   destination search falls back to OpenStreetMap without it). Redeploy after changing a
   `NEXT_PUBLIC_` value: they're built into the app.
4. Anthropic, for fill from text (X1): `ANTHROPIC_API_KEY` from the Claude Console (sensitive,
   Production and Preview; never `NEXT_PUBLIC_`). Without it, "Fill from text" is disabled.
5. Optional: `npm run db:seed` with `DATABASE_URL` set, to add the example collection.

## Add a listing from Safari (iPhone Shortcut)

X4: share a listing page from Safari to the app. The Shortcut copies the page's text and opens
`/new?url=<the page's address>`, which opens the add-listing form with Link filled in, in the
collection you last opened on that phone. A picker switches the collection. Then **Paste & fill**
fills the empty fields from the copied text (X1).

**Before you start**

- **Settings → Apps → Shortcuts → Advanced**: turn on **Allow Running Scripts**. Without it, "Run
  JavaScript on Web Page" doesn't run.
- Open the app in Safari once and sign in. You stay signed in for 90 days. If you're signed out, the
  Shortcut's page asks for the password, then carries on to the form.

**Build the Shortcut**

1. **Name it.** In **Shortcuts**, tap **+** and name the shortcut **Add to Rental Tracker**.
2. **Show in Share Sheet, for Safari web pages.**
   - Tap **ⓘ** (Details), turn on **Show in Share Sheet**, then tap **Done**.
   - At the top, the shortcut now says "Receive **Any** input from **Share Sheet**". Tap **Any**, tap
     **None**, then select only **Safari web pages**.
   - Set "If there's no input" to **Stop and Respond**.
3. **Run JavaScript on Web Page.** Add the action. Its input should be **Shortcut Input**; if not, tap
   it and choose that. Replace the sample script with:

   ```js
   completion(document.body.innerText);
   ```

4. **Copy to Clipboard.** Add the action. Its input should be **JavaScript Result**.
5. **URL Encode the Shortcut Input's URL.**
   - Add **URL Encode** and leave it on **Encode**.
   - Tap its input and choose **Shortcut Input**. Then tap the inserted **Shortcut Input** again and
     change it to **URL**.
6. **Open URLs: `<app address>/new?url=<encoded URL>`.**
   - Add **Open URLs** and tap its input. Type the app's address followed by `/new?url=`, e.g.
     `https://your-app.vercel.app/new?url=`.
   - Right after `=`, insert the **URL Encoded Text** variable from the bar above the keyboard.

**Use it**

1. On a listing page in Safari, tap **Share → Add to Rental Tracker**.
2. The first time, Shortcuts asks to run JavaScript on that site. Tap **Allow** (or **Always Allow**).
3. The app opens the add form with Link filled in. Change the collection with the picker if needed.
4. Tap **Paste & fill**, then **Paste** when iOS asks. If the clipboard can't be read, the text box
   opens: paste into it and tap **Fill**.
5. Check the filled values, pick the address match, then tap **Add listing**.

**If Link fills with the page's text:** step 5 is probably a **URL** action (it makes a link from
text) instead of **URL Encode**, or its input also holds **JavaScript Result**. Delete it, add **URL
Encode** with only the Shortcut Input's **URL** as its input, then re-insert **URL Encoded Text** in
Open URLs. The form says when the shared link came with other text, and keeps only its web address.
