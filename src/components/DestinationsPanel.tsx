"use client";

import { useEffect, useId, useOptimistic, useRef, useState, useTransition } from "react";
import {
  addDestinationAction,
  deleteDestinationAction,
  renameDestinationAction,
  searchPlacesAction,
  setDestinationDirectionAction,
} from "@/app/actions";
import { distanceText, durationText, type Direction } from "@/lib/routes";
import { TripSettingsForm } from "./TripSettingsForm";
import type { RouteState, TravelTimes } from "./useTravelTimes";
import { categoryText, googleMapsUrl, isSaved, type Destination, type PlaceResult, type SearchBias } from "@/lib/destinations";
import { MapPinIcon, PencilIcon, TrashIcon } from "./icons";
import { buttonClass, inputClass } from "./ui";

/** A row action shown as an icon: a 36px tap target, named for screen readers and tooltips. */
const iconButton =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-50";

/** How long typing pauses before a search runs. Each Google search is billed. */
const SEARCH_DELAY_MS = 500;
const MIN_QUERY = 3;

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
 * destinations (D4). Pressing a saved destination or a search result shows it on the map (D14).
 * Travel times, trip settings and routes come in later slices.
 */
export function DestinationsPanel({
  destinations,
  getBias,
  onClose,
  shownKey,
  onShow,
  onHidePreview,
  travel,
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
  ref?: React.Ref<HTMLElement>;
}) {
  const headingId = useId();
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);

  // Leaving add mode puts focus back on the button that opened it.
  useEffect(() => {
    if (wasAdding.current && !adding) addButton.current?.focus();
    wasAdding.current = adding;
  }, [adding]);

  return (
    <section
      ref={ref}
      aria-labelledby={headingId}
      className="absolute inset-x-0 bottom-0 z-[1050] flex max-h-[60%] flex-col rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl md:inset-x-auto md:top-3 md:right-3 md:bottom-3 md:max-h-none md:w-[360px] md:rounded-xl md:border"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-4 py-2">
        <h2 id={headingId} className="mr-auto text-base font-semibold text-slate-900">
          Destinations
        </h2>
        <button type="button" className={buttonClass.ghost} aria-label="Close destinations" onClick={onClose}>
          ✕
        </button>
      </div>

      <div className="shrink-0 space-y-2 border-b border-slate-100 px-3 py-2">
        <TripSettingsForm settings={travel.settings} onChange={travel.setSettings} />
        <CalculateRoutes travel={travel} />
      </div>

      {/* `relative z-10`: search results open over the saved list below, without pushing it down. */}
      <div className="relative z-10 shrink-0 border-b border-slate-100 p-3">
        {adding ? (
          <AddDestination
            destinations={destinations}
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
        ) : (
          <button
            ref={addButton}
            type="button"
            className={`${buttonClass.primary} w-full`}
            onClick={() => setAdding(true)}
          >
            + Add destination
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {destinations.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-600">
            No destinations yet. Add the places you go often, like work, a gym or a grocery store.
          </p>
        ) : (
          <ul aria-label="Saved destinations" className="divide-y divide-slate-100">
            {destinations.map((d) => (
              <DestinationRow
                key={d.id}
                destination={d}
                shown={shownKey === savedKey(d.id)}
                onShow={onShow}
                travel={travel}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function AddDestination({
  destinations,
  getBias,
  shownKey,
  onShow,
  onHidePreview,
  onDone,
}: {
  destinations: Destination[];
  getBias: () => SearchBias | null;
  shownKey: string | null;
  onShow: (place: ShownPlace) => void;
  onHidePreview: () => void;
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
  const hasResults = shown.status === "done" && shown.places.length > 0;
  const hasMessage = shown.status !== "idle" && !hasResults;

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
          hasResults || hasMessage
            ? "absolute inset-x-0 top-full mt-2 max-h-[min(18rem,45vh)] overflow-y-auto rounded-lg border border-slate-300 bg-slate-100 text-sm shadow-xl"
            : "sr-only"
        }
      >
        {shown.status === "searching" && <p className="px-3 py-2 text-slate-600">Searching…</p>}
        {shown.status === "error" && (
          <p role="alert" className="px-3 py-2 text-red-700">
            {shown.message}
          </p>
        )}
        {shown.status === "done" && shown.places.length === 0 && (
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
                  <button
                    type="button"
                    className="min-w-0 flex-1 px-3 py-2 text-left hover:bg-slate-200/70"
                    aria-pressed={isShown}
                    onClick={() => onShow({ key, title: p.name, lat: p.lat, lng: p.lng, preview: true })}
                  >
                    <span className="block truncate font-medium text-slate-900">{p.name}</span>
                    <span className="block truncate text-xs text-slate-600">
                      {[p.address !== p.name && p.address, categoryText(p.category)].filter(Boolean).join(" · ")}
                    </span>
                  </button>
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
      </div>
    </div>
  );
}

function DestinationRow({
  destination: d,
  shown,
  onShow,
  travel,
}: {
  destination: Destination;
  shown: boolean;
  onShow: (place: ShownPlace) => void;
  travel: TravelTimes;
}) {
  const [renaming, setRenaming] = useState(false);
  // D7: the toggle shows the new direction at once; the saved one follows the refresh.
  const [ownDirection, setOwnDirection] = useOptimistic(d.direction);
  const direction: Direction = ownDirection ?? travel.settings.direction;
  const time = travel.stateFor(d, direction);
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

  const located = d.lat !== null && d.lng !== null;
  const toggleDirection = () => {
    const next: Direction = direction === "to" ? "from" : "to";
    // Matching the trip settings means following them, so a later change to those applies here too.
    const own = next === travel.settings.direction ? null : next;
    startTransition(async () => {
      setOwnDirection(own);
      const err = await setDestinationDirectionAction(d.id, own);
      if (err) setError(err);
    });
  };
  return (
    <li className={`flex flex-wrap items-center gap-0.5 pr-2 ${shown ? "bg-blue-50" : ""}`}>
      {/* D9: only checked destinations get routes. */}
      <input
        type="checkbox"
        className="ml-3 h-4 w-4 shrink-0"
        aria-label={`Travel time to ${d.name}`}
        checked={travel.isChecked(d.id)}
        disabled={!located}
        onChange={(e) => travel.setChecked(d.id, e.target.checked)}
      />
      <button
        type="button"
        className="min-w-0 flex-1 py-2 pl-2 text-left hover:bg-slate-50 disabled:cursor-default"
        aria-pressed={shown}
        disabled={!located}
        onClick={() => {
          if (d.lat !== null && d.lng !== null)
            onShow({ key: savedKey(d.id), title: d.name, lat: d.lat, lng: d.lng, preview: false });
        }}
      >
        <span className="block truncate text-sm font-medium text-slate-900">{d.name}</span>
        {details && <span className="block truncate text-xs text-slate-600">{details}</span>}
        {time && <TravelTime state={time} />}
      </button>
      <button
        type="button"
        className={`${iconButton} text-base font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900`}
        aria-label={`Direction for ${d.name}: ${direction === "to" ? "from the listing" : "to the listing"}`}
        title={direction === "to" ? `From the listing to ${d.name}` : `From ${d.name} to the listing`}
        onClick={toggleDirection}
      >
        {direction === "to" ? "→" : "←"}
      </button>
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
        className={`${iconButton} text-red-600 hover:bg-red-50 hover:text-red-700`}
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
      {error && (
        <p role="alert" className="basis-full px-4 pb-2 text-xs text-red-700">
          {error}
        </p>
      )}
    </li>
  );
}

/** D2: one row's travel time for the selected listing. */
function TravelTime({ state }: { state: RouteState }) {
  const text = {
    loading: "Checking for a saved time…",
    uncalculated: "Not calculated yet",
    calculating: "Calculating…",
    none: "No route found",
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
      <p className="px-1 text-sm text-slate-600">
        {travel.originUnlocated
          ? "This listing has no location, so there are no travel times."
          : "Select a listing to see travel times"}
      </p>
    );
  }
  const n = travel.toCalculate;
  return (
    <div className="px-1">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-xs text-slate-600">From {travel.origin.title}</p>
        <button
          type="button"
          className={`${n > 0 ? buttonClass.primary : buttonClass.secondary} shrink-0 py-1.5`}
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
