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

/** Destination marker styling shared by both map providers. */
export function destinationMarkerClassName(preview: boolean): string {
  return [
    "pointer-events-none select-none whitespace-nowrap rounded-full border-2 px-2 py-0.5 text-xs font-semibold shadow-md",
    preview ? "border-dashed border-blue-600 bg-white text-blue-700" : "border-blue-700 bg-blue-600 text-white",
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
