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
  /** A listing whose row the mouse is over (UI11): its pin is highlighted, nothing opens. */
  hoveredId?: string | null;
  /** Called with the visible area whenever the map moves (e.g. to bias place searches to it). */
  onViewChange?: (bounds: { south: number; west: number; north: number; east: number }) => void;
  /**
   * Destination pins (D14): every saved destination while the panel is open, plus a search result
   * pressed in it. Each is a button; tapping one calls `onSelectDestination` with its key.
   */
  destinationPins?: DestinationPin[];
  onSelectDestination?: (key: string) => void;
  /**
   * A point to bring into view (D14): the map pans just enough to show it in the part the cards
   * leave visible, only when it's off-screen. A new `nonce` asks again.
   */
  reveal?: (LatLng & { nonce: number; /** The destination pin to bring wholly into view. */ key?: string }) | null;
  /** Routes from the selected listing to checked destinations (D3): faint, one highlighted. */
  routes?: MapRoute[];
  /**
   * How much of the map the floating cards cover (UI9). Pins pan into the part left visible: the
   * selected listing is centered there, and brought back into view when a card opens over it.
   */
  insets?: MapInsets;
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
  /** The listing preview card along the top (UI12). */
  top?: number;
}

/** A destination's pin on the map (D14). */
export interface DestinationPin extends LatLng {
  /** "d:<destination id>" for a saved destination, "r:<result id>" for a search result. */
  key: string;
  /** The full name: always the pin's accessible name, shown in full when highlighted. */
  title: string;
  /** A search result not saved yet: drawn as an outline. */
  preview: boolean;
  /** Pressed in the panel or tapped on the map: drawn on top, with its full name. */
  highlighted: boolean;
}

/** A destination pin's accessible name, e.g. "Destination: Gym". */
export function destinationMarkerName(d: Pick<DestinationPin, "title" | "preview">): string {
  return `${d.preview ? "Search result" : "Destination"}: ${d.title}`;
}

/** The pin's name text: cut off with an ellipsis past about 6.8rem, unless highlighted. */
export function destinationNameClassName(highlighted: boolean): string {
  return highlighted ? "inline-block align-bottom" : "inline-block max-w-[6.8rem] truncate align-bottom";
}

/**
 * The destinations color (blue): their pins, and the Destinations button (UI8), so the button
 * stands apart from the other map controls and matches what it shows.
 */
export const DESTINATION_COLOR_CLASS = "border-blue-700 bg-blue-600 text-white";

/** Destination pin styling shared by both map providers: compact, or on top and ringed when highlighted. */
export function destinationMarkerClassName(preview: boolean, highlighted = false): string {
  return [
    "pointer-events-auto inline-flex cursor-pointer select-none items-center gap-1 whitespace-nowrap rounded-full border-2 px-2 py-0.5 text-xs font-semibold shadow-md",
    preview ? "border-dashed border-blue-600 bg-white text-blue-700" : DESTINATION_COLOR_CLASS,
    highlighted ? "ring-2 ring-blue-950 ring-offset-1" : "",
  ].join(" ");
}

export const NO_INSETS: MapInsets = { right: 0, bottom: 0 };

/**
 * The map center that puts `target` in the middle of the visible part of the map, given points
 * in pixels at the current zoom. Insets on the right and bottom shift the center that way.
 */
export function centerForVisibleArea(target: { x: number; y: number }, insets: MapInsets) {
  return { x: target.x + insets.right / 2, y: target.y + (insets.bottom - (insets.top ?? 0)) / 2 };
}

/** How far a pin stays from the edges of the visible part of the map when brought into view. */
export const REVEAL_MARGIN = 48;

/** A box in the map's container, in pixels. */
export interface PixelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A point as a box with no size. */
export const pointBox = (p: { x: number; y: number }): PixelBox => ({ left: p.x, top: p.y, right: p.x, bottom: p.y });

/**
 * The smallest pan, in pixels, that brings a box (a pin, in container pixels) wholly inside the
 * visible part of a map of `size`, `margin` pixels from its edges; {0, 0} when it's already there.
 * Pass the result to `panBy`: a positive x moves the view right, so the pin moves left.
 */
export function revealDelta(
  box: PixelBox,
  size: { width: number; height: number },
  insets: MapInsets,
  margin = REVEAL_MARGIN,
): { x: number; y: number } {
  // The visible span on one axis runs from `start` to `end`.
  const axis = (lo: number, hi: number, start: number, end: number) => {
    const visible = Math.max(0, end - start);
    const m = Math.min(margin, visible / 2);
    // Too big for the visible part (with its margins): center it there.
    if (hi - lo > visible - 2 * m) return (lo + hi) / 2 - (start + end) / 2;
    if (lo < start + m) return lo - (start + m);
    if (hi > end - m) return hi - (end - m);
    return 0;
  };
  return {
    x: axis(box.left, box.right, 0, size.width - insets.right),
    y: axis(box.top, box.bottom, insets.top ?? 0, size.height - insets.bottom),
  };
}

