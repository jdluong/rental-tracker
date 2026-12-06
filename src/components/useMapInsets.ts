"use client";

import { useEffect, useState, type DependencyList, type RefObject } from "react";
import { MAP_PROVIDER } from "@/lib/config";
import { insetsFromCards, NO_INSETS, previewPlacement, type MapInsets, type PreviewPlacement } from "./map/types";

/**
 * How much of the map pane the floating cards cover (UI9), kept current as cards open, close and
 * resize. `deps` should change whenever a card is shown or hidden, so new cards get observed.
 */
export function useMapInsets(
  paneRef: RefObject<HTMLElement | null>,
  cardRefs: RefObject<HTMLElement | null>[],
  deps: DependencyList,
  /** Cards along the top of the map (the listing preview, UI12). */
  topCardRefs: RefObject<HTMLElement | null>[] = [],
  /** Cards down the left side of the map (the listing details on desktop, UI21). */
  leftCardRefs: RefObject<HTMLElement | null>[] = [],
): MapInsets {
  const [insets, setInsets] = useState<MapInsets>(NO_INSETS);
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const present = (refs: RefObject<HTMLElement | null>[]) =>
      refs.map((r) => r.current).filter((el): el is HTMLElement => el !== null);
    const sides = present(cardRefs);
    const tops = present(topCardRefs);
    const lefts = present(leftCardRefs);
    const cards = [...sides, ...tops, ...lefts];
    const measure = () => {
      const next = insetsFromCards(
        pane.getBoundingClientRect(),
        sides.map((c) => c.getBoundingClientRect()),
        tops.map((c) => c.getBoundingClientRect()),
        lefts.map((c) => c.getBoundingClientRect()),
      );
      setInsets((prev) =>
        prev.right === next.right && prev.bottom === next.bottom && prev.top === next.top && prev.left === next.left
          ? prev
          : next,
      );
    };
    window.addEventListener("resize", measure);
    // Observing reports each element's size once right away, so this also measures the new layout.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (ro) {
      ro.observe(pane);
      cards.forEach((c) => ro.observe(c));
    } else measure();
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
    // The refs are stable; `deps` says when the set of cards changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return insets;
}

/**
 * Where the listing preview card goes along the top of the map (UI12), kept current as the
 * Destinations button and the cards appear, move and resize. `deps` as in `useMapInsets`.
 */
export function usePreviewPlacement(
  paneRef: RefObject<HTMLElement | null>,
  obstacleRefs: RefObject<HTMLElement | null>[],
  deps: DependencyList,
): PreviewPlacement {
  const [placement, setPlacement] = useState<PreviewPlacement>({ top: 12, left: 56, right: 12 });
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const els = obstacleRefs.map((r) => r.current).filter((el): el is HTMLElement => el !== null);
    const measure = () => {
      const next = previewPlacement(
        pane.getBoundingClientRect(),
        els.map((el) => el.getBoundingClientRect()),
        {
          // OpenStreetMap's zoom buttons sit at the top left; Google's map has none there.
          left: MAP_PROVIDER === "osm" ? 56 : 12,
          // A phone centers the card at the top; desktop keeps it in the top-left corner.
          center: typeof window.matchMedia === "function" && !window.matchMedia("(min-width: 768px)").matches,
        },
      );
      setPlacement((prev) =>
        prev.top === next.top && prev.left === next.left && prev.right === next.right ? prev : next,
      );
    };
    window.addEventListener("resize", measure);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (ro) {
      ro.observe(pane);
      els.forEach((el) => ro.observe(el));
    } else measure();
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return placement;
}
