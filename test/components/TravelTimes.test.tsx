// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CollectionView } from "@/components/CollectionView";
import type { Destination } from "@/lib/destinations";
import { encodePolyline } from "@/lib/polyline";
import type { QuickRouteRequest, QuickRouteResult, RouteRequest, RoutesResult } from "@/app/actions";
import { COLLECTION_ID, fields, labels, listing } from "./fixtures";

const actions = vi.hoisted(() => ({
  setListingUnavailableAction: vi.fn(async () => {}),
  deleteListingAction: vi.fn(async () => {}),
  removeListingFromCollectionAction: vi.fn(async () => {}),
  setFavoriteAction: vi.fn(async () => {}),
  setListingLabelAction: vi.fn(async () => {}),
  searchPlacesAction: vi.fn(async () => ({
    places: [
      {
        id: "p1",
        name: "Corner Grocery",
        address: "10 Market St",
        lat: 37.79,
        lng: -122.39,
        category: null,
        googlePlaceId: null,
      },
    ],
  })),
  addDestinationAction: vi.fn(async () => ({ id: "d-new" })),
  renameDestinationAction: vi.fn(async () => undefined),
  deleteDestinationAction: vi.fn(async () => {}),
  setDestinationDirectionAction: vi.fn<(id: string, d: "to" | "from" | null) => Promise<string | undefined>>(
    async () => undefined,
  ),
  getCachedRoutesAction: vi.fn<(req: RouteRequest) => Promise<RoutesResult>>(async () => ({ routes: [] })),
  calculateRoutesAction: vi.fn<(req: RouteRequest) => Promise<RoutesResult>>(async () => ({ routes: [] })),
  quickRouteAction: vi.fn<(req: QuickRouteRequest) => Promise<QuickRouteResult>>(async () => ({ route: null })),
}));
vi.mock("@/app/actions", () => actions);
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/map", async () => ({
  ListingsMap: (await import("./fixtures")).FakeListingsMap,
  pinLabel: (await import("@/components/map/types")).pinLabel,
}));

const dest = (id: string, name: string, over: Partial<Destination> = {}): Destination => ({
  id,
  name,
  kind: "concrete",
  freeway: null,
  address: `${name} St`,
  lat: 37.78,
  lng: -122.41,
  category: null,
  placeId: null,
  ...over,
});
const gym = dest("d-gym", "Gym");
const work = dest("d-work", "Work", { lat: 37.8 });
const oak = listing({ address: "9 Oak Ave", lat: 37.761, lng: -122.43 });
const elm = listing({ address: "5 Elm St", lat: 37.75, lng: -122.44 });
const noPin = listing({ address: "77 Nowhere Ln", lat: null, lng: null });

/** A route as the server answers it, for the destination and trip key it was asked about. */
const answer = (req: RouteRequest, id: string, minutes: number) => {
  return {
    destinationId: id,
    // The hook matches answers by trip key; the server builds it the same way.
    tripKey: tripKeyFor(req),
    durationS: minutes * 60,
    distanceM: 8369,
    polyline: encodePolyline([
      { lat: 37.761, lng: -122.43 },
      { lat: 37.78, lng: -122.41 },
    ]),
  };
};
let tripKeyFor: (req: RouteRequest) => string;
/** The route the server finds to a search result (D8): 9 minutes. */
const quickRoute = {
  durationS: 9 * 60,
  distanceM: 3219,
  polyline: encodePolyline([
    { lat: 37.761, lng: -122.43 },
    { lat: 37.79, lng: -122.39 },
  ]),
};

beforeEach(async () => {
  window.localStorage.clear();
  vi.clearAllMocks();
  const { tripKey, validTimeZone } = await import("@/lib/routes");
  tripKeyFor = (req) => tripKey(req.settings, validTimeZone(req.timeZone));
  actions.getCachedRoutesAction.mockImplementation(async () => ({ routes: [] }));
  actions.calculateRoutesAction.mockImplementation(async (req) => ({
    routes: req.destinationIds.map((id) => answer(req, id, 12)),
  }));
  actions.quickRouteAction.mockImplementation(async () => ({ route: quickRoute }));
});

