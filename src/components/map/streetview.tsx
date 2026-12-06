"use client";

import { useEffect, useRef, useState } from "react";
import { useMapsLibrary } from "@vis.gl/react-google-maps";
import { headingBetween, STREET_VIEW_RADIUS_M } from "@/lib/street-view";
import type { StreetViewProps } from "./types";

type Status = "loading" | "ready" | "none";

/**
 * An interactive Street View (V6): drag to look around, click the arrows to move along the street.
 * It opens at the panorama nearest the listing, facing it. Visited pages stay mounted, so the
 * panorama is made once per container and later listings only move it (`setPano`/`setPov`).
 */
export function GoogleStreetView({ location, title }: StreetViewProps) {
  const lib = useMapsLibrary("streetView");
  const containerRef = useRef<HTMLDivElement>(null);
  const panoramaRef = useRef<{ node: HTMLDivElement; panorama: google.maps.StreetViewPanorama } | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const { lat, lng } = location;

  useEffect(() => {
    const node = containerRef.current;
    if (!lib || !node) return;
    let cancelled = false;
    setStatus("loading");
    new lib.StreetViewService()
      .getPanorama({
        location: { lat, lng },
        radius: STREET_VIEW_RADIUS_M,
        // Outdoor photos only (no business interiors), the nearest one rather than the "best".
        source: lib.StreetViewSource.OUTDOOR,
        preference: lib.StreetViewPreference.NEAREST,
      })
      .then(({ data }) => {
        if (cancelled) return;
        const pano = data.location?.pano;
        const at = data.location?.latLng;
        if (!pano || !at) return setStatus("none");
        const pov = { heading: headingBetween({ lat: at.lat(), lng: at.lng() }, { lat, lng }), pitch: 0 };
        if (panoramaRef.current?.node !== node) {
          const panorama = new lib.StreetViewPanorama(node, {
            pano,
            pov,
            zoom: 0,
            addressControl: false,
            fullscreenControl: true,
            motionTracking: false,
            motionTrackingControl: false,
            linksControl: true,
            panControl: false,
            enableCloseButton: false,
          });
          panoramaRef.current = { node, panorama };
        } else {
          panoramaRef.current.panorama.setPano(pano);
          panoramaRef.current.panorama.setPov(pov);
          panoramaRef.current.panorama.setZoom(0);
        }
        setStatus("ready");
      })
      .catch(() => {
        // ZERO_RESULTS: no panorama within the radius.
        if (!cancelled) setStatus("none");
      });
    return () => {
      cancelled = true;
    };
  }, [lib, lat, lng]);

  return (
    <div className="relative">
      <div
        ref={containerRef}
        role="region"
        aria-label={`Street View of ${title}`}
        className={`aspect-video w-full overflow-hidden rounded-lg bg-slate-100 ${status === "none" ? "hidden" : ""}`}
      />
      {status === "loading" && (
        <div className="absolute inset-0 animate-pulse rounded-lg bg-slate-100" aria-label="Loading Street View" />
      )}
      {status === "none" && <p className="text-sm text-slate-500">No Street View near this address.</p>}
    </div>
  );
}
