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
