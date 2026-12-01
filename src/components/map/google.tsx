"use client";

import { useEffect, useMemo } from "react";
import { AdvancedMarker, Map, useMap, type MapMouseEvent } from "@vis.gl/react-google-maps";
import { DEFAULT_CENTER, DEFAULT_ZOOM, GOOGLE_MAP_ID } from "@/lib/config";
import {
  centerForVisibleArea,
  DESTINATION_MIN_ZOOM,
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

/** Fits the map to all points whenever the set of points changes. */
function FitToPoints({ points }: { points: LatLng[] }) {
  const map = useMap();
  const key = points.map((p) => `${p.lat},${p.lng}`).join("|");
  useEffect(() => {
    if (!map || points.length === 0) return;
    if (points.length === 1) {
      map.setCenter(points[0]);
      map.setZoom(15);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    points.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, 48);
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

/** Centers a destination in the part of the map the panel leaves visible, each time one is pressed. */
function FocusDestination({ destination }: { destination: DestinationMarker | null | undefined }) {
  const map = useMap();
  const focusKey = destination?.focusKey;
  useEffect(() => {
    const projection = map?.getProjection();
    if (!map || !destination) return;
    const zoom = Math.max(map.getZoom() ?? 0, DESTINATION_MIN_ZOOM);
    if (!projection) {
      map.setCenter(destination);
      map.setZoom(zoom);
      return;
    }
    // World coordinates are pixels at zoom 0; scale the insets down to match.
    const scale = 2 ** zoom;
    const p = projection.fromLatLngToPoint(destination);
    if (!p) return;
    const c = centerForVisibleArea(
      { x: p.x * scale, y: p.y * scale },
      destination.insets,
    );
    const center = projection.fromPointToLatLng(new google.maps.Point(c.x / scale, c.y / scale));
    map.setZoom(zoom);
    if (center) map.panTo(center);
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
      <FitToPoints points={points} />
      <PanTo target={selected} />
      <FocusDestination destination={destination} />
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
