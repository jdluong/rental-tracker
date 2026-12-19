"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import {
  addDestinationAction,
  addFreewayDestinationAction,
  deleteDestinationAction,
  renameDestinationAction,
  searchPlacesAction,
} from "@/app/actions";
import { distanceText, durationText } from "@/lib/routes";
import { TripSettingsForm } from "./TripSettingsForm";
import type { QuickRouteState, RouteState, TravelTimes } from "./useTravelTimes";
import {
  categoryText,
  filterDestinations,
  googleMapsUrl,
  isFreewaySaved,
  isRoutable,
  isSaved,
  type Destination,
  type PlaceResult,
  type SearchBias,
} from "@/lib/destinations";
import { FREEWAY_SEARCH_RADIUS_MILES, matchFreeways, type FreewayOption } from "@/lib/freeways";
import { FunnelIcon, MapPinIcon, PencilIcon, TrashIcon } from "./icons";
import { buttonClass, deleteIconClass, iconButtonClass as iconButton, inputClass } from "./ui";

/** How long typing pauses before a search runs. Each Google search is billed. */
const SEARCH_DELAY_MS = 500;
const MIN_QUERY = 3;
/** The search field's look, with room on the left for the funnel icon. */
const filterInputClass = inputClass.replace("px-3 py-2", "py-1.5 pr-3 pl-8");

type SearchState =
  | { status: "idle" }
  | { status: "searching" }
  | { status: "done"; query: string; places: PlaceResult[] }
  | { status: "error"; message: string };

/** A destination or search result shown on the map (D14). */
export interface ShownPlace {
  /** "d:<destination id>" for a saved destination, "r:<result id>" for a search result. */
  key: string;
  title: string;
  lat: number;
  lng: number;
  /** A search result, not saved yet. */
  preview: boolean;
}

export const savedKey = (id: string) => `d:${id}`;
const resultKey = (id: string) => `r:${id}`;

/**
 * The destinations panel (D10), opened from the map: over the map's right side on desktop, a bottom
 * sheet on a phone. "+ Add destination" opens add mode (D11): a place search, biased to the selected
 * listing or else the map's view, whose results open over the list and are added as concrete
 * destinations (D4) or routed from the selected listing (D8). Pressing a saved destination or a search result shows it on the map (D14).
 * Trip settings (D7) sit at the top; each row has a checkbox (D9) and the travel time from the
 * selected listing (D2), calculated only on request (D12).
 */
