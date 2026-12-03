"use client";

// Fallback map used when no Google Maps key is configured: Leaflet + OpenStreetMap tiles.
// Lets the app run before any Google setup.
//
// This drives Leaflet directly instead of using react-leaflet: Next.js keeps visited pages
// mounted and re-runs their effects when they are shown again, and react-leaflet then tries to
// reuse a container Leaflet still owns. Here every mount gets a fresh container element.

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_CENTER, DEFAULT_ZOOM } from "@/lib/config";
import {
  centerForVisibleArea,
  fitPadding,
  NO_INSETS,
  pointBox,
  revealDelta,
  type PixelBox,
  destinationMarkerClassName,
  destinationMarkerName,
  destinationNameClassName,
  isPinHovered,
  pinClassName,
  PIN_ON_POINT,
  pinText,
  isRouteHighlighted,
  routeLabelClassName,
  routeLabelName,
  routeLineName,
  routeLineStyle,
  type DestinationPin,
  type LatLng,
  type MapPoint,
  type ListingsMapProps,
  type LocationPickerProps,
} from "./types";

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * The visible price label is the pin's button, named after the listing, so screen readers (and
 * tests) find pins the way people do. Leaflet's own wrapper element has no size, so it stays out of
 * the accessibility tree (`keyboard: false` on the marker).
 */
function pinIcon(p: MapPoint, selected: boolean) {
  const { title, id, muted, favorite } = p;
  const tooltip = [title, favorite && "favorite", muted && "no longer available"].filter(Boolean).join(" · ");
  return L.divIcon({
    className: "",
    html: `<span role="button" tabindex="0" aria-label="${escapeHtml(title)}" title="${escapeHtml(tooltip)}" aria-pressed="${selected}" class="${pinClassName(selected, muted, favorite)} ${PIN_ON_POINT}" data-testid="map-pin" data-pin-id="${escapeHtml(id)}">${escapeHtml(pinText(p))}</span>`,
    iconSize: [0, 0],
  });
}

const dotIcon = L.divIcon({
  className: "",
  html: '<span role="img" aria-label="Listing location" class="block h-5 w-5 -translate-x-1/2 -translate-y-full rounded-full border-2 border-white bg-red-600 shadow"></span>',
  iconSize: [0, 0],
});

/** Creates a Leaflet map in a fresh element inside `host`, and removes it on unmount. */
function useLeafletMap(center: LatLng, zoom: number): [React.RefObject<HTMLDivElement | null>, L.Map | null] {
  const hostRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const initial = useRef({ center, zoom });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;inset:0";
    host.appendChild(el);
    const m = L.map(el, { zoomControl: true });
    // A zoom animation still running when the map is removed (e.g. the form saved right after
    // placing a pin) ends on a timer afterwards, and Leaflet then throws reading the removed panes.
    // Leaflet binds the handler when the animation starts, so guard it from the start.
    const zoomable = m as unknown as { _onZoomTransitionEnd: () => void; _mapPane?: HTMLElement };
    const endZoom = zoomable._onZoomTransitionEnd;
    zoomable._onZoomTransitionEnd = function (this: typeof zoomable) {
      if (this._mapPane) endZoom.call(this);
    };
    m.setView(initial.current.center, initial.current.zoom);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m);
    // Leaflet doesn't notice container size changes on its own.
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el);
    // Publishing the map instance created by this external library is the point of this effect.
    setMap(m);
    return () => {
      ro.disconnect();
      m.stop();
      m.remove();
      el.remove();
      setMap(null);
    };
  }, []);

  return [hostRef, map];
}

/** Keeps the latest callback in a ref so Leaflet handlers never go stale. */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

/** A destination pin (D14): a button named after the destination, like listing pins. */
/**
 * Destination pins are centered on their point and about 24px tall, so a route's time label starts
 * 15px below the point: just under the pin, centered on it.
 */
const LABEL_UNDER_PIN = "-translate-x-1/2 translate-y-[15px]";

function destinationIcon(d: DestinationPin) {
  return L.divIcon({
    className: "",
    html: `<span role="button" tabindex="0" aria-label="${escapeHtml(destinationMarkerName(d))}" aria-pressed="${d.highlighted}" title="${escapeHtml(d.title)}" class="${destinationMarkerClassName(d.preview, d.highlighted)} -translate-x-1/2 -translate-y-1/2" data-testid="destination-pin"><span aria-hidden="true">◆</span><span class="${destinationNameClassName(d.highlighted)}">${escapeHtml(d.title)}</span></span>`,
    iconSize: [0, 0],
  });
}

