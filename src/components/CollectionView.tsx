"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatFieldValue, type FieldDef } from "@/lib/fields";
import type { LabelDef } from "@/lib/labels";
import { activeFilterCount, attributes, clearedFindState, findListings, readFindState } from "@/lib/finding";
import { SearchIcon } from "./icons";
import { useStoredState } from "@/lib/use-stored-state";
import { FindBar } from "./FindBar";
import { factsSummary, priceText } from "@/lib/format";
import { listingDisplayTitle, type CollectionListing } from "@/lib/listings";
import { photoUrl } from "@/lib/photos";
import { FavoriteButton } from "./FavoriteButton";
import { LabelChips } from "./Labels";
import { ListingDetail } from "./ListingDetail";
import { CopyNoticeBar, type CopyNotice } from "./CopyListing";
import { MAP_PROVIDER } from "@/lib/config";
import { DestinationsPanel, savedKey, type ShownPlace } from "./DestinationsPanel";
import type { Bounds, Destination, SearchBias } from "@/lib/destinations";
import { ListingsMap, pinLabel, type MapPoint } from "./map";
import type { DestinationPin, MapRoute } from "./map/types";
import { useMapInsets, usePreviewPlacement } from "./useMapInsets";
import { useTravelTimes, type RouteOrigin } from "./useTravelTimes";
import { decodePolyline } from "@/lib/polyline";
import { durationText } from "@/lib/routes";
import { ButtonLink, buttonClass } from "./ui";

type MobileView = "list" | "map";

/** Choice values read fine alone ("garage"); other types need the field name ("Commute (min): 25"). */
function chipText(f: FieldDef, v: string): string {
  return f.type === "choice" || f.type === "multi_choice" ? v : `${f.name}: ${v}`;
}

/** Keeps ?listing=<id> in the URL in sync with the selection, without a navigation. */
function syncUrl(listingId: string | null) {
  const url = new URL(window.location.href);
  if (listingId) url.searchParams.set("listing", listingId);
  else url.searchParams.delete("listing");
  window.history.replaceState(null, "", url);
}

/**
 * The collection's listings as a list and a map that share one selection.
 * Desktop: list | map | details (when open). Phone: a List/Map toggle, details full screen.
 */
