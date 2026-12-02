"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  calculateRoutesAction,
  getCachedRoutesAction,
  quickRouteAction,
  type QuickRouteResult,
  type RoutesResult,
} from "@/app/actions";
import { isRoutable, type Destination } from "@/lib/destinations";
import {
  parseChecked,
  parseTripSettings,
  tripKey,
  validTimeZone,
  type Direction,
  type RouteResult,
  type TripSettings,
} from "@/lib/routes";
import { useStoredState } from "@/lib/use-stored-state";

/** A destination's travel time for the selected listing, as the panel shows it (D2, D12). */
export type RouteState =
  | { status: "loading" } // looking in the cache
  | { status: "uncalculated" }
  | { status: "calculating" }
  | { status: "done"; route: RouteResult }
  | { status: "none"; noFreewayPoint?: boolean } // Google found no route; D6: or no freeway entrance near
  | { status: "failed" }; // the request failed; Calculate tries again

/** D8: a search result's quick route, in the trip's direction. */
export type QuickRouteState =
  | { status: "routing" }
  | { status: "done"; route: RouteResult | null } // null: Google found no route
  | { status: "failed"; message: string };

/** A search result to route to (D8), known by its location. */
export interface QuickPlace {
  lat: number;
  lng: number;
}

/** The selected listing, when it has a location to route from. */
export interface RouteOrigin {
  id: string;
  title: string;
  lat: number;
  lng: number;
}

/** A calculated route to draw on the map (D3). */
export interface ShownRoute {
  destinationId: string;
  destinationName: string;
  direction: Direction;
  route: RouteResult;
  /** The destination's point: its place, or a freeway's entrance for this listing (D6). */
  end: { lat: number; lng: number };
}

export interface TravelTimes {
  settings: TripSettings;
  setSettings: (s: TripSettings) => void;
  isChecked: (destinationId: string) => boolean;
  /** The checked destinations' ids (D9); a new set only when the checks change. */
  checkedIds: ReadonlySet<string>;
  setChecked: (destinationId: string, on: boolean) => void;
  /** The listing times are for; null when none is selected or it has no location. */
  origin: RouteOrigin | null;
  /** The listing is selected but has no location. */
  originUnlocated: boolean;
  /** Null when the destination isn't checked or no listing is selected. */
  stateFor: (d: Destination) => RouteState | null;
  /**
   * Where a destination is on the map: its place, or for a freeway (D6) the entrance (or exit) the
   * selected listing's route goes to, once calculated; null when not known.
   */
  pointFor: (d: Destination) => { lat: number; lng: number } | null;
  /** Checked destinations with no route yet for this listing and these settings (D12). */
  toCalculate: number;
  calculate: () => void;
  routes: ShownRoute[];
  error: string | null;
  /** D8: a search result's quick route for the selected listing and trip; null until asked. */
  quickRouteFor: (place: QuickPlace) => QuickRouteState | null;
  /** D8: routes the selected listing to a search result, in the trip's direction. */
  quickRoute: (place: QuickPlace) => void;
}


/**
 * Trip settings (D7) and checked destinations (D9), remembered on this device, and the travel
 * times from the selected listing (D2). Routes already cached load in the background; others are
 * calculated only when asked (D12). `active` is false while the panel is closed: nothing loads.
 */
