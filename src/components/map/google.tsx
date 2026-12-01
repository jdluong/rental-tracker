"use client";

import { useEffect, useMemo, useRef } from "react";
import { AdvancedMarker, Map, useMap, type MapMouseEvent } from "@vis.gl/react-google-maps";
import { DEFAULT_CENTER, DEFAULT_ZOOM, GOOGLE_MAP_ID } from "@/lib/config";
import {
  centerForVisibleArea,
  DESTINATION_MIN_ZOOM,
  fitPadding,
  NO_INSETS,
  revealDelta,
  type MapInsets,
  destinationMarkerClassName,
  destinationMarkerName,
  pinClassName,
  pinText,
  isRouteHighlighted,
  pathMidpoint,
  routeLabelClassName,
  routeLabelName,
  routeLineStyle,
  type DestinationMarker,
  type MapRoute,
  type LatLng,
  type ListingsMapProps,
  type LocationPickerProps,
} from "./types";

const mapUi = {
  mapId: GOOGLE_MAP_ID,
  gestureHandling: "greedy" as const,
  clickableIcons: false,
  streetViewControl: false,
  mapTypeControl: false,
  fullscreenControl: false,
};

/** A point's position in the map's container, in pixels; null until the map has a projection. */
function containerPoint(map: google.maps.Map, ll: LatLng): { x: number; y: number } | null {
  const projection = map.getProjection();
  const center = map.getCenter();
  const zoom = map.getZoom();
  if (!projection || !center || zoom === undefined) return null;
  const scale = 2 ** zoom;
  const p = projection.fromLatLngToPoint(ll);
  const c = projection.fromLatLngToPoint(center);
  if (!p || !c) return null;
  const div = map.getDiv();
  return { x: (p.x - c.x) * scale + div.offsetWidth / 2, y: (p.y - c.y) * scale + div.offsetHeight / 2 };
}

/** Centers a point in the part of the map the cards leave visible (UI9). */
function centerVisible(map: google.maps.Map, ll: LatLng, insets: MapInsets, zoom = map.getZoom() ?? 0) {
  const projection = map.getProjection();
  const p = projection?.fromLatLngToPoint(ll);
  if (!projection || !p) {
    map.setCenter(ll);
    map.setZoom(zoom);
    return;
  }
  // World coordinates are pixels at zoom 0; scale the insets down to match.
  const scale = 2 ** zoom;
  const c = centerForVisibleArea({ x: p.x * scale, y: p.y * scale }, insets);
  const center = projection.fromPointToLatLng(new google.maps.Point(c.x / scale, c.y / scale));
  if (map.getZoom() !== zoom) map.setZoom(zoom);
  if (center) map.panTo(center);
}

/** Keeps the latest value in a ref, for effects that shouldn't re-run when it changes. */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