/** Pixels around pins when fitting the map to them, kept clear of the cards. */
export function fitPadding(insets: MapInsets, base = 48) {
  return { top: base + (insets.top ?? 0), left: base, right: base + insets.right, bottom: base + insets.bottom };
}

/**
 * The part of a map pane that floating cards cover (UI9): a card down the right side (desktop)
 * covers the right; a card across the full width (a phone's bottom sheet) covers the bottom. A card
 * over the whole pane (details full screen on a phone) leaves nothing to pan into, so it's ignored.
 */
export function insetsFromCards(
  pane: { left: number; top: number; right: number; bottom: number; width: number; height: number },
  cards: { left: number; top: number; width: number; height: number }[],
  /** Cards along the top (the listing preview, UI12): they cover the map down to their bottom. */
  topCards: { top: number; height: number }[] = [],
): MapInsets {
  let right = 0;
  let bottom = 0;
  for (const c of cards) {
    if (c.width === 0 || c.height === 0) continue;
    const fullWidth = c.width >= pane.width * 0.9;
    if (fullWidth && c.height >= pane.height * 0.9) continue;
    if (fullWidth) bottom = Math.max(bottom, pane.bottom - c.top);
    else right = Math.max(right, pane.right - c.left);
  }
  const top = Math.max(0, ...topCards.filter((c) => c.height > 0).map((c) => c.top + c.height - pane.top));
  const insets: MapInsets = { right: Math.max(0, Math.round(right)), bottom: Math.max(0, Math.round(bottom)) };
  if (top > 0) insets.top = Math.round(top);
  return insets;
}

/** Where the listing preview card sits at the top of the map (UI12), relative to the map pane. */
export interface PreviewPlacement {
  top: number;
  left: number;
  right: number;
}

/**
 * The room for the listing preview card in the map's top-left corner (UI12): right of the map's own
 * controls (`left`), and left of anything along the top right (the Destinations button, the
 * destinations card). When that leaves less than `minWidth`, it drops below the short things in its
 * way (e.g. the button) instead. Rects are in page pixels; the result is in pixels from the pane's
 * edges. The card sits at the left of this room.
 */
export function previewPlacement(
  pane: { left: number; top: number; right: number; width: number; height: number },
  obstacles: { left: number; top: number; right: number; bottom: number; width: number }[],
  { left = 56, gap = 12, minWidth = 280, cardHeight = 64 } = {},
): PreviewPlacement {
  const shown = obstacles.filter((o) => o.width > 0 && o.width < pane.width * 0.9);
  const inBand = (top: number) =>
    shown.filter((o) => o.top - pane.top < top + cardHeight && o.bottom - pane.top > top);
  const rightAt = (top: number) => Math.max(gap, ...inBand(top).map((o) => pane.right - o.left + gap));
  let top = gap;
  let right = rightAt(top);
  if (pane.width - left - right < minWidth) {
    // Below the short things in the way (not the full-height cards, which it stays beside).
    const short = inBand(top).filter((o) => o.bottom - pane.top < pane.height / 2);
    if (short.length > 0) {
      top = Math.max(...short.map((o) => o.bottom - pane.top)) + gap / 1.5;
      right = rightAt(top);
    }
  }
  return { top: Math.round(top), left, right: Math.round(right) };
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

/** Pin styling shared by both map providers. A hovered pin (UI11) grows and gets a dark outline. */
export function pinClassName(selected: boolean, muted = false, favorite = false, hovered = false): string {
  return [
    "pointer-events-auto select-none whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold shadow",
    "transition-transform",
    selected
      ? "z-10 scale-110 border-slate-900 bg-slate-900 text-white"
      : favorite
        ? "border-rose-400 bg-rose-50 text-rose-800 hover:border-rose-600"
        : "border-slate-300 bg-white text-slate-900 hover:border-slate-500",
    hovered && !selected ? "z-10 scale-125 border-slate-900 ring-2 ring-slate-900 shadow-lg" : "",
    muted && !selected && !hovered ? "line-through opacity-50" : muted && !selected ? "line-through" : "",
  ].join(" ");
}

/** Whether a listing pin is drawn highlighted for hover (UI11): not when it's already selected. */
export const isPinHovered = (id: string, hoveredId: string | null | undefined, selectedId: string | null) =>
  id === hoveredId && id !== selectedId;