export function OsmListingsMap({
  points,
  selectedId,
  onSelect,
  hoveredId = null,
  onViewChange,
  destinationPins,
  onSelectDestination,
  reveal,
  routes,
  insets = NO_INSETS,
}: ListingsMapProps) {
  const [hostRef, map] = useLeafletMap(DEFAULT_CENTER, DEFAULT_ZOOM);
  const onSelectRef = useLatest(onSelect);
  const onSelectDestinationRef = useLatest(onSelectDestination);
  const insetsRef = useLatest(insets);
  /** Centers a point in the part of the map the cards leave visible (UI9). */
  const centerVisible = (m: L.Map, ll: L.LatLngExpression, zoom: number, animate = true) => {
    const c = centerForVisibleArea(m.project(ll, zoom), insetsRef.current);
    m.setView(m.unproject([c.x, c.y], zoom), zoom, { animate });
  };
  const onViewChangeRef = useLatest(onViewChange);

  // Report the visible area now and after every move.
  useEffect(() => {
    if (!map) return;
    const report = () => {
      const b = map.getBounds();
      onViewChangeRef.current?.({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
    };
    report();
    map.on("moveend", report);
    return () => {
      map.off("moveend", report);
    };
  }, [map, onViewChangeRef]);

  // Clicking empty map clears the selection.
  useEffect(() => {
    if (!map) return;
    const handler = () => onSelectRef.current(null);
    map.on("click", handler);
    return () => {
      map.off("click", handler);
    };
  }, [map, onSelectRef]);

  // Pins.
  const pinMarkers = useRef(new Map<string, { marker: L.Marker; el: HTMLElement | null; p: MapPoint }>());
  useEffect(() => {
    if (!map) return;
    const layer = L.layerGroup().addTo(map);
    const markers = pinMarkers.current;
    markers.clear();
    for (const p of points) {
      const selected = p.id === selectedId;
      const marker = L.marker(p, {
        icon: pinIcon(p, selected),
        zIndexOffset: selected ? 1000 : 0,
        keyboard: false,
      })
        .on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          onSelectRef.current(p.id);
        })
        .addTo(layer);
      const el = marker.getElement()?.querySelector<HTMLElement>('[role="button"]') ?? null;
      markers.set(p.id, { marker, el, p });
      // Enter or Space on a focused pin selects it, like a click.
      el?.addEventListener("keydown", (e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          onSelectRef.current(p.id);
        });
    }
    return () => {
      layer.remove();
      markers.clear();
    };
  }, [map, points, selectedId, onSelectRef]);

  // UI11: the pin of the hovered list row, restyled in place (no redraw of every pin), on top.
  useEffect(() => {
    const m = hoveredId ? pinMarkers.current.get(hoveredId) : undefined;
    if (!m?.el || !isPinHovered(m.p.id, hoveredId, selectedId)) return;
    const { el, marker, p } = m;
    const base = el.className;
    el.className = `${pinClassName(false, p.muted, p.favorite, true)} ${PIN_ON_POINT}`;
    marker.setZIndexOffset(1500);
    return () => {
      el.className = base;
      marker.setZIndexOffset(0);
    };
  }, [hoveredId, selectedId, points]);

  // Fit to all pins when the set of pins changes.
  const boundsKey = points.map((p) => `${p.lat},${p.lng}`).join("|");
  useEffect(() => {
    if (!map || points.length === 0) return;
    if (points.length === 1) centerVisible(map, points[0], 15, false);
    else {
      const pad = fitPadding(insetsRef.current);
      map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng])), {
        paddingTopLeft: [pad.left, pad.top],
        paddingBottomRight: [pad.right, pad.bottom],
        maxZoom: 16,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, boundsKey]);

  // Destination pins (D14), above the listing pins; the highlighted one on top.
  const pinElements = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    if (!map || !destinationPins?.length) return;
    const layer = L.layerGroup().addTo(map);
    const elements = pinElements.current;
    elements.clear();
    for (const d of destinationPins) {
      const choose = () => onSelectDestinationRef.current?.(d.key);
      const marker = L.marker(d, {
        icon: destinationIcon(d),
        zIndexOffset: d.highlighted ? 3000 : 2000,
        keyboard: false,
      })
        .on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          choose();
        })
        .addTo(layer);
      const el = marker.getElement()?.querySelector<HTMLElement>('[role="button"]');
      if (el) elements.set(d.key, el);
      el?.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        choose();
      });
    }
    return () => {
      layer.remove();
      elements.clear();
    };
  }, [map, destinationPins, onSelectDestinationRef]);

  // Bring a pressed destination into view (D14): pan just enough, and only when it's off-screen or
  // under a card. The map otherwise stays put.
  const revealNonce = reveal?.nonce;
  useEffect(() => {
    if (!map || !reveal) return;
    const size = map.getSize();
    // The whole pin, highlighted with its full name, when it's drawn; else its point.
    const el = reveal.key ? pinElements.current.get(reveal.key) : undefined;
    let box: PixelBox = pointBox(map.latLngToContainerPoint(reveal));
    if (el) {
      const r = el.getBoundingClientRect();
      const c = map.getContainer().getBoundingClientRect();
      box = { left: r.left - c.left, top: r.top - c.top, right: r.right - c.left, bottom: r.bottom - c.top };
    }
    const d = revealDelta(box, { width: size.x, height: size.y }, insetsRef.current);
    if (d.x !== 0 || d.y !== 0) map.panBy([d.x, d.y]);
    // Only when asked again, not on every re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, revealNonce]);

  // Route lines (D3), under the pins: faint, with the highlighted one bold and on top. Pointing at
  // a route, or at its time label, highlights it too. Each line is named after its destination, so
  // people using a screen reader (and tests) can find it.
  useEffect(() => {
    if (!map || !routes?.length) return;
    // Wide invisible lines first, so a route is easy to point at; the visible lines go above them.
    const hits = L.layerGroup().addTo(map);
    const lines = L.layerGroup().addTo(map);
    const labels = L.layerGroup().addTo(map);
    let hovered: string | null = null;
    const drawn = routes
      .filter((r) => r.path.length >= 2)
      .map((r) => {
        const path = r.path.map((p) => [p.lat, p.lng] as [number, number]);
        const hit = L.polyline(path, { opacity: 0, weight: 18, bubblingMouseEvents: false }).addTo(hits);
        const line = L.polyline(path, { bubblingMouseEvents: false }).addTo(lines);
        const el = line.getElement();
        el?.setAttribute("role", "img");
        el?.setAttribute("aria-label", routeLineName(r));
        const label = L.marker(r.end, {
          icon: L.divIcon({
            className: "",
            html: `<span role="img" aria-label="${escapeHtml(routeLabelName(r))}">${escapeHtml(r.label)}</span>`,
            iconSize: [0, 0],
          }),
          keyboard: false,
          zIndexOffset: 500,
        }).addTo(labels);
        const text = label.getElement()?.querySelector("span") ?? null;
        return { r, hit, line, el, text };
      });
    const restyle = () => {
      for (const d of drawn) {
        const on = isRouteHighlighted(d.r, hovered);
        const style = routeLineStyle(on);
        d.line.setStyle({ color: style.color, weight: style.weight, opacity: style.opacity });
        if (on) {
          d.line.bringToFront();
          d.el?.setAttribute("aria-current", "true");
        } else d.el?.removeAttribute("aria-current");
        if (d.text) d.text.className = `${routeLabelClassName(on)} ${LABEL_UNDER_PIN}`;
      }
    };
    const hover = (id: string | null) => () => {
      hovered = id;
      restyle();
    };
    for (const d of drawn) {
      for (const layer of [d.hit, d.line]) layer.on("mouseover", hover(d.r.id)).on("mouseout", hover(null));
      d.text?.addEventListener("mouseenter", hover(d.r.id));
      d.text?.addEventListener("mouseleave", hover(null));
    }
    restyle();
    return () => {
      hits.remove();
      lines.remove();
      labels.remove();
    };
  }, [map, routes]);

  // Center the selected pin in the part of the map the cards leave visible.
  const selected = points.find((p) => p.id === selectedId) ?? null;
  const selLat = selected?.lat;
  const selLng = selected?.lng;
  useEffect(() => {
    if (map && selLat !== undefined && selLng !== undefined) centerVisible(map, [selLat, selLng], map.getZoom());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selLat, selLng]);

  // When a card opens or resizes over the selected pin, pan just enough to bring it back into view.
  const insetsKey = `${insets.right},${insets.bottom},${insets.top ?? 0}`;
  useEffect(() => {
    if (!map || selLat === undefined || selLng === undefined) return;
    const size = map.getSize();
    const d = revealDelta(pointBox(map.latLngToContainerPoint([selLat, selLng])), { width: size.x, height: size.y }, insetsRef.current);
    if (d.x !== 0 || d.y !== 0) map.panBy([d.x, d.y]);
    // Only when the cards change; selecting a pin centers it (above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, insetsKey]);

  return <div ref={hostRef} className="relative h-full w-full" />;
}

export function OsmLocationPicker({ value, onChange }: LocationPickerProps) {
  const [hostRef, map] = useLeafletMap(value ?? DEFAULT_CENTER, value ? 16 : DEFAULT_ZOOM);
  const onChangeRef = useLatest(onChange);

  useEffect(() => {
    if (!map) return;
    const handler = (e: L.LeafletMouseEvent) => onChangeRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
    map.on("click", handler);
    return () => {
      map.off("click", handler);
    };
  }, [map, onChangeRef]);

  const lat = value?.lat;
  const lng = value?.lng;
  useEffect(() => {
    if (!map || lat === undefined || lng === undefined) return;
    const marker = L.marker([lat, lng], { icon: dotIcon, draggable: true, title: "Listing location" })
      .on("dragend", () => {
        const ll = marker.getLatLng();
        onChangeRef.current({ lat: ll.lat, lng: ll.lng });
      })
      .addTo(map);
    if (map.getZoom() < 16) map.setView([lat, lng], 16);
    else map.panTo([lat, lng]);
    return () => {
      marker.remove();
    };
  }, [map, lat, lng, onChangeRef]);

  return <div ref={hostRef} className="relative h-full w-full" />;
}