export function DestinationsPanel({
  destinations,
  getBias,
  onClose,
  shownKey,
  onShow,
  onHidePreview,
  travel,
  onHoverDestination,
  ref,
}: {
  destinations: Destination[];
  /** Read when a search runs, so it uses the selection and map view of that moment. */
  getBias: () => SearchBias | null;
  onClose: () => void;
  /** The key of the place shown on the map, if any. */
  shownKey: string | null;
  onShow: (place: ShownPlace) => void;
  /** Stop showing a search result on the map (a saved destination stays). */
  onHidePreview: () => void;
  travel: TravelTimes;
  /** The destination row under the mouse (UI13), or null when it leaves; touch doesn't hover. */
  onHoverDestination?: (id: string | null) => void;
  ref?: React.Ref<HTMLElement>;
}) {
  const headingId = useId();
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);
  // UI15: on a phone the sheet opens at "peek" height (the controls and about one row: a quarter of
  // the screen, at least 11rem), leaving most of the map in view, and expands to half the map from its
  // handle. Searching to add a destination makes it tall (85%), since the keyboard covers the bottom
  // of the screen; leaving add mode returns it to peek or half, whichever it was.
  const [expanded, setExpanded] = useState(false);
  const startAdding = () => setAdding(true);
  // A swipe up or down on the handle or title expands or collapses the sheet (touch and pen).
  const swipeStart = useRef<number | null>(null);
  const swipe = {
    onPointerDown: (e: React.PointerEvent) => {
      swipeStart.current = e.pointerType === "mouse" ? null : e.clientY;
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (swipeStart.current === null) return;
      const dy = e.clientY - swipeStart.current;
      swipeStart.current = null;
      if (dy < -30) setExpanded(true);
      else if (dy > 30) setExpanded(false);
    },
  };

  // Leaving add mode puts focus back on the button that opened it.
  useEffect(() => {
    if (wasAdding.current && !adding) addButton.current?.focus();
    wasAdding.current = adding;
  }, [adding]);

  return (
    <section
      ref={ref}
      aria-labelledby={headingId}
      // Phone: a bottom sheet, at peek or expanded height (UI15). Desktop (UI9): top-aligned and only
      // as tall as its content, up to 70% of the map, scrolling inside past that.
      className={`absolute inset-x-0 bottom-0 z-[1050] flex flex-col rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl transition-[max-height] md:inset-x-auto md:top-3 md:right-3 md:bottom-auto md:max-h-[70%] md:w-[360px] md:rounded-xl md:border ${
        adding ? "max-h-[85%]" : expanded ? "max-h-[50%]" : "max-h-[max(25dvh,11rem)]"
      }`}
    >
      {/* UI15: the sheet's handle (phone only): tap, or swipe up or down, to expand or collapse. */}
      <div className="flex shrink-0 touch-none justify-center md:hidden" {...swipe}>
        <button
          type="button"
          className="flex h-4 w-20 items-center justify-center rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          aria-label={expanded ? "Collapse destinations" : "Expand destinations"}
          aria-expanded={expanded}
          onClick={() => setExpanded((x) => !x)}
        >
          <span className="h-1.5 w-10 rounded-full bg-slate-300" />
        </button>
      </div>
      <div className="flex shrink-0 touch-none items-center gap-2 border-b border-slate-100 px-4 py-0 md:touch-auto md:py-2" {...swipe}>
        <h2 id={headingId} className="mr-auto text-base font-semibold text-slate-900">
          Destinations
        </h2>
        <button type="button" className={buttonClass.ghost} aria-label="Close destinations" onClick={onClose}>
          ✕
        </button>
      </div>

      {/* UI14: everything below the title scrolls as one, so a swipe anywhere in the sheet moves the
        list (the controls scroll away). `overscroll-contain` keeps the swipe off the map and page;
        on a phone, room at the end lets the last row clear Safari's floating toolbar. */}
      <div
        data-testid="destinations-body"
        className="min-h-0 flex-auto overflow-y-auto overscroll-contain pb-[calc(env(safe-area-inset-bottom)+4rem)] md:pb-0"
      >
        {/* UI15: on a phone, one row: trip summary, Calculate, + Add (opened trip settings take the
          full width). On desktop, stacked. */}
        <div className="flex flex-wrap items-start gap-2 border-b border-slate-100 px-3 py-2 md:block md:space-y-2">
          <div className="min-w-0 flex-1 has-[[aria-expanded=true]]:basis-full md:flex-none">
            <TripSettingsForm settings={travel.settings} onChange={travel.setSettings} />
          </div>
          <CalculateRoutes travel={travel} />
          {/* Named "+ Add destination" everywhere; a phone shows "+ Add". */}
          {!adding && (
            <button
              ref={addButton}
              type="button"
              className={`${buttonClass.primary} shrink-0 py-1.5 md:w-full md:py-2`}
              onClick={startAdding}
            >
              + Add <span className="sr-only md:not-sr-only">destination</span>
            </button>
          )}
        </div>

        {/* `relative z-10`: search results open over the saved list below, without pushing it down. */}
        {adding && (
          <div className="relative z-10 border-b border-slate-100 p-3">
            <AddDestination
              destinations={destinations}
              travel={travel}
              getBias={getBias}
              shownKey={shownKey}
              onShow={onShow}
              onHidePreview={onHidePreview}
              onDone={(added, shown) => {
                setAdding(false);
                // A destination added here is checked, ready for travel times (D9).
                if (added) travel.setChecked(added, true);
                if (shown) onShow(shown);
                else onHidePreview();
              }}
            />
          </div>
        )}

        <SavedDestinations
          destinations={destinations}
          shownKey={shownKey}
          onShow={onShow}
          travel={travel}
          onHover={onHoverDestination}
          compact={!expanded}
        />
      </div>
    </section>
  );
}

