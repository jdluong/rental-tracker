export interface LatLng {
  lat: number;
  lng: number;
}

export interface MapPoint extends LatLng {
  id: string;
  /** Short text on the pin, e.g. "$2.4k". */
  label: string;
  /** Accessible name, e.g. the listing title. */
  title: string;
  /** Drawn faded, e.g. a listing that's no longer available. */
  muted?: boolean;
  /** A favorite (H2): the pin shows a heart. */
  favorite?: boolean;
}

export interface ListingsMapProps {
  points: MapPoint[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Called with the visible area whenever the map moves (e.g. to bias place searches to it). */
  onViewChange?: (bounds: { south: number; west: number; north: number; east: number }) => void;
  /** A destination shown on the map (D14), with its own marker. */
  destination?: DestinationMarker | null;
  /** Routes from the selected listing to checked destinations (D3): faint, one highlighted. */
  routes?: MapRoute[];
}

/** A route line on the map (D3). */
export interface MapRoute {
  /** The destination's id. */
  id: string;
  /** The destination's name. */
  title: string;
  /** "to": from the listing to the destination; "from": the other way. */
  direction: "to" | "from";
  path: LatLng[];
  /** The travel time, shown on the route, e.g. "12 min". */
  label: string;
  /** The route of the destination pressed in the panel, drawn bold above the others. */
  highlighted: boolean;
}

/** A route line's accessible name, e.g. "Route to Gym". */
export function routeLineName(r: Pick<MapRoute, "title" | "direction">): string {
  return `Route ${r.direction === "to" ? "to" : "from"} ${r.title}`;
}

/** The route's time label's accessible name, e.g. "12 min to Gym". */
export function routeLabelName(r: Pick<MapRoute, "title" | "direction" | "label">): string {
  return `${r.label} ${r.direction === "to" ? "to" : "from"} ${r.title}`;
}

/**
 * A route is highlighted when its destination is pressed in the panel or the pointer is over it
 * (its line or its time label).
 */
export function isRouteHighlighted(r: Pick<MapRoute, "id" | "highlighted">, hoveredId: string | null): boolean {
  return r.highlighted || r.id === hoveredId;
}

/** The time label on a route, shared by both map providers. Centered on its point. */
export function routeLabelClassName(highlighted: boolean): string {
  return [
    "inline-block -translate-x-1/2 -translate-y-1/2 cursor-default select-none whitespace-nowrap rounded-full border px-[7.5px] py-[1.5px] text-xs leading-tight font-semibold shadow",
    highlighted ? "border-blue-700 bg-blue-700 text-white" : "border-blue-400 bg-white text-blue-800",
  ].join(" ");
}

/** The point halfway along a path, by distance, where its time label sits. */
export function pathMidpoint(path: LatLng[]): LatLng {
  if (path.length === 0) throw new Error("Empty path");
  if (path.length === 1) return path[0];
  // Short distances: degrees of longitude shrink with latitude.
  const k = Math.cos((path[0].lat * Math.PI) / 180);
  const seg = path.slice(1).map((p, i) => Math.hypot(p.lat - path[i].lat, (p.lng - path[i].lng) * k));
  let left = seg.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < seg.length; i++) {
    if (left <= seg[i] && seg[i] > 0) {
      const t = left / seg[i];
      return { lat: path[i].lat + (path[i + 1].lat - path[i].lat) * t, lng: path[i].lng + (path[i + 1].lng - path[i].lng) * t };
    }
    left -= seg[i];
  }
  return path[path.length - 1];
}

/** Route line styling shared by both map providers: faint, or bold when highlighted. */
export function routeLineStyle(highlighted: boolean) {
  return highlighted
    ? { color: "#1d4ed8", weight: 7, opacity: 0.95, zIndex: 20 }
    : { color: "#2563eb", weight: 5, opacity: 0.6, zIndex: 10 };
}

/** Pixels of the map hidden behind an overlay (e.g. the destinations panel) on each side. */
export interface MapInsets {
  right: number;
  bottom: number;
}

export interface DestinationMarker extends LatLng {
  title: string;
  /** A search result not saved yet: drawn as an outline. */
  preview: boolean;
  /** Changes on every press, so pressing the same one again centers it again. */
  focusKey: number;
  /** Center the marker in the part of the map these insets leave visible. */
  insets: MapInsets;
}

/** Closest zoom used to show a destination when the map is further out. */
export const DESTINATION_MIN_ZOOM = 13;

/** The destination marker's accessible name. */
export function destinationMarkerName(d: Pick<DestinationMarker, "title" | "preview">): string {
  return `${d.preview ? "Search result" : "Destination"}: ${d.title}`;
}

/**
 * The destinations color (blue): their pins, and the Destinations button (UI8), so the button
 * stands apart from the other map controls and matches what it shows.
 */
export const DESTINATION_COLOR_CLASS = "border-blue-700 bg-blue-600 text-white";

/** Destination marker styling shared by both map providers. */
export function destinationMarkerClassName(preview: boolean): string {
  return [
    "pointer-events-none select-none whitespace-nowrap rounded-full border-2 px-2 py-0.5 text-xs font-semibold shadow-md",
    preview ? "border-dashed border-blue-600 bg-white text-blue-700" : DESTINATION_COLOR_CLASS,
  ].join(" ");
}

/**
 * The map center that puts `target` in the middle of the visible part of the map, given points
 * in pixels at the current zoom. Insets on the right and bottom shift the center that way.
 */
export function centerForVisibleArea(target: { x: number; y: number }, insets: MapInsets) {
  return { x: target.x + insets.right / 2, y: target.y + insets.bottom / 2 };
}

export interface LocationPickerProps {
  value: LatLng | null;
  onChange: (value: LatLng) => void;
}

/** "$2,400" → "$2.4k"; "$950" → "$950"; no price → "•". */
export function pinLabel(price: number | null): string {
  if (price === null) return "•";
  if (price >= 1000) return `$${(Math.round(price / 100) / 10).toString()}k`;
  return `$${price}`;
}

/** The pin's visible text: its label, after a heart for a favorite (H2). */
export function pinText(p: Pick<MapPoint, "label" | "favorite">): string {
  return p.favorite ? `♥ ${p.label}` : p.label;
}

/** Pin styling shared by both map providers. */
export function pinClassName(selected: boolean, muted = false, favorite = false): string {
  return [
    "pointer-events-auto select-none whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold shadow",
    "transition-transform",
    selected
      ? "z-10 scale-110 border-slate-900 bg-slate-900 text-white"
      : favorite
        ? "border-rose-400 bg-rose-50 text-rose-800 hover:border-rose-600"
        : "border-slate-300 bg-white text-slate-900 hover:border-slate-500",
    muted && !selected ? "line-through opacity-50" : "",
  ].join(" ");
}