export function CollectionView({
  collectionId,
  fields,
  labels = [],
  listings,
  initialListingId,
  destinations = [],
  otherCollections = [],
}: {
  collectionId: string;
  fields: FieldDef[];
  labels?: LabelDef[];
  listings: CollectionListing[];
  initialListingId: string | null;
  /** Shared destinations (D1), shown in the panel over the map (D10). */
  destinations?: Destination[];
  /** Every other collection, for copying or moving a listing there (C4). */
  otherCollections?: { id: string; name: string }[];
}) {
  const valid = (id: string | null) => (id && listings.some((l) => l.id === id) ? id : null);
  const [selectedId, setSelectedId] = useState<string | null>(valid(initialListingId));
  const [detailOpen, setDetailOpen] = useState(valid(initialListingId) !== null);
  // Desktop: the details card folds down to its header, keeping the listing selected.
  const [detailCollapsed, setDetailCollapsed] = useState(false);
  const detailRef = useRef<HTMLDivElement>(null);
  const [mobileView, setMobileView] = useState<MobileView>("list");
  // UI16: on a phone's Map tab, search and sort are tucked away to give the map room; the search
  // button in the tab row brings them back.
  const [findOnMap, setFindOnMap] = useState(false);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  // UI11: the row under the mouse (desktop), whose pin is highlighted. Touch doesn't hover.
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // UI13: the destination row under the mouse, whose route is highlighted.
  const [hoveredDestinationId, setHoveredDestinationId] = useState<string | null>(null);
  const [destinationsOpen, setDestinationsOpen] = useState(false);
  // The destination or search result highlighted on the map (D14). Pressing one in the panel bumps
  // `nonce`, which asks the map to bring it into view if it's off-screen.
  const [shownPlace, setShownPlace] = useState<(ShownPlace & { nonce: number }) | null>(null);
  const mapPaneRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const destinationsButtonRef = useRef<HTMLButtonElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  // The map's visible area, kept for biasing place searches (D11). A ref: it changes on every pan.
  const mapView = useRef<Bounds | null>(null);
  const onViewChange = useCallback((b: Bounds) => {
    mapView.current = b;
  }, []);

  // Next.js keeps visited pages mounted, so a new ?listing= (e.g. after saving) arrives as a prop
  // change rather than a fresh mount. Open that listing when it changes.
  const [lastInitial, setLastInitial] = useState(initialListingId);
  if (initialListingId !== lastInitial) {
    setLastInitial(initialListingId);
    if (valid(initialListingId)) {
      setSelectedId(initialListingId);
      setDetailOpen(true);
    }
  }

  const selected = listings.find((l) => l.id === selectedId) ?? null;
  // C4: where the last copied or moved listing went, with a link there.
  const [copyNotice, setCopyNotice] = useState<CopyNotice | null>(null);
  const visibleFields = useMemo(() => fields.filter((f) => f.visible), [fields]);

  // Search, filters and sort (S1/S2), remembered per collection on this device. The list and the
  // map both show `shown`.
  const [find, setFind] = useStoredState(`rental-tracker:find:${collectionId}`, readFindState);
  const attrs = useMemo(() => attributes(fields), [fields]);
  const shown = useMemo(() => findListings(listings, find, fields, labels), [listings, find, fields, labels]);
  const narrowed = find.query.trim() !== "" || activeFilterCount(find) > 0;

  const points: MapPoint[] = useMemo(
    () =>
      shown.flatMap((l) =>
        l.lat !== null && l.lng !== null
          ? [
              {
                id: l.id,
                lat: l.lat,
                lng: l.lng,
                label: pinLabel(l.price),
                title: listingDisplayTitle(l),
                muted: l.unavailable,
                favorite: l.isFavorite,
              },
            ]
          : [],
      ),
    [shown],
  );

  const select = useCallback((id: string | null, opts: { openDetail?: boolean } = {}) => {
    setSelectedId(id);
    setDetailOpen(id !== null && !!opts.openDetail);
    // Opening a listing's details shows them in full, even if they were folded.
    if (opts.openDetail) setDetailCollapsed(false);
    syncUrl(id);
  }, []);

  // Place searches prefer places near the selected listing, else the map's current view (D11).
  const getBias = (): SearchBias | null => {
    if (selected?.lat != null && selected.lng != null) return { center: { lat: selected.lat, lng: selected.lng } };
    return mapView.current ? { bounds: mapView.current } : null;
  };

  const showPlace = (place: ShownPlace) => setShownPlace((prev) => ({ ...place, nonce: (prev?.nonce ?? 0) + 1 }));
  // A saved destination stays highlighted until another is pressed or the panel closes; deleting it
  // removes its pin.
  const shownStillExists =
    shownPlace !== null && (shownPlace.preview || destinations.some((d) => savedKey(d.id) === shownPlace.key));
  const highlighted = destinationsOpen && shownPlace && shownStillExists ? shownPlace : null;
  const reveal = highlighted
    ? { lat: highlighted.lat, lng: highlighted.lng, nonce: highlighted.nonce, key: highlighted.key }
    : null;
  /** A destination pin tapped on the map: select its row in the panel (no pan: it's in view). */
  const selectDestinationPin = (key: string) => {
    const d = destinations.find((x) => savedKey(x.id) === key);
    const at = d ? pointFor(d) : null;
    if (d && at) setShownPlace((prev) => ({ key, title: d.name, ...at, preview: false, nonce: prev?.nonce ?? 0 }));
  };

  // Travel times from the selected listing (D2, D7, D9, D12), while the panel is open.
  const selectedTitle = selected ? listingDisplayTitle(selected) : "";
  const originId = selected?.id ?? null;
  const originLat = selected?.lat ?? null;
  const originLng = selected?.lng ?? null;
  const origin: RouteOrigin | null = useMemo(
    () =>
      originId !== null && originLat !== null && originLng !== null
        ? { id: originId, title: selectedTitle, lat: originLat, lng: originLng }
        : null,
    [originId, originLat, originLng, selectedTitle],
  );
  const travel = useTravelTimes({
    destinations,
    origin,
    originUnlocated: selected !== null && origin === null,
    active: destinationsOpen,
  });
  const checkedIds = travel.checkedIds;
  const pointFor = travel.pointFor;
  // D14/D9: while the panel is open, every checked destination has a pin, plus the one pressed in the
  // panel (checked or not) or a pressed search result.
  const destinationPins: DestinationPin[] = useMemo(() => {
    if (!destinationsOpen) return [];
    // A freeway destination (D6) has a pin at the selected listing's entrance, once calculated.
    const pins: DestinationPin[] = destinations.flatMap((d) => {
      const at = pointFor(d);
      return at && (checkedIds.has(d.id) || highlighted?.key === savedKey(d.id))
        ? [
            {
              key: savedKey(d.id),
              lat: at.lat,
              lng: at.lng,
              title: d.name,
              preview: false,
              highlighted: highlighted?.key === savedKey(d.id),
            },
          ]
        : [];
    });
    if (highlighted?.preview)
      pins.push({ key: highlighted.key, lat: highlighted.lat, lng: highlighted.lng, title: highlighted.title, preview: true, highlighted: true });
    return pins;
  }, [destinationsOpen, destinations, highlighted, checkedIds, pointFor]);
  // D3: each checked route drawn faintly; the destination pressed in the panel highlighted, and the
  // one whose row the mouse is over (UI13).
  const highlightedKey = highlighted?.key ?? null;
  const hoveredRouteId = destinationsOpen ? hoveredDestinationId : null;
  // D8: a search result routed with Route, while its pin shows: drawn highlighted with the others.
  const quick = highlighted?.preview ? travel.quickRouteFor(highlighted) : null;
  const quickRoute = quick?.status === "done" && quick.route?.polyline ? quick.route : null;
  const quickDirection = travel.settings.direction;
  const routeLines: MapRoute[] = useMemo(() => {
    const lines: MapRoute[] = travel.routes.flatMap((r) => {
      return [
        {
          id: r.destinationId,
          title: r.destinationName,
          direction: r.direction,
          path: decodePolyline(r.route.polyline),
          // The time label sits under the destination's pin, not along the line.
          end: r.end,
          label: durationText(r.route.durationS),
          highlighted: highlightedKey === savedKey(r.destinationId) || hoveredRouteId === r.destinationId,
        },
      ];
    });
    if (quickRoute && highlighted)
      lines.push({
        id: highlighted.key,
        title: highlighted.title,
        direction: quickDirection,
        path: decodePolyline(quickRoute.polyline),
        end: { lat: highlighted.lat, lng: highlighted.lng },
        label: durationText(quickRoute.durationS),
        highlighted: true,
      });
    return lines;
  }, [travel.routes, highlightedKey, hoveredRouteId, quickRoute, quickDirection, highlighted]);

  // UI9: the floating cards (destinations, and details on desktop) cover part of the map; pins pan
  // into the part they leave visible.
  const detailsShown = selected !== null && detailOpen;
  // UI12: the preview card along the top, clear of the button, the cards and the map's controls. It
  // covers the top of the map, so pins are kept below it too.
  const previewShown = selected !== null && !detailOpen;
  const insets = useMapInsets(
    mapPaneRef,
    [panelRef],
    [destinationsOpen, detailsShown, previewShown, detailCollapsed],
    [previewRef],
    [detailRef],
  );
  const preview = usePreviewPlacement(
    mapPaneRef,
    [destinationsButtonRef, panelRef],
    [destinationsOpen, detailsShown, previewShown],
  );

  // A pin tap reveals its row in the list.
  useEffect(() => {
    if (selectedId) rowRefs.current.get(selectedId)?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const notice = copyNotice && <CopyNoticeBar notice={copyNotice} onDismiss={() => setCopyNotice(null)} />;

  if (listings.length === 0) {
    return (
      <div className="mx-auto mt-16 max-w-sm px-4 text-center">
        {notice}
        <p className="text-lg font-medium text-slate-900">No listings yet</p>
        <p className="mt-1 text-sm text-slate-600">Add a rental you&apos;re interested in to see it on the map.</p>
        <ButtonLink href={`/c/${collectionId}/new`} variant="primary" className="mt-4">
          Add your first listing
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <FindBar
        className={mobileView === "map" && !findOnMap ? "hidden md:block" : ""}
        state={find}
        onChange={setFind}
        attrs={attrs}
        labels={labels}
        shown={shown.length}
        total={listings.length}
      />
      <div
        className="relative flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(320px,420px)_1fr]"
      >
        {/* Phone: one view at a time */}
        <div className="flex gap-1 border-b border-slate-200 p-2 md:hidden" role="tablist" aria-label="View">
          {(["list", "map"] as const).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={mobileView === v}
              onClick={() => setMobileView(v)}
              className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${mobileView === v ? "bg-slate-900 text-white" : "text-slate-700"}`}
            >
              {v === "list" ? `List (${shown.length})` : "Map"}
            </button>
          ))}
          {/* UI16: on the Map tab, brings back the tucked-away search and sort. A dot says a search or
            filter is narrowing the pins, so a sparse map is never a mystery. */}
          {mobileView === "map" && (
            <button
              type="button"
              aria-expanded={findOnMap}
              className={`relative shrink-0 rounded-md border px-2.5 py-1.5 ${
                findOnMap ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-700"
              }`}
              onClick={() => setFindOnMap((o) => !o)}
            >
              <SearchIcon />
              <span className="sr-only">Search and sort{narrowed ? ", filtered" : ""}</span>
              {narrowed && (
                <span aria-hidden="true" className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
              )}
            </button>
          )}
        </div>

        {/* On phones the list sits over the map, so the map always has a real size (maps misbehave
          when they start inside a display:none element). */}
        <div className="relative min-h-0 flex-1 md:contents">
          <div
            className={`${mobileView === "list" ? "flex" : "hidden"} absolute inset-0 z-[1001] flex-col bg-white md:static md:z-auto md:col-start-1 md:row-start-1 md:flex md:min-h-0 md:border-r md:border-slate-200`}
          >
          {/* H1/H2: All or only favorites. The same filter as "Favorites only" under Filters, so the
            map shows the same listings. */}
          <div role="tablist" aria-label="Show listings" className="flex shrink-0 items-center gap-1 border-b border-slate-100 px-3 py-1.5 text-sm">
            <button
              type="button"
              role="tab"
              aria-selected={!find.favoritesOnly}
              className={`cursor-pointer rounded px-1.5 py-0.5 ${find.favoritesOnly ? "text-slate-500 hover:text-slate-800" : "font-semibold text-slate-900"}`}
              onClick={() => setFind({ ...find, favoritesOnly: false })}
            >
              All
            </button>
            <span aria-hidden="true" className="text-slate-300">
              |
            </span>
            <button
              type="button"
              role="tab"
              aria-selected={find.favoritesOnly}
              aria-label="Favorites"
              title="Favorites"
              className={`cursor-pointer rounded px-1.5 py-0.5 text-base leading-none ${find.favoritesOnly ? "text-rose-600" : "text-slate-400 hover:text-rose-500"}`}
              onClick={() => setFind({ ...find, favoritesOnly: true })}
            >
              {find.favoritesOnly ? "♥" : "♡"}
            </button>
          </div>
          <ul
            className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto"
            aria-label="Listings"
            data-testid="listing-list"
          >
            {shown.length === 0 && (
              <li className="px-4 py-8 text-center text-sm text-slate-600">
                No listings match.{" "}
                <button type="button" className="underline" onClick={() => setFind(clearedFindState(find))}>
                  Clear search and filters
                </button>
              </li>
            )}
            {shown.map((l) => {
              const isSelected = l.id === selectedId;
              const chips = visibleFields
                .map((f) => ({ f, v: formatFieldValue(f, l.values[f.id]) }))
                .filter((x) => x.v)
                .slice(0, 4);
              return (
                <li
                  key={l.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(l.id, el);
                    else rowRefs.current.delete(l.id);
                  }}
                  className={`flex items-start ${isSelected ? "bg-slate-100" : "hover:bg-slate-50"}`}
                  data-listing-id={l.id}
                  aria-current={isSelected ? "true" : undefined}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") setHoveredId(l.id);
                  }}
                  onPointerLeave={() => setHoveredId((h) => (h === l.id ? null : h))}
                >
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-4 text-left"
                    onClick={() => select(l.id, { openDetail: true })}
                  >
                    {l.photoVersion && (
                      // eslint-disable-next-line @next/next/no-img-element -- a small, already-compressed thumbnail
                      <img
                        src={photoUrl(l.id, l.photoVersion, "thumb")}
                        alt={`Photo of ${listingDisplayTitle(l)}`}
                        className={`h-14 w-14 shrink-0 rounded-md bg-slate-100 object-cover ${l.unavailable ? "opacity-50 grayscale" : ""}`}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        {/* No longer available: struck through and faded, but still opens like any row. */}
                        <span
                          className={`truncate font-medium ${l.unavailable ? "text-slate-400 line-through" : "text-slate-900"}`}
                        >
                          {listingDisplayTitle(l)}
                        </span>
                        {l.price !== null && (
                          <span
                            className={`shrink-0 text-sm font-semibold ${l.unavailable ? "text-slate-400 line-through" : "text-slate-900"}`}
                          >
                            {priceText(l.price)}
                          </span>
                        )}
                      </div>
                      {l.unavailable && (
                        <div className="mt-0.5 text-xs font-medium text-slate-500">No longer available</div>
                      )}
                      <div className="mt-0.5 truncate text-sm text-slate-600">
                        {factsSummary(l) || l.address}
                        {l.lat === null && <span className="ml-2 text-xs text-slate-400">· not on map</span>}
                      </div>
                      {l.labelIds.length > 0 && (
                        <div className="mt-1.5">
                          <LabelChips labels={labels} labelIds={l.labelIds} />
                        </div>
                      )}
                      {chips.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {chips.map(({ f, v }) => (
                            <span key={f.id} className="rounded bg-slate-200/70 px-1.5 py-0.5 text-xs text-slate-700">
                              {chipText(f, v)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </button>
                  {/* Beside the row's button, not inside it: a button can't hold another. */}
                  <FavoriteButton
                    collectionId={collectionId}
                    listingId={l.id}
                    title={listingDisplayTitle(l)}
                    isFavorite={l.isFavorite}
                    className="mr-1 mt-2"
                  />
                </li>
              );
            })}
          </ul>
          </div>

          {/* `isolate`: the map's overlays (destinations, preview card) stay under the phone's list. */}
          <div
            ref={mapPaneRef}
            className="absolute inset-0 isolate md:relative md:col-start-2 md:row-start-1 md:min-h-0"
            data-testid="map-pane"
          >
            <ListingsMap
              points={points}
              selectedId={selectedId}
              onSelect={(id) => select(id)}
              hoveredId={hoveredId}
              onViewChange={onViewChange}
              destinationPins={destinationPins}
              onSelectDestination={selectDestinationPin}
              reveal={reveal}
              routes={routeLines}
              insets={insets}
            />

            {destinationsOpen ? (
              <DestinationsPanel
                ref={panelRef}
                destinations={destinations}
                getBias={getBias}
                onClose={() => {
                  setDestinationsOpen(false);
                  setShownPlace(null);
                }}
                shownKey={highlighted?.key ?? null}
                onShow={showPlace}
                onHidePreview={() => setShownPlace((prev) => (prev?.preview ? null : prev))}
                travel={travel}
                onHoverDestination={setHoveredDestinationId}
              />
            ) : (
              <button
                ref={destinationsButtonRef}
                type="button"
                // Phone: bottom left, above Google's logo (which must stay visible), leaving the top
                // to the preview card. Desktop: top right.
                className={`${buttonClass.destinations} absolute bottom-10 left-3 z-[1040] shadow md:top-3 md:right-3 md:bottom-auto md:left-auto`}
                aria-expanded={false}
                onClick={() => setDestinationsOpen(true)}
              >
                Destinations
              </button>
            )}

            {selected && !detailOpen && (
              // UI12: in the map's top-left corner on desktop, centered at the top on a phone; clear
              // of the map's zoom controls, the Destinations button and the destinations card.
              // Hidden while details are open.
              <div
                className="pointer-events-none absolute z-[1000] flex justify-center md:justify-start"
                style={{ top: preview.top, left: preview.left, right: preview.right }}
              >
                {/* A phone gets a card about 20% smaller: tighter padding, text a size down, narrower. */}
                <div
                  ref={previewRef}
                  className="pointer-events-auto flex w-full max-w-[19rem] items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-lg md:max-w-sm md:gap-3 md:p-3"
                  data-testid="preview-card"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900 md:text-base">{listingDisplayTitle(selected)}</p>
                    {selected.unavailable && (
                      <p className="text-[0.625rem] font-medium text-slate-500 md:text-xs">No longer available</p>
                    )}
                    <p className="truncate text-xs text-slate-600 md:text-sm">
                      {[priceText(selected.price), factsSummary(selected)].filter(Boolean).join(" · ") ||
                        selected.address}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={`${buttonClass.primary} max-md:px-2.5 max-md:py-1.5 max-md:text-xs`}
                    onClick={() => setDetailOpen(true)}
                  >
                    Details
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {selected && detailOpen && (
          // Phone: full screen. Desktop: a card floating over the map's top left, beside the list,
          // like the destinations card: the map doesn't move, and pins pan clear of it (UI9).
          <div
            ref={detailRef}
            className={`fixed inset-0 z-[1200] md:relative md:inset-auto md:z-[1060] md:col-start-2 md:row-start-1 md:m-3 md:w-[400px] md:self-start md:justify-self-start md:overflow-hidden md:rounded-xl md:border md:border-slate-200 md:shadow-2xl ${
              MAP_PROVIDER === "osm" ? "md:ml-14" : ""
            } ${detailCollapsed ? "md:h-auto" : "md:h-[calc(100%-1.5rem)]"}`}
          >
            <ListingDetail
              listing={selected}
              fields={fields}
              labels={labels}
              collectionId={collectionId}
              onClose={() => setDetailOpen(false)}
              onRemoved={() => select(null)}
              collapsed={detailCollapsed}
              onToggleCollapsed={() => setDetailCollapsed((c) => !c)}
              collections={otherCollections}
              onCopied={(notice) => {
                setCopyNotice(notice);
                if (notice.verb === "Moved") select(null);
              }}
            />
          </div>
        )}
      </div>
      {notice}
    </div>
  );
}