function renderView(destinations: Destination[] = [gym, work], listings = [oak, elm, noPin]) {
  return render(
    <CollectionView
      collectionId={COLLECTION_ID}
      fields={fields}
      labels={labels}
      listings={listings}
      initialListingId={null}
      destinations={destinations}
    />,
  );
}

const panel = () => within(screen.getByRole("region", { name: "Destinations" }));
const row = (name: string) => panel().getByRole("button", { name: new RegExp(`^${name}`) });

async function setup({ check = ["d-gym", "d-work"], select = "9 Oak Ave" as string | null } = {}) {
  window.localStorage.setItem("rental-tracker:destinations:checked", JSON.stringify(check));
  const user = userEvent.setup();
  const view = renderView();
  if (select) await user.click(screen.getByRole("button", { name: select })); // its pin
  await user.click(screen.getByRole("button", { name: "Destinations" }));
  return { user, ...view };
}

describe("D2/D10: travel times in the panel", () => {
  it("with no listing selected, asks for one and loads nothing", async () => {
    await setup({ select: null });
    expect(panel().getByText("Select a listing to see travel times")).toBeInTheDocument();
    expect(panel().queryByRole("button", { name: /^Calculate/ })).not.toBeInTheDocument();
    expect(row("Gym")).not.toHaveTextContent(/min|Not calculated/);
    expect(actions.getCachedRoutesAction).not.toHaveBeenCalled();
  });

  it("a listing with no location has no travel times", async () => {
    const { user } = await setup({ select: null });
    await user.click(panel().getByRole("button", { name: "Close destinations" }));
    await user.click(screen.getByRole("button", { name: /^77 Nowhere Ln/ })); // its row in the list
    await user.click(screen.getByRole("button", { name: "Close details" }));
    await user.click(screen.getByRole("button", { name: "Destinations" }));
    expect(panel().getByText(/This listing has no location/)).toBeInTheDocument();
  });

  it("D12: cached routes load on their own; the rest wait for Calculate", async () => {
    actions.getCachedRoutesAction.mockImplementation(async (req) => ({
      routes: req.destinationIds.filter((id) => id === "d-gym").map((id) => answer(req, id, 12)),
    }));
    const { user } = await setup();
    expect(await panel().findByText("12 min · 5.2 mi")).toBeInTheDocument();
    expect(row("Gym")).toHaveTextContent("12 min · 5.2 mi");
    expect(row("Work")).toHaveTextContent("Not calculated yet");
    expect(actions.calculateRoutesAction).not.toHaveBeenCalled();

    await user.click(panel().getByRole("button", { name: "Calculate 1 route" }));
    // Only the missing one is calculated.
    expect(actions.calculateRoutesAction).toHaveBeenCalledTimes(1);
    expect(actions.calculateRoutesAction.mock.calls[0][0].destinationIds).toEqual(["d-work"]);
    expect(await within(row("Work")).findByText("12 min · 5.2 mi")).toBeInTheDocument();
    expect(panel().getByRole("button", { name: "Calculate routes" })).toBeDisabled();
  });

  it("D12: asks for the selected listing, with the trip settings and this device's time zone", async () => {
    await setup();
    await panel().findByRole("button", { name: "Calculate 2 routes" });
    const req = actions.getCachedRoutesAction.mock.calls[0][0];
    expect(req.listingId).toBe(oak.id);
    expect(req.settings).toMatchObject({ mode: "drive", avoidTolls: true, time: "09:00", day: "weekday" });
    expect(req.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it("D12: selecting another listing never calculates routes on its own", async () => {
    const { user } = await setup();
    await panel().findByRole("button", { name: "Calculate 2 routes" });
    await user.click(screen.getByRole("button", { name: "5 Elm St" }));
    await panel().findByText("From 5 Elm St");
    expect(actions.getCachedRoutesAction).toHaveBeenLastCalledWith(expect.objectContaining({ listingId: elm.id }));
    expect(actions.calculateRoutesAction).not.toHaveBeenCalled();
  });

  it("D12: a calculation still finishes and is kept after moving to another listing", async () => {
    let finish!: () => void;
    actions.calculateRoutesAction.mockImplementation(
      (req) =>
        new Promise((resolve) => {
          finish = () => resolve({ routes: req.destinationIds.map((id) => answer(req, id, 12)) });
        }),
    );
    const { user } = await setup({ check: ["d-gym"] });
    await user.click(await panel().findByRole("button", { name: "Calculate 1 route" }));
    expect(row("Gym")).toHaveTextContent("Calculating…");
    // Moving on: Elm's times show instead, nothing pending.
    await user.click(screen.getByRole("button", { name: "5 Elm St" }));
    expect(await within(row("Gym")).findByText("Not calculated yet")).toBeInTheDocument();
    await act(async () => finish());
    // Back to Oak: its route is there, without calculating again.
    await user.click(screen.getByRole("button", { name: "9 Oak Ave" }));
    expect(await within(row("Gym")).findByText("12 min · 5.2 mi")).toBeInTheDocument();
    expect(actions.calculateRoutesAction).toHaveBeenCalledTimes(1);
  });

  it("says when there's no route, and when calculating fails", async () => {
    actions.calculateRoutesAction.mockImplementationOnce(async (req) => ({
      routes: [],
      none: [{ destinationId: "d-gym", tripKey: tripKeyFor(req) }],
      failed: [{ destinationId: "d-work", tripKey: tripKeyFor(req) }],
    }));
    const { user } = await setup();
    await user.click(await panel().findByRole("button", { name: "Calculate 2 routes" }));
    expect(await within(row("Gym")).findByText("No route found")).toBeInTheDocument();
    expect(row("Work")).toHaveTextContent("Couldn't calculate");
    // A failed one can be tried again; one with no route isn't.
    expect(panel().getByRole("button", { name: "Calculate 1 route" })).toBeEnabled();

    actions.calculateRoutesAction.mockResolvedValueOnce({ error: "Travel times need a Google server key." });
    await user.click(panel().getByRole("button", { name: "Calculate 1 route" }));
    expect(await panel().findByRole("alert")).toHaveTextContent("Travel times need a Google server key.");
  });
});

describe("D9: check which destinations to route to", () => {
  it("only checked destinations get times, and the checked set is remembered on this device", async () => {
    const { user, unmount } = await setup({ check: ["d-gym"] });
    await panel().findByRole("button", { name: "Calculate 1 route" });
    expect(row("Work")).not.toHaveTextContent(/Not calculated|min/);
    await user.click(panel().getByRole("checkbox", { name: "Travel time to Work" }));
    expect(await panel().findByRole("button", { name: "Calculate 2 routes" })).toBeEnabled();
    await user.click(panel().getByRole("checkbox", { name: "Travel time to Gym" }));
    expect(await panel().findByRole("button", { name: "Calculate 1 route" })).toBeEnabled();
    unmount();

    renderView();
    await userEvent.setup().click(screen.getByRole("button", { name: "Destinations" }));
    expect(panel().getByRole("checkbox", { name: "Travel time to Work" })).toBeChecked();
    expect(panel().getByRole("checkbox", { name: "Travel time to Gym" })).not.toBeChecked();
  });

  it("a destination added on this device starts checked", async () => {
    const { user, rerender } = await setup({ check: [] });
    await user.click(panel().getByRole("button", { name: "+ Add destination" }));
    await user.type(panel().getByRole("searchbox", { name: "Search places" }), "grocery");
    const results = await panel().findByRole("list", { name: "Search results" });
    await user.click(within(results).getByRole("button", { name: "Add" }));
    rerender(
      <CollectionView
        collectionId={COLLECTION_ID}
        fields={fields}
        labels={labels}
        listings={[oak, elm, noPin]}
        initialListingId={null}
        destinations={[dest("d-new", "Corner Grocery"), gym, work]}
      />,
    );
    expect(panel().getByRole("checkbox", { name: "Travel time to Corner Grocery" })).toBeChecked();
    expect(panel().getByRole("checkbox", { name: "Travel time to Gym" })).not.toBeChecked();
  });
});

describe("D7: trip settings and direction", () => {
  it("changing the trip asks for routes with the new settings, remembered on this device", async () => {
    const { user, unmount } = await setup({ check: ["d-gym"] });
    const toggle = panel().getByRole("button", { name: /^Trip settings/ });
    expect(toggle).toHaveTextContent("Drive, avoid tolls · leave 9:00 AM on a weekday");
    await user.click(toggle);
    await user.click(panel().getByRole("radio", { name: "Transit" }));
    await user.selectOptions(panel().getByRole("combobox", { name: "Leave or arrive" }), "Arrive by");
    await user.selectOptions(panel().getByRole("combobox", { name: "Day" }), "on Saturday");
    expect(toggle).toHaveTextContent("Transit · arrive by 9:00 AM on Saturday");
    expect(panel().queryByRole("checkbox", { name: "Avoid tolls" })).not.toBeInTheDocument();

    await user.click(await panel().findByRole("button", { name: "Calculate 1 route" }));
    expect(actions.calculateRoutesAction.mock.calls[0][0].settings).toMatchObject({
      mode: "transit",
      timing: "arrive",
      day: "saturday",
    });
    unmount();
    renderView();
    await userEvent.setup().click(screen.getByRole("button", { name: "Destinations" }));
    expect(panel().getByRole("button", { name: /^Trip settings/ })).toHaveTextContent("Transit · arrive by");
  });

  it("walking has no time or tolls", async () => {
    const { user } = await setup();
    await user.click(panel().getByRole("button", { name: /^Trip settings/ }));
    await user.click(panel().getByRole("radio", { name: "Walk" }));
    expect(panel().queryByRole("textbox", { name: "Time" })).not.toBeInTheDocument();
    expect(panel().queryByRole("combobox", { name: "Day" })).not.toBeInTheDocument();
    expect(panel().queryByRole("checkbox", { name: "Avoid tolls" })).not.toBeInTheDocument();
  });

  it("the trip's direction applies to every destination; rows have no direction toggle of their own", async () => {
    const { user } = await setup();
    expect(panel().queryByRole("button", { name: /Direction/ })).not.toBeInTheDocument();
    await user.click(panel().getByRole("button", { name: /^Trip settings/ }));
    await user.selectOptions(panel().getByRole("combobox", { name: "Direction" }), "Destination → listing");
    await user.click(await panel().findByRole("button", { name: "Calculate 2 routes" }));
    expect(actions.calculateRoutesAction.mock.calls[0][0].settings.direction).toBe("from");
    expect(await screen.findByRole("img", { name: "Route from Gym" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Route from Work" })).toBeInTheDocument();
  });
});

describe("D3: routes on the map", () => {
  const line = (name: string) => screen.queryByRole("img", { name });

  it("draws every calculated route faintly and highlights the one pressed in the panel", async () => {
    const { user } = await setup();
    expect(line("Route to Gym")).not.toBeInTheDocument();
    await user.click(await panel().findByRole("button", { name: "Calculate 2 routes" }));
    // Each route's travel time sits under its destination's pin.
    expect(await screen.findByRole("img", { name: "Route to Gym" })).toHaveTextContent(
      "37.761,-122.43 37.78,-122.41 · 12 min under the pin at 37.78,-122.41",
    );
    // Work's (stand-in) route ends elsewhere, but its time still goes under Work's own pin.
    expect(line("Route to Work")).toHaveTextContent("12 min under the pin at 37.8,-122.41");
    expect(line("Route to Gym")).not.toHaveAttribute("aria-current");

    await user.click(row("Gym"));
    expect(line("Route to Gym")).toHaveAttribute("aria-current", "true");
    expect(line("Route to Work")).not.toHaveAttribute("aria-current");
  });

  it("UI13: hovering a destination's row highlights its route, until the mouse leaves", async () => {
    const { user } = await setup();
    await user.click(await panel().findByRole("button", { name: "Calculate 2 routes" }));
    await screen.findByRole("img", { name: "Route to Gym" });
    const gymRow = row("Gym").closest("li")!;
    await user.hover(gymRow);
    expect(line("Route to Gym")).toHaveAttribute("aria-current", "true");
    expect(line("Route to Work")).not.toHaveAttribute("aria-current");
    // Hovering doesn't press it: the row isn't selected and nothing else changes.
    expect(row("Gym")).toHaveAttribute("aria-pressed", "false");
    await user.unhover(gymRow);
    expect(line("Route to Gym")).not.toHaveAttribute("aria-current");
  });

  it("UI13: a touch isn't a hover", async () => {
    const { user } = await setup();
    await user.click(await panel().findByRole("button", { name: "Calculate 2 routes" }));
    await screen.findByRole("img", { name: "Route to Gym" });
    fireEvent.pointerEnter(row("Gym").closest("li")!, { pointerType: "touch" });
    expect(line("Route to Gym")).not.toHaveAttribute("aria-current");
  });

  it("only checked routes for the selected listing show, and none once the panel closes", async () => {
    const { user } = await setup();
    await user.click(await panel().findByRole("button", { name: "Calculate 2 routes" }));
    await screen.findByRole("img", { name: "Route to Gym" });
    await user.click(panel().getByRole("checkbox", { name: "Travel time to Gym" }));
    expect(line("Route to Gym")).not.toBeInTheDocument();
    expect(line("Route to Work")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "5 Elm St" }));
    expect(line("Route to Work")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "9 Oak Ave" }));
    expect(await screen.findByRole("img", { name: "Route to Work" })).toBeInTheDocument();

    await user.click(panel().getByRole("button", { name: "Close destinations" }));
    expect(line("Route to Work")).not.toBeInTheDocument();
  });

  it("a route from the destination is named that way", async () => {
    window.localStorage.setItem("rental-tracker:trip", JSON.stringify({ direction: "from" }));
    const { user } = await setup({ check: ["d-gym"] });
    await user.click(await panel().findByRole("button", { name: "Calculate 1 route" }));
    expect(await screen.findByRole("img", { name: "Route from Gym" })).toBeInTheDocument();
  });
});

describe("D8: quick route on search results", () => {
  async function search(user: ReturnType<typeof userEvent.setup>) {
    await user.click(panel().getByRole("button", { name: "+ Add destination" }));
    await user.type(panel().getByRole("searchbox", { name: "Search places" }), "grocery");
    const results = await panel().findByRole("list", { name: "Search results" });
    return within(within(results).getByText("Corner Grocery").closest("li")!);
  }
  const line = (name: string) => screen.queryByRole("img", { name });

  it("shows the time in the trip's direction on the row, without saving the place or calculating others", async () => {
    const { user } = await setup();
    await user.click(panel().getByRole("button", { name: /^Trip settings/ }));
    await user.click(panel().getByRole("radio", { name: "Transit" }));
    await user.selectOptions(panel().getByRole("combobox", { name: "Direction" }), "Destination → listing");
    const result = await search(user);
    await user.click(result.getByRole("button", { name: "Route" }));
    expect(await result.findByText("9 min · 2.0 mi")).toBeInTheDocument();
    const req = actions.quickRouteAction.mock.calls[0][0];
    expect(req.listingId).toBe(oak.id);
    expect(req.place).toEqual({ lat: 37.79, lng: -122.39 });
    expect(req.settings).toMatchObject({ mode: "transit", direction: "from" });
    expect(actions.calculateRoutesAction).not.toHaveBeenCalled();
    expect(actions.addDestinationAction).not.toHaveBeenCalled();
    // Add stays available after routing.
    expect(result.getByRole("button", { name: "Add" })).toBeEnabled();
  });

  it("draws the route highlighted beside the result's pin, with the checked routes still there", async () => {
    const { user } = await setup({ check: ["d-gym"] });
    await user.click(await panel().findByRole("button", { name: "Calculate 1 route" }));
    await screen.findByRole("img", { name: "Route to Gym" });
    const result = await search(user);
    await user.click(result.getByRole("button", { name: "Route" }));
    expect(await screen.findByRole("img", { name: "Route to Corner Grocery" })).toHaveAttribute("aria-current", "true");
    expect(line("Route to Corner Grocery")).toHaveTextContent("· 9 min");
    expect(line("Route to Gym")).not.toHaveAttribute("aria-current");
    // Its pin is the search result's (an outline), shown and pressed.
    expect(screen.getByRole("button", { name: "Search result: Corner Grocery" })).toHaveAttribute("aria-pressed", "true");
  });

  it("the route leaves the map with its pin, and comes back without asking again", async () => {
    const { user } = await setup({ check: [] });
    const result = await search(user);
    await user.click(result.getByRole("button", { name: "Route" }));
    await screen.findByRole("img", { name: "Route to Corner Grocery" });
    await user.click(panel().getByRole("button", { name: /^Gym/ })); // show a saved destination instead
    expect(line("Route to Corner Grocery")).not.toBeInTheDocument();
    await user.click(result.getByRole("button", { name: /^Corner Grocery/ }));
    expect(line("Route to Corner Grocery")).toBeInTheDocument();
    expect(actions.quickRouteAction).toHaveBeenCalledTimes(1);
  });

  it("with no listing selected, Route is disabled and says to select one first", async () => {
    const { user } = await setup({ select: null });
    const result = await search(user);
    const route = result.getByRole("button", { name: "Route" });
    expect(route).toBeDisabled();
    expect(route).toHaveAccessibleDescription("Select a listing first");
  });

  it("the time belongs to the listing and trip it was routed for", async () => {
    const { user } = await setup();
    const result = await search(user);
    await user.click(result.getByRole("button", { name: "Route" }));
    expect(await result.findByText("9 min · 2.0 mi")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "5 Elm St" }));
    expect(result.queryByText("9 min · 2.0 mi")).not.toBeInTheDocument();
    expect(line("Route to Corner Grocery")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "9 Oak Ave" }));
    expect(result.getByText("9 min · 2.0 mi")).toBeInTheDocument();
    await user.click(panel().getByRole("button", { name: /^Trip settings/ }));
    await user.click(panel().getByRole("radio", { name: "Walk" }));
    expect(result.queryByText("9 min · 2.0 mi")).not.toBeInTheDocument();
  });

  it("says when there's no route, and when routing fails", async () => {
    actions.quickRouteAction.mockResolvedValueOnce({ route: null });
    const { user } = await setup();
    const result = await search(user);
    await user.click(result.getByRole("button", { name: "Route" }));
    expect(await result.findByText("No route found")).toBeInTheDocument();

    actions.quickRouteAction.mockResolvedValueOnce({ error: "Travel times need a Google server key." });
    await user.click(screen.getByRole("button", { name: "5 Elm St" }));
    await user.click(result.getByRole("button", { name: "Route" }));
    expect(await result.findByText("Travel times need a Google server key.")).toBeInTheDocument();
  });
});

