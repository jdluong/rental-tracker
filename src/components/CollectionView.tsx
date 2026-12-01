"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatFieldValue, type FieldDef } from "@/lib/fields";
import type { LabelDef } from "@/lib/labels";
import { attributes, clearedFindState, findListings, readFindState } from "@/lib/finding";
import { useStoredState } from "@/lib/use-stored-state";
import { FindBar } from "./FindBar";
import { factsSummary, priceText } from "@/lib/format";
import { listingDisplayTitle, type CollectionListing } from "@/lib/listings";
import { photoUrl } from "@/lib/photos";
import { FavoriteButton } from "./FavoriteButton";
import { LabelChips } from "./Labels";
import { ListingDetail } from "./ListingDetail";
import { DestinationsPanel, savedKey, type ShownPlace } from "./DestinationsPanel";
import type { Bounds, Destination, SearchBias } from "@/lib/destinations";
import { ListingsMap, pinLabel, type MapPoint } from "./map";
import type { DestinationMarker, MapInsets, MapRoute } from "./map/types";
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
 * Desktop: list | map, with details floating over the map's right edge (UI7). Phone: a List/Map
 * toggle, details full screen.
 */
export function CollectionView({
  collectionId,
  fields,
  labels = [],
  listings,
  initialListingId,
  destinations = [],
}: {
  collectionId: string;
  fields: FieldDef[];
  labels?: LabelDef[];
  listings: CollectionListing[];
  initialListingId: string | null;
  /** Shared destinations (D1), shown in the panel over the map (D10). */
  destinations?: Destination[];
}) {
  const valid = (id: string | null) => (id && listings.some((l) => l.id === id) ? id : null);
  const [selectedId, setSelectedId] = useState<string | null>(valid(initialListingId));
  const [detailOpen, setDetailOpen] = useState(valid(initialListingId) !== null);
  const [mobileView, setMobileView] = useState<MobileView>("list");
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const [destinationsOpen, setDestinationsOpen] = useState(false);
  // The destination or search result shown on the map (D14). Each press bumps focusKey to center it.
  const [shownPlace, setShownPlace] = useState<(ShownPlace & { focusKey: number; insets: MapInsets }) | null>(null);
  const mapPaneRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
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
  const visibleFields = useMemo(() => fields.filter((f) => f.visible), [fields]);

  // Search, filters and sort (S1/S2), remembered per collection on this device. The list and the
  // map both show `shown`.
  const [find, setFind] = useStoredState(`rental-tracker:find:${collectionId}`, readFindState);
  const attrs = useMemo(() => attributes(fields), [fields]);
  const shown = useMemo(() => findListings(listings, find, fields, labels), [listings, find, fields, labels]);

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
    syncUrl(id);
  }, []);

  // Place searches prefer places near the selected listing, else the map's current view (D11).
  const getBias = (): SearchBias | null => {
    if (selected?.lat != null && selected.lng != null) return { center: { lat: selected.lat, lng: selected.lng } };
    return mapView.current ? { bounds: mapView.current } : null;
  };

  /** How much of the map the destinations panel covers: its right side on desktop, the bottom on a phone. */
  const panelInsets = (): MapInsets => {
    const pane = mapPaneRef.current?.getBoundingClientRect();
    const panel = panelRef.current?.getBoundingClientRect();
    if (!pane || !panel || panel.width === 0) return { right: 0, bottom: 0 };
    return panel.width >= pane.width * 0.9
      ? { right: 0, bottom: Math.max(0, pane.bottom - panel.top) }
      : { right: Math.max(0, pane.right - panel.left), bottom: 0 };
  };
  const showPlace = (place: ShownPlace) =>
    setShownPlace((prev) => ({ ...place, focusKey: (prev?.focusKey ?? 0) + 1, insets: panelInsets() }));
  // A saved destination stays shown until another is pressed or the panel closes; deleting it hides it.
  const shownStillExists =
    shownPlace !== null && (shownPlace.preview || destinations.some((d) => savedKey(d.id) === shownPlace.key));
  const destinationMarker: DestinationMarker | null =
    destinationsOpen && shownPlace && shownStillExists
      ? {
          lat: shownPlace.lat,
          lng: shownPlace.lng,
          title: shownPlace.title,
          preview: shownPlace.preview,
          focusKey: shownPlace.focusKey,
          insets: shownPlace.insets,
        }
      : null;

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
  // D3: each checked route drawn faintly; the destination pressed in the panel highlighted.
  const highlightedKey = destinationMarker ? shownPlace?.key : null;
  const routeLines: MapRoute[] = useMemo(
    () =>
      travel.routes.map((r) => ({
        id: r.destinationId,
        title: r.destinationName,
        direction: r.direction,
        path: decodePolyline(r.route.polyline),
        label: durationText(r.route.durationS),
        highlighted: highlightedKey === savedKey(r.destinationId),
      })),
    [travel.routes, highlightedKey],
  );

  // A pin tap reveals its row in the list.
  useEffect(() => {
    if (selectedId) rowRefs.current.get(selectedId)?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  if (listings.length === 0) {
    return (
      <div className="mx-auto mt-16 max-w-sm px-4 text-center">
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
        state={find}
        onChange={setFind}
        attrs={attrs}
        labels={labels}
        shown={shown.length}
        total={listings.length}
      />
      <div className="relative flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(320px,420px)_1fr]">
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
        </div>

        {/* On phones the list sits over the map, so the map always has a real size (maps misbehave
          when they start inside a display:none element). */}
        <div className="relative min-h-0 flex-1 md:contents">
          <ul
            className={`${mobileView === "list" ? "block" : "hidden"} absolute inset-0 z-[1001] divide-y divide-slate-100 overflow-y-auto bg-white md:static md:z-auto md:block md:min-h-0 md:border-r md:border-slate-200`}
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
                    className="mx-1 mt-2"
                  />
                </li>
              );
            })}
          </ul>

          {/* `isolate`: the map's overlays (destinations, preview card) stay under the phone's list. */}
          <div ref={mapPaneRef} className="absolute inset-0 isolate md:relative md:min-h-0" data-testid="map-pane">
            <ListingsMap
              points={points}
              selectedId={selectedId}
              onSelect={(id) => select(id)}
              onViewChange={onViewChange}
              destination={destinationMarker}
              routes={routeLines}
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
                shownKey={destinationMarker ? shownPlace!.key : null}
                onShow={showPlace}
                onHidePreview={() => setShownPlace((prev) => (prev?.preview ? null : prev))}
                travel={travel}
              />
            ) : (
              <button
                type="button"
                className={`${buttonClass.destinations} absolute top-3 right-3 z-[1040] shadow`}
                aria-expanded={false}
                onClick={() => setDestinationsOpen(true)}
              >
                Destinations
              </button>
            )}

            {selected && !detailOpen && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1000] flex justify-center p-3">
                <div
                  className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-lg"
                  data-testid="preview-card"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900">{listingDisplayTitle(selected)}</p>
                    {selected.unavailable && <p className="text-xs font-medium text-slate-500">No longer available</p>}
                    <p className="truncate text-sm text-slate-600">
                      {[priceText(selected.price), factsSummary(selected)].filter(Boolean).join(" · ") ||
                        selected.address}
                    </p>
                  </div>
                  <button type="button" className={buttonClass.primary} onClick={() => setDetailOpen(true)}>
                    Details
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {selected && detailOpen && (
          // Phone: full screen. Desktop (UI7): a card floating over the map's right edge, like the
          // destinations card; the map keeps its full width.
          <div
            ref={detailsRef}
            className="fixed inset-0 z-[1200] md:absolute md:inset-auto md:top-3 md:right-3 md:bottom-3 md:z-[1060] md:w-[380px] md:max-w-[calc(100%-1.5rem)] md:overflow-hidden md:rounded-xl md:border md:border-slate-200 md:shadow-2xl"
          >
            <ListingDetail
              listing={selected}
              fields={fields}
              labels={labels}
              collectionId={collectionId}
              onClose={() => setDetailOpen(false)}
              onRemoved={() => select(null)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