/**
 * D11 "Filter saved…" (a funnel field above the list) and the saved destinations. In the panel,
 * rows have a checkbox and travel time (`travel`) and show their place on the map (`onShow`); on
 * the home page (D13) they're only renamed, deleted and opened in Google Maps.
 */
export function SavedDestinations({
  destinations,
  shownKey = null,
  onShow,
  travel,
  onHover,
  compact = false,
}: {
  destinations: Destination[];
  /** UI15: a phone sheet at peek height leaves out an empty filter field, to show more rows. */
  compact?: boolean;
  shownKey?: string | null;
  onShow?: (place: ShownPlace) => void;
  travel?: TravelTimes;
  /** UI13: hovering a row highlights its route (desktop). */
  onHover?: (id: string | null) => void;
}) {
  const [filter, setFilter] = useState("");
  const matching = filterDestinations(destinations, filter);
  // The destination shown on the map stays listed, e.g. after tapping its pin (D14).
  const visible = destinations.filter((d) => matching.includes(d) || shownKey === savedKey(d.id));
  return (
    <>
      {destinations.length > 0 && (
        <div className={`shrink-0 border-b border-slate-100 px-3 py-2 ${compact && !filter ? "hidden md:block" : ""}`}>
          <div className="relative">
            <FunnelIcon className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              className={filterInputClass}
              aria-label="Filter saved destinations"
              placeholder="Filter saved…"
              autoComplete="off"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
        </div>
      )}
      <div>
        {destinations.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-600">
            No destinations yet. Add the places you go often, like work, a gym or a grocery store.
          </p>
        ) : visible.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-600">No saved destinations match “{filter.trim()}”.</p>
        ) : (
          <ul aria-label="Saved destinations" className="divide-y divide-slate-100">
            {visible.map((d) => (
              <DestinationRow
                key={d.id}
                destination={d}
                shown={shownKey === savedKey(d.id)}
                onShow={onShow}
                travel={travel}
                onHover={onHover}
              />
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

/** D11 add mode: a place search whose results are added as concrete destinations (D4). */
export function AddDestination({
  destinations,
  travel,
  getBias,
  shownKey = null,
  onShow,
  onHidePreview = () => {},
  onDone,
}: {
  destinations: Destination[];
  /** In the panel: Route on each result (D8). */
  travel?: TravelTimes;
  getBias: () => SearchBias | null;
  shownKey?: string | null;
  /** In the panel: pressing a result shows it on the map (D14). */
  onShow?: (place: ShownPlace) => void;
  onHidePreview?: () => void;
  /** Leaves add mode; `added` is the id of the destination just saved, `shown` its place on the map. */
  onDone: (added?: string, shown?: ShownPlace) => void;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<SearchState>({ status: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const latest = useRef({ getBias, onHidePreview });
  useEffect(() => {
    latest.current = { getBias, onHidePreview };
  });

  const q = query.trim();
  useEffect(() => {
    if (q.length < MIN_QUERY) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setSearch({ status: "searching" });
      const result = await searchPlacesAction(q, latest.current.getBias());
      if (cancelled) return;
      // New results replace the ones a shown search result came from.
      latest.current.onHidePreview();
      setSearch(
        "error" in result ? { status: "error", message: result.error } : { status: "done", query: q, places: result.places },
      );
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  const shown: SearchState = q.length < MIN_QUERY ? { status: "idle" } : search;
  // D6: a freeway ("405 N") is recognized as it's typed, with no request: above the place results
  // when the query clearly means a freeway, below them for a bare number (maybe an address).
  const freeways = matchFreeways(q);
  const freewaysFirst = freeways.length > 0 && freeways[0].strong;
  const hasFreeways = freeways.length > 0;
  const hasResults = shown.status === "done" && shown.places.length > 0;
  const hasMessage = shown.status !== "idle" && !hasResults && !(hasFreeways && shown.status === "done");

  function add(place: PlaceResult) {
    setError(null);
    startTransition(async () => {
      const result = await addDestinationAction({
        name: place.name,
        address: place.address,
        lat: place.lat,
        lng: place.lng,
        category: place.category,
        googlePlaceId: place.googlePlaceId,
      });
      if ("error" in result) setError(result.error);
      else
        onDone(
          result.id,
          // Keep it on the map, now as the saved destination, if it was shown.
          shownKey === resultKey(place.id)
            ? { key: savedKey(result.id), title: place.name, lat: place.lat, lng: place.lng, preview: false }
            : undefined,
        );
    });
  }

  function addFreeway(f: FreewayOption) {
    setError(null);
    startTransition(async () => {
      const result = await addFreewayDestinationAction({ name: f.name, freeway: f });
      if ("error" in result) setError(result.error);
      else onDone(result.id);
    });
  }

  const freewayList = hasFreeways && (
    <ul aria-label="Freeways" className="divide-y divide-slate-200">
      {freeways.map((f) => (
        <li key={f.name} className="flex items-center gap-2 pr-2">
          <div className="min-w-0 flex-1 px-3 py-2">
            <span className="block truncate font-medium text-slate-900">{f.name}</span>
            <span className="block truncate text-xs text-slate-600">
              {f.label} · nearest entrance per listing
            </span>
          </div>
          {isFreewaySaved(f, destinations) ? (
            <span className="shrink-0 text-xs text-slate-500">Saved</span>
          ) : (
            <button
              type="button"
              className={`${buttonClass.primary} shrink-0`}
              aria-label={`Add ${f.name}`}
              disabled={pending}
              onClick={() => addFreeway(f)}
            >
              Add
            </button>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="relative">
      <div className="flex gap-2">
        <input
          type="search"
          className={inputClass}
          aria-label="Search places"
          placeholder="Search for a place or address"
          autoComplete="off"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onDone();
          }}
        />
        <button type="button" className={buttonClass.ghost} onClick={() => onDone()}>
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {/* Over the saved list, in a darker shade so results never read as saved destinations. */}
      <div
        aria-live="polite"
        className={
          hasResults || hasMessage || hasFreeways
            ? "absolute inset-x-0 top-full mt-2 max-h-[min(18rem,45vh)] overflow-y-auto rounded-lg border border-slate-300 bg-slate-100 text-sm shadow-xl"
            : "sr-only"
        }
      >
        {freewaysFirst && freewayList}
        {shown.status === "searching" && <p className="px-3 py-2 text-slate-600">Searching…</p>}
        {shown.status === "error" && (
          <p role="alert" className="px-3 py-2 text-red-700">
            {shown.message}
          </p>
        )}
        {shown.status === "done" && shown.places.length === 0 && !hasFreeways && (
          <p className="px-3 py-2 text-slate-700">No places found for “{shown.query}”.</p>
        )}
        {hasResults && (
          <ul aria-label="Search results" className="divide-y divide-slate-200">
            {shown.places.map((p) => {
              const saved = isSaved(p, destinations);
              const key = resultKey(p.id);
              const isShown = shownKey === key;
              return (
                <li key={p.id} className={`flex items-center gap-2 pr-2 ${isShown ? "bg-slate-200" : ""}`}>
                  {onShow ? (
                    <button
                      type="button"
                      className="min-w-0 flex-1 px-3 py-2 text-left hover:bg-slate-200/70"
                      aria-pressed={isShown}
                      onClick={() => onShow({ key, title: p.name, lat: p.lat, lng: p.lng, preview: true })}
                    >
                      <PlaceText place={p} />
                      {travel && <QuickRouteTimes state={travel.quickRouteFor(p)} />}
                    </button>
                  ) : (
                    <div className="min-w-0 flex-1 px-3 py-2">
                      <PlaceText place={p} />
                    </div>
                  )}
                  {travel && <QuickRouteButton travel={travel} place={p} onShow={onShow} />}
                  {saved ? (
                    <span className="shrink-0 text-xs text-slate-500">Saved</span>
                  ) : (
                    <button
                      type="button"
                      className={`${buttonClass.primary} shrink-0`}
                      disabled={pending}
                      onClick={() => add(p)}
                    >
                      Add
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {!freewaysFirst && freewayList}
      </div>
    </div>
  );
}

function PlaceText({ place: p }: { place: PlaceResult }) {
  return (
    <>
      <span className="block truncate font-medium text-slate-900">{p.name}</span>
      <span className="block truncate text-xs text-slate-600">
        {[p.address !== p.name && p.address, categoryText(p.category)].filter(Boolean).join(" · ")}
      </span>
    </>
  );
}

/**
 * D8: Route on a search result: the route from the selected listing, in the trip's direction and
 * with its mode and time, shown on the result's row and drawn highlighted on the map beside the
 * result's pin. The route is kept for when the place is added; no other route is calculated.
 */
function QuickRouteButton({
  travel,
  place,
  onShow,
}: {
  travel: TravelTimes;
  place: PlaceResult;
  onShow?: (place: ShownPlace) => void;
}) {
  const state = travel.quickRouteFor(place);
  const why = travel.origin
    ? undefined
    : travel.originUnlocated
      ? "This listing has no location"
      : "Select a listing first";
  return (
    <button
      type="button"
      className="shrink-0 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-50"
      disabled={!travel.origin || state?.status === "routing"}
      title={why ?? "Travel time from the selected listing, shown on the map"}
      onClick={() => {
        onShow?.({ key: resultKey(place.id), title: place.name, lat: place.lat, lng: place.lng, preview: true });
        // Already routed for this listing and trip: showing it is enough.
        if (state?.status !== "done") travel.quickRoute(place);
      }}
    >
      Route
    </button>
  );
}

/** D8: the quick route's time on the result's row, like a saved destination's (D2). */
function QuickRouteTimes({ state }: { state: QuickRouteState | null }) {
  if (!state) return null;
  if (state.status === "routing") return <span className="block text-xs text-slate-600">Routing…</span>;
  if (state.status === "failed") return <span className="block text-xs text-red-700">{state.message}</span>;
  if (!state.route) return <span className="block text-xs text-slate-600">No route found</span>;
  return (
    <span className="block truncate text-xs font-semibold text-blue-700">
      {durationText(state.route.durationS)} · {distanceText(state.route.distanceM)}
    </span>
  );
}

function DestinationRow({
  destination: d,
  shown,
  onShow,
  travel,
  onHover,
}: {
  destination: Destination;
  shown: boolean;
  onShow?: (place: ShownPlace) => void;
  travel?: TravelTimes;
  onHover?: (id: string | null) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const time = travel?.stateFor(d);
  // D14: tapping its pin on the map selects this row; scroll it into view.
  const rowRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (shown) rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [shown]);
  const [name, setName] = useState(d.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const details = [d.address !== d.name && d.address, categoryText(d.category)].filter(Boolean).join(" · ");

  if (renaming) {
    return (
      <li className="px-4 py-2">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startTransition(async () => {
              const err = await renameDestinationAction(d.id, name);
              if (err) setError(err);
              else setRenaming(false);
            });
          }}
        >
          <input
            className={inputClass}
            aria-label={`New name for ${d.name}`}
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setRenaming(false);
            }}
          />
          <button type="submit" className={buttonClass.primary} disabled={pending}>
            Save
          </button>
          <button type="button" className={buttonClass.ghost} onClick={() => setRenaming(false)}>
            Cancel
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-1 text-sm text-red-700">
            {error}
          </p>
        )}
      </li>
    );
  }

  // Where it is on the map: its place, or a freeway's entrance for the selected listing (D6).
  const point = d.lat !== null && d.lng !== null ? { lat: d.lat, lng: d.lng } : (travel?.pointFor(d) ?? null);
  return (
    <li
      ref={rowRef}
      className={`flex items-center gap-0.5 pr-2 ${shown ? "bg-blue-50" : ""}`}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") onHover?.(d.id);
      }}
      onPointerLeave={() => onHover?.(null)}
    >
      {/* D9: only checked destinations get routes. */}
      {travel && (
        <input
          type="checkbox"
          className="ml-3 h-4 w-4 shrink-0"
          aria-label={`Travel time to ${d.name}`}
          checked={travel.isChecked(d.id)}
          disabled={!isRoutable(d)}
          onChange={(e) => travel.setChecked(d.id, e.target.checked)}
        />
      )}
      {onShow ? (
        <button
          type="button"
          className="min-w-0 flex-1 py-2 pl-2 text-left hover:bg-slate-50 disabled:cursor-default"
          aria-pressed={shown}
          disabled={!point}
          onClick={() => {
            if (point) onShow({ key: savedKey(d.id), title: d.name, ...point, preview: false });
          }}
        >
          <span className="block truncate text-sm font-medium text-slate-900">{d.name}</span>
          {details && <span className="block truncate text-xs text-slate-600">{details}</span>}
          {time && <TravelTime state={time} destination={d} direction={travel?.settings.direction ?? "to"} />}
        </button>
      ) : (
        <div className="min-w-0 flex-1 py-2 pl-4">
          <span className="block truncate text-sm font-medium text-slate-900">{d.name}</span>
          {details && <span className="block truncate text-xs text-slate-600">{details}</span>}
        </div>
      )}
      {/* D15: a plain Maps link (no API key, no charge); on a phone it opens the Google Maps app. */}
      <a
        href={googleMapsUrl(d)}
        target="_blank"
        rel="noopener noreferrer"
        className={`${iconButton} hover:bg-red-50`}
        aria-label={`Open ${d.name} in Google Maps`}
        title="Open in Google Maps"
      >
        <MapPinIcon />
      </a>
      <button
        type="button"
        className={`${iconButton} text-slate-500 hover:bg-slate-100 hover:text-slate-800`}
        aria-label={`Rename ${d.name}`}
        title="Rename"
        onClick={() => {
          setName(d.name);
          setError(null);
          setRenaming(true);
        }}
      >
        <PencilIcon />
      </button>
      <button
        type="button"
        className={deleteIconClass}
        aria-label={`Delete ${d.name}`}
        title="Delete"
        disabled={pending}
        onClick={() => {
          if (!confirm(`Delete the destination "${d.name}"?`)) return;
          startTransition(() => deleteDestinationAction(d.id));
        }}
      >
        <TrashIcon />
      </button>

    </li>
  );
}

/** D2: one row's travel time for the selected listing. */
function TravelTime({
  state,
  destination,
  direction,
}: {
  state: RouteState;
  destination: Destination;
  direction: "to" | "from";
}) {
  const text = {
    loading: "Checking for a saved time…",
    uncalculated: "Not calculated yet",
    calculating: "Calculating…",
    none:
      state.status === "none" && state.noFreewayPoint
        ? `No ${destination.name} ${direction === "to" ? "entrance" : "exit"} within ${FREEWAY_SEARCH_RADIUS_MILES} miles`
        : "No route found",
    failed: "Couldn't calculate",
    done: state.status === "done" ? `${durationText(state.route.durationS)} · ${distanceText(state.route.distanceM)}` : "",
  }[state.status];
  return (
    <span
      className={`block truncate text-xs ${state.status === "done" ? "font-semibold text-blue-700" : "text-slate-500"}`}
    >
      {text}
    </span>
  );
}

/**
 * D12: routes are calculated only on request. The button lights up while a checked destination
 * has no route for the selected listing and the current trip settings, and goes quiet once all do.
 */
function CalculateRoutes({ travel }: { travel: TravelTimes }) {
  if (!travel.origin) {
    return (
      <p className="basis-full px-1 text-sm text-slate-600">
        {travel.originUnlocated
          ? "This listing has no location, so there are no travel times."
          : "Select a listing to see travel times"}
      </p>
    );
  }
  const n = travel.toCalculate;
  return (
    <div className="shrink-0 md:px-1">
      <div className="flex items-center gap-2">
        {/* A phone leaves it out: the selected listing's card says which one. */}
        <p className="hidden min-w-0 flex-1 truncate text-xs text-slate-600 md:block">From {travel.origin.title}</p>
        <button
          type="button"
          // UI25: in the destinations color while there are routes to calculate.
          className={`${n > 0 ? buttonClass.destinations : buttonClass.secondary} shrink-0 py-1.5`}
          disabled={n === 0}
          onClick={travel.calculate}
        >
          {n > 0 ? `Calculate ${n} ${n === 1 ? "route" : "routes"}` : "Calculate routes"}
        </button>
      </div>
      {travel.error && (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {travel.error}
        </p>
      )}
    </div>
  );
}