/** Fits the map to all points whenever the set of points changes. */
function FitToPoints({ points, insets }: { points: LatLng[]; insets: MapInsets }) {
  const map = useMap();
  const insetsRef = useLatest(insets);
  const key = points.map((p) => `${p.lat},${p.lng}`).join("|");
  useEffect(() => {
    if (!map || points.length === 0) return;
    if (points.length === 1) {
      centerVisible(map, points[0], insetsRef.current, 15);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    points.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, fitPadding(insetsRef.current));
    // Only refit when the points themselves change, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

function PanTo({ target }: { target: LatLng | null }) {
  const map = useMap();
  useEffect(() => {
    if (map && target) map.panTo(target);
  }, [map, target]);
  return null;
}

/**
 * Centers the selected pin in the part of the map the cards leave visible; when a card opens or
 * resizes over it, pans just enough to bring it back into view (UI9).
 */
function FollowSelected({ target, insets }: { target: LatLng | null; insets: MapInsets }) {
  const map = useMap();
  const insetsRef = useLatest(insets);
  const lat = target?.lat;
  const lng = target?.lng;
  useEffect(() => {
    if (map && lat !== undefined && lng !== undefined) centerVisible(map, { lat, lng }, insetsRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, lat, lng]);
  const insetsKey = `${insets.right},${insets.bottom}`;
  useEffect(() => {
    if (!map || lat === undefined || lng === undefined) return;
    const p = containerPoint(map, { lat, lng });
    if (!p) return;
    const div = map.getDiv();
    const d = revealDelta(p, { width: div.offsetWidth, height: div.offsetHeight }, insetsRef.current);
    if (d.x !== 0 || d.y !== 0) map.panBy(d.x, d.y);
    // Only when the cards change; selecting a pin centers it (above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, insetsKey]);
  return null;
}

/** Centers a destination in the part of the map the panel leaves visible, each time one is pressed. */
function FocusDestination({
  destination,
  insets,
}: {
  destination: DestinationMarker | null | undefined;
  insets: MapInsets;
}) {
  const map = useMap();
  const insetsRef = useLatest(insets);
  const focusKey = destination?.focusKey;
  useEffect(() => {
    if (!map || !destination) return;
    centerVisible(map, destination, insetsRef.current, Math.max(map.getZoom() ?? 0, DESTINATION_MIN_ZOOM));
    // Only when a destination is pressed, not on every re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focusKey]);
  return null;
}

/**
 * Route lines (D3): faint, with the highlighted one bold and on top. Pointing at a route, or at its
 * time label, highlights it too.
 */
function RouteLines({ routes }: { routes: MapRoute[] | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !routes?.length) return;
    let hovered: string | null = null;
    const drawn = routes
      .filter((r) => r.path.length >= 2)
      .map((r) => {
        // A wide invisible line under the visible one, so the route is easy to point at.
        const hit = new google.maps.Polyline({ map, path: r.path, strokeOpacity: 0, strokeWeight: 18, zIndex: 5 });
        const line = new google.maps.Polyline({ map, path: r.path });
        const text = document.createElement("span");
        text.textContent = r.label;
        text.setAttribute("role", "img");
        text.setAttribute("aria-label", routeLabelName(r));
        const label = new google.maps.marker.AdvancedMarkerElement({
          map,
          position: pathMidpoint(r.path),
          content: text,
          zIndex: 500,
          gmpClickable: true,
        });
        return { r, hit, line, text, label };
      });
    const restyle = () => {
      for (const d of drawn) {
        const on = isRouteHighlighted(d.r, hovered);
        const style = routeLineStyle(on);
        d.line.setOptions({
          strokeColor: style.color,
          strokeOpacity: style.opacity,
          strokeWeight: style.weight,
          zIndex: style.zIndex,
        });
        d.text.className = routeLabelClassName(on);
      }
    };
    const hover = (id: string | null) => () => {
      hovered = id;
      restyle();
    };
    const listeners = drawn.flatMap((d) => [
      d.hit.addListener("mouseover", hover(d.r.id)),
      d.hit.addListener("mouseout", hover(null)),
      d.line.addListener("mouseover", hover(d.r.id)),
      d.line.addListener("mouseout", hover(null)),
    ]);
    for (const d of drawn) {
      d.text.addEventListener("mouseenter", hover(d.r.id));
      d.text.addEventListener("mouseleave", hover(null));
    }
    restyle();
    return () => {
      listeners.forEach((l) => l.remove());
      for (const d of drawn) {
        d.hit.setMap(null);
        d.line.setMap(null);
        d.label.map = null;
      }
    };
  }, [map, routes]);
  return null;
}

export function GoogleListingsMap({
  points,
  selectedId,
  onSelect,
  onViewChange,
  destination,
  routes,
  insets = NO_INSETS,
}: ListingsMapProps) {
  const selected = useMemo(() => points.find((p) => p.id === selectedId) ?? null, [points, selectedId]);
  return (
    <Map
      {...mapUi}
      className="h-full w-full"
      defaultCenter={DEFAULT_CENTER}
      defaultZoom={DEFAULT_ZOOM}
      onClick={() => onSelect(null)}
      onBoundsChanged={(e) => onViewChange?.(e.detail.bounds)}
    >
      {points.map((p) => (
        <AdvancedMarker
          key={p.id}
          position={p}
          title={p.title}
          zIndex={p.id === selectedId ? 1000 : undefined}
          onClick={() => onSelect(p.id)}
        >
          <span className={pinClassName(p.id === selectedId, p.muted, p.favorite)} data-testid="map-pin" data-pin-id={p.id}>
            {pinText(p)}
          </span>
        </AdvancedMarker>
      ))}
      {destination && (
        <AdvancedMarker position={destination} title={destination.title} zIndex={2000} clickable={false}>
          <span
            role="img"
            aria-label={destinationMarkerName(destination)}
            className={destinationMarkerClassName(destination.preview)}
            data-testid="destination-marker"
          >
            ◆ {destination.title}
          </span>
        </AdvancedMarker>
      )}
      <RouteLines routes={routes} />
      <FitToPoints points={points} insets={insets} />
      <FollowSelected target={selected} insets={insets} />
      <FocusDestination destination={destination} insets={insets} />
    </Map>
  );
}

export function GoogleLocationPicker({ value, onChange }: LocationPickerProps) {
  const set = (e: MapMouseEvent | google.maps.MapMouseEvent) => {
    const ll = "detail" in e ? e.detail.latLng : e.latLng?.toJSON();
    if (ll) onChange({ lat: ll.lat, lng: ll.lng });
  };
  return (
    <Map
      {...mapUi}
      className="h-full w-full"
      defaultCenter={value ?? DEFAULT_CENTER}
      defaultZoom={value ? 16 : DEFAULT_ZOOM}
      onClick={set}
    >
      {value && (
        <AdvancedMarker position={value} draggable onDragEnd={(e) => set(e)} title="Listing location" />
      )}
      <PanTo target={value} />
      <ZoomInOnFirstValue value={value} />
    </Map>
  );
}

function ZoomInOnFirstValue({ value }: { value: LatLng | null }) {
  const map = useMap();
  const has = value !== null;
  useEffect(() => {
    if (map && has && (map.getZoom() ?? 0) < 14) map.setZoom(16);
  }, [map, has]);
  return null;
}
