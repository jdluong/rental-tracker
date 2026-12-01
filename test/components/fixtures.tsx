// Shared test data and module stubs for component tests.
import type { FieldDef } from "@/lib/fields";
import type { LabelDef } from "@/lib/labels";
import type { CollectionListing } from "@/lib/listings";
import { routeLineName, type ListingsMapProps, type LocationPickerProps } from "@/components/map/types";

export const COLLECTION_ID = "11111111-1111-4111-8111-111111111111";

export const fields: FieldDef[] = [
  { id: "f_park01", name: "Parking", type: "choice", options: ["none", "street", "garage"], visible: true },
  { id: "f_laun01", name: "In-unit laundry", type: "boolean", visible: true },
  { id: "f_pets01", name: "Pets", type: "multi_choice", options: ["cats", "dogs"], visible: true },
  { id: "f_comm01", name: "Commute (min)", type: "number", visible: true },
  { id: "f_secr01", name: "Landlord phone", type: "text", visible: false },
  { id: "f_link01", name: "Floor plan", type: "url", visible: true },
  { id: "f_dep001", name: "Deposit", type: "money", visible: true },
  { id: "f_tour01", name: "Tour date", type: "date", visible: true },
];

export const labels: LabelDef[] = [
  { id: "lb_tour01", name: "Toured", color: "green" },
  { id: "lb_appl01", name: "Applied", color: "blue" },
  { id: "lb_nope01", name: "Pass", color: "red" },
];

let n = 0;
export function listing(over: Partial<CollectionListing> = {}): CollectionListing {
  n += 1;
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  return {
    id,
    collectionId: COLLECTION_ID,
    title: null,
    address: `${n} Main St`,
    unit: null,
    lat: 37.77,
    lng: -122.42,
    price: 2400,
    beds: 1,
    baths: 1,
    sqft: 650,
    propertyType: "apartment",
    availableDate: null,
    url: null,
    unavailable: false,
    collectionCount: 1,
    photoVersion: null,
    description: null,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
    values: {},
    notes: null,
    isFavorite: false,
    labelIds: [],
    addedAt: "2026-11-01T00:00:00Z",
    ...over,
  };
}

/**
 * Stand-in for the real map: one button per pin, named after the listing, pressed when selected.
 * The real providers draw pins the same way (see components/map), so tests find them identically.
 */
/** The area the fake map reports when "Pan the map" is clicked. */
export const PANNED_VIEW = { south: 40.7, west: -74.02, north: 40.8, east: -73.93 };

export function FakeListingsMap({
  points,
  selectedId,
  onSelect,
  hoveredId,
  onViewChange,
  destinationPins,
  onSelectDestination,
  reveal,
  routes,
}: ListingsMapProps) {
  return (
    <div data-testid="fake-map">
      {points.map((p) => (
        <button
          key={p.id}
          type="button"
          data-testid="map-pin"
          aria-label={p.title}
          aria-pressed={p.id === selectedId}
          onClick={() => onSelect(p.id)}
        >
          {p.favorite ? "♥ " : ""}
          {p.label}
          {p.muted ? " (faded)" : ""}
          {p.id === hoveredId && p.id !== selectedId ? " (highlighted)" : ""}
        </button>
      ))}
      <button type="button" onClick={() => onSelect(null)}>
        Empty map area
      </button>
      {/* Destination pins, named like the real ones; the full name shows only when highlighted. */}
      {destinationPins?.map((d) => (
        <button
          key={d.key}
          type="button"
          data-testid="destination-pin"
          aria-label={`${d.preview ? "Search result" : "Destination"}: ${d.title}`}
          aria-pressed={d.highlighted}
          onClick={() => onSelectDestination?.(d.key)}
        >
          ◆ {d.highlighted ? d.title : "(short name)"}
        </button>
      ))}
      {reveal && <span role="status">{`Bring into view: ${reveal.lat},${reveal.lng} (request ${reveal.nonce})`}</span>}
      {routes?.map((r) => (
        <span
          key={r.id}
          role="img"
          aria-label={routeLineName(r)}
          aria-current={r.highlighted ? "true" : undefined}
        >
          {r.path.map((p) => `${p.lat},${p.lng}`).join(" ")} · {r.label} under the pin at {`${r.end.lat},${r.end.lng}`}
        </span>
      ))}
      <button type="button" onClick={() => onViewChange?.(PANNED_VIEW)}>
        Pan the map
      </button>
    </div>
  );
}

export function FakeLocationPicker({ value, onChange }: LocationPickerProps) {
  return (
    <div>
      <button type="button" onClick={() => onChange({ lat: 37.75, lng: -122.42 })}>
        Tap the map
      </button>
      {value && <span>{`Pin at ${value.lat},${value.lng}`}</span>}
    </div>
  );
}
