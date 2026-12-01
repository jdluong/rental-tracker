"use client";

import { useEffect, useState, type DependencyList, type RefObject } from "react";
import { insetsFromCards, NO_INSETS, type MapInsets } from "./map/types";

/**
 * How much of the map pane the floating cards cover (UI9), kept current as cards open, close and
 * resize. `deps` should change whenever a card is shown or hidden, so new cards get observed.
 */
export function useMapInsets(
  paneRef: RefObject<HTMLElement | null>,
  cardRefs: RefObject<HTMLElement | null>[],
  deps: DependencyList,
): MapInsets {
  const [insets, setInsets] = useState<MapInsets>(NO_INSETS);
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const cards = cardRefs.map((r) => r.current).filter((el): el is HTMLElement => el !== null);
    const measure = () => {
      const next = insetsFromCards(
        pane.getBoundingClientRect(),
        cards.map((c) => c.getBoundingClientRect()),
      );
      setInsets((prev) => (prev.right === next.right && prev.bottom === next.bottom ? prev : next));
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
