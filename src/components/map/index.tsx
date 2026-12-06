"use client";

import dynamic from "next/dynamic";
import { APIProvider } from "@vis.gl/react-google-maps";
import { GOOGLE_MAPS_KEY, MAP_PROVIDER } from "@/lib/config";
import type { ListingsMapProps, LocationPickerProps, StreetViewProps } from "./types";

export type { LatLng, MapPoint } from "./types";
export { pinLabel } from "./types";

const Loading = () => <div className="h-full w-full animate-pulse bg-slate-100" aria-label="Loading map" />;

// Both providers touch `window`, so they only render in the browser.
const GoogleListingsMap = dynamic(() => import("./google").then((m) => m.GoogleListingsMap), {
  ssr: false,
  loading: Loading,
});
const GoogleLocationPicker = dynamic(() => import("./google").then((m) => m.GoogleLocationPicker), {
  ssr: false,
  loading: Loading,
});
const GoogleStreetView = dynamic(() => import("./streetview").then((m) => m.GoogleStreetView), {
  ssr: false,
  loading: () => <div className="aspect-video w-full animate-pulse rounded-lg bg-slate-100" />,
});
const OsmListingsMap = dynamic(() => import("./osm").then((m) => m.OsmListingsMap), {
  ssr: false,
  loading: Loading,
});
const OsmLocationPicker = dynamic(() => import("./osm").then((m) => m.OsmLocationPicker), {
  ssr: false,
  loading: Loading,
});

/** Loads the Google Maps script once for the whole app, when a key is configured. */
export function MapsProvider({ children }: { children: React.ReactNode }) {
  if (MAP_PROVIDER !== "google") return <>{children}</>;
  return (
    <APIProvider apiKey={GOOGLE_MAPS_KEY} libraries={["places", "marker"]}>
      {children}
    </APIProvider>
  );
}

export function ListingsMap(props: ListingsMapProps) {
  return MAP_PROVIDER === "google" ? <GoogleListingsMap {...props} /> : <OsmListingsMap {...props} />;
}

export function LocationPicker(props: LocationPickerProps) {
  return MAP_PROVIDER === "google" ? <GoogleLocationPicker {...props} /> : <OsmLocationPicker {...props} />;
}

/** Street View of a place (V6). Google only: OpenStreetMap has no street imagery, so it shows nothing. */
export function StreetView(props: StreetViewProps) {
  return MAP_PROVIDER === "google" ? <GoogleStreetView {...props} /> : null;
}