describe("D6: freeway destinations", () => {
  const freeway = dest("d-405", "405 N", {
    kind: "freeway",
    freeway: { number: "405", networks: ["US:I"], direction: "N" },
    address: "I-405 North",
    category: "freeway_entrance",
    lat: null,
    lng: null,
  });
  const entrance = { lat: 37.77, lng: -122.42 };

  async function setupFreeway() {
    window.localStorage.setItem("rental-tracker:destinations:checked", JSON.stringify(["d-405"]));
    const user = userEvent.setup();
    renderView([freeway]);
    await user.click(screen.getByRole("button", { name: "9 Oak Ave" }));
    await user.click(screen.getByRole("button", { name: "Destinations" }));
    return user;
  }

  it("D6: is routed like any destination, with its pin at the selected listing's entrance once calculated", async () => {
    actions.calculateRoutesAction.mockImplementation(async (req) => ({
      routes: [{ ...answer(req, "d-405", 7), place: entrance }],
    }));
    const user = await setupFreeway();
    expect(row("405 N")).toHaveTextContent("I-405 North · Freeway entrance");
    // No entrance known yet: no pin.
    expect(screen.queryByRole("button", { name: "Destination: 405 N" })).not.toBeInTheDocument();
    await user.click(panel().getByRole("button", { name: "Calculate 1 route" }));
    expect(await panel().findByText(/^7 min/)).toBeInTheDocument();
    expect(actions.calculateRoutesAction).toHaveBeenCalledWith(expect.objectContaining({ destinationIds: ["d-405"] }));
    expect(screen.getByRole("button", { name: "Destination: 405 N" })).toBeInTheDocument();
  });

  it("D6: says when there's no entrance near the listing", async () => {
    actions.calculateRoutesAction.mockImplementation(async (req) => ({
      routes: [],
      noFreewayPoint: [{ destinationId: "d-405", tripKey: tripKeyFor(req) }],
    }));
    const user = await setupFreeway();
    await user.click(panel().getByRole("button", { name: "Calculate 1 route" }));
    expect(await panel().findByText("No 405 N entrance within 5 miles")).toBeInTheDocument();
  });
});