export function useTravelTimes({
  destinations,
  origin,
  originUnlocated,
  active,
}: {
  destinations: Destination[];
  origin: RouteOrigin | null;
  originUnlocated: boolean;
  active: boolean;
}): TravelTimes {
  const [settings, setSettings] = useStoredState("rental-tracker:trip", parseTripSettings);
  const [checked, setCheckedList] = useStoredState("rental-tracker:destinations:checked", parseChecked);
  const checkedSet = useMemo(() => new Set(checked), [checked]);
  const [timeZone] = useState(() =>
    validTimeZone(typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC"),
  );
  // Route states by key (listing and its location, destination, trip). Kept across listings, so
  // going back to one shows what was already loaded.
  const [states, setStates] = useState<Record<string, RouteState>>({});
  const [error, setError] = useState<string | null>(null);
  const looked = useRef(new Set<string>());

  const keyFor = useCallback(
    (o: RouteOrigin, destinationId: string, trip: string) => `${o.id}@${o.lat},${o.lng}|${destinationId}|${trip}`,
    [],
  );

  // The checked, located destinations to show times for, each with its cache key.
  const targets = useMemo(() => {
    if (!active || !origin) return [];
    const trip = tripKey(settings, timeZone);
    return destinations
      .filter((d) => checkedSet.has(d.id) && isRoutable(d))
      .map((d) => ({ d, direction: settings.direction, trip, key: keyFor(origin, d.id, trip) }));
  }, [active, origin, destinations, checkedSet, settings, timeZone, keyFor]);

  // D12: load cached routes in the background, never calling Google.
  useEffect(() => {
    if (!origin) return;
    const fresh = targets.filter((t) => !looked.current.has(t.key));
    if (fresh.length === 0) return;
    for (const t of fresh) looked.current.add(t.key);
    const request = {
      listingId: origin.id,
      settings,
      timeZone,
      destinationIds: fresh.map((t) => t.d.id),
    };
    void getCachedRoutesAction(request)
      .catch((): RoutesResult => ({ error: "Couldn't load travel times." }))
      .then((res) => {
        setStates((prev) => {
          const next = { ...prev };
          for (const t of fresh) {
            const found = "routes" in res ? res.routes.find((r) => r.destinationId === t.d.id && r.tripKey === t.trip) : null;
            if (found) next[t.key] = { status: "done", route: found };
            else if (!prev[t.key] || prev[t.key].status === "loading") next[t.key] = { status: "uncalculated" };
          }
          return next;
        });
      });
  }, [targets, origin, settings, timeZone]);

  const needsRoute = (s: RouteState | undefined) => s?.status === "uncalculated" || s?.status === "failed";
  const toCalculate = targets.filter((t) => needsRoute(states[t.key])).length;

  const calculate = () => {
    if (!origin) return;
    const batch = targets.filter((t) => needsRoute(states[t.key]));
    if (batch.length === 0) return;
    setError(null);
    setStates((prev) => {
      const next = { ...prev };
      for (const t of batch) next[t.key] = { status: "calculating" };
      return next;
    });
    void calculateRoutesAction({
      listingId: origin.id,
      settings,
      timeZone,
      destinationIds: batch.map((t) => t.d.id),
    })
      .catch((): RoutesResult => ({ error: "Couldn't calculate routes. Try again in a moment." }))
      .then((res) => {
        if ("error" in res) setError(res.error);
        setStates((prev) => {
          const next = { ...prev };
          for (const t of batch) {
            const match = (r: { destinationId: string; tripKey: string }) =>
              r.destinationId === t.d.id && r.tripKey === t.trip;
            const route = "routes" in res ? res.routes.find(match) : undefined;
            if (route) next[t.key] = { status: "done", route };
            else if ("routes" in res && res.none?.some(match)) next[t.key] = { status: "none" };
            else if ("routes" in res && res.noFreewayPoint?.some(match))
              next[t.key] = { status: "none", noFreewayPoint: true };
            else next[t.key] = { status: "failed" };
          }
          return next;
        });
      });
  };

  // D8: quick routes by listing, place and trip.
  const [quick, setQuick] = useState<Record<string, QuickRouteState>>({});
  const quickKey = (o: RouteOrigin, p: QuickPlace) =>
    `${o.id}@${o.lat},${o.lng}|${p.lat},${p.lng}|${tripKey(settings, timeZone)}`;
  const quickRouteFor = (p: QuickPlace) => (active && origin ? (quick[quickKey(origin, p)] ?? null) : null);
  const quickRoute = (p: QuickPlace) => {
    if (!origin) return;
    const key = quickKey(origin, p);
    setQuick((prev) => ({ ...prev, [key]: { status: "routing" } }));
    void quickRouteAction({ listingId: origin.id, settings, timeZone, place: { lat: p.lat, lng: p.lng } })
      .catch((): QuickRouteResult => ({ error: "Couldn't calculate. Try again in a moment." }))
      .then((res) =>
        setQuick((prev) => ({
          ...prev,
          [key]: "error" in res ? { status: "failed", message: res.error } : { status: "done", route: res.route },
        })),
      );
  };

  const stateFor = (d: Destination): RouteState | null => {
    if (!active || !origin || !checkedSet.has(d.id) || !isRoutable(d)) return null;
    return states[keyFor(origin, d.id, tripKey(settings, timeZone))] ?? { status: "loading" };
  };

  const pointFor = useCallback(
    (d: Destination) => {
      if (d.lat !== null && d.lng !== null) return { lat: d.lat, lng: d.lng };
      if (!active || !origin || !checkedSet.has(d.id)) return null;
      const s = states[keyFor(origin, d.id, tripKey(settings, timeZone))];
      return s?.status === "done" ? (s.route.place ?? null) : null;
    },
    [active, origin, checkedSet, states, settings, timeZone, keyFor],
  );

  const routes: ShownRoute[] = useMemo(
    () =>
      targets.flatMap((t) => {
        const s = states[t.key];
        const end = t.d.lat !== null && t.d.lng !== null ? { lat: t.d.lat, lng: t.d.lng } : s?.status === "done" ? s.route.place : null;
        return s?.status === "done" && s.route.polyline && end
          ? [{ destinationId: t.d.id, destinationName: t.d.name, direction: t.direction, route: s.route, end }]
          : [];
      }),
    [targets, states],
  );

  return {
    settings,
    setSettings,
    isChecked: (id) => checkedSet.has(id),
    checkedIds: checkedSet,
    setChecked: (id, on) =>
      setCheckedList((prev) => (on ? [...new Set([...prev, id])] : prev.filter((x) => x !== id))),
    origin,
    originUnlocated,
    stateFor,
    pointFor,
    toCalculate,
    calculate,
    routes,
    error,
    quickRouteFor,
    quickRoute,
  };
}
