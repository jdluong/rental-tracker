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
}

export interface ListingsMapProps {
  points: MapPoint[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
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

/** Pin styling shared by both map providers. */
export function pinClassName(selected: boolean, muted = false): string {
  return [
    "pointer-events-auto select-none whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold shadow",
    "transition-transform",
    selected
      ? "z-10 scale-110 border-slate-900 bg-slate-900 text-white"
      : "border-slate-300 bg-white text-slate-900 hover:border-slate-500",
    muted && !selected ? "line-through opacity-50" : "",
  ].join(" ");
}
