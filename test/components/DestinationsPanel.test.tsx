// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CollectionView } from "@/components/CollectionView";
import type { Destination, PlaceResult } from "@/lib/destinations";
import { COLLECTION_ID, fields, labels, listing, PANNED_VIEW } from "./fixtures";

const grocery: PlaceResult = {
  id: "p1",
  name: "Corner Grocery",
  address: "10 Market St, San Francisco, CA",
  lat: 37.79,
  lng: -122.39,
  category: "grocery_store",
  googlePlaceId: "ChIJgrocery",
};
const gymPlace: PlaceResult = {
  id: "p2",
  name: "Gym",
  address: "1 Fit St",
  lat: 37.7,
  lng: -122.4,
  category: "gym",
  googlePlaceId: "ChIJgym",
};

const actions = vi.hoisted(() => ({
  setListingUnavailableAction: vi.fn(async () => {}),
  deleteListingAction: vi.fn(async () => {}),
  removeListingFromCollectionAction: vi.fn(async () => {}),
  setFavoriteAction: vi.fn(async () => {}),
  setListingLabelAction: vi.fn(async () => {}),
  searchPlacesAction: vi.fn<(q: string, bias: unknown) => Promise<{ places: PlaceResult[] } | { error: string }>>(
    async () => ({ places: [] }),
  ),
  addDestinationAction: vi.fn<(place: unknown) => Promise<{ id: string } | { error: string }>>(async () => ({
    id: "d-new",
  })),
  addFreewayDestinationAction: vi.fn<(input: unknown) => Promise<{ id: string } | { error: string }>>(async () => ({
    id: "d-405",
  })),
  renameDestinationAction: vi.fn<(id: string, name: string) => Promise<string | undefined>>(async () => undefined),
  deleteDestinationAction: vi.fn<(id: string) => Promise<void>>(async () => {}),
  getCachedRoutesAction: vi.fn(async () => ({ routes: [] })),
  calculateRoutesAction: vi.fn(async () => ({ routes: [] })),
  quickRouteAction: vi.fn(async () => ({ route: null })),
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

beforeEach(() => {
  window.localStorage.clear();
  // Both saved destinations checked (D9), so they have pins on the map (D14).
  window.localStorage.setItem("rental-tracker:destinations:checked", JSON.stringify(["d-gym", "d-work"]));
  vi.clearAllMocks();
  actions.searchPlacesAction.mockImplementation(async () => ({ places: [grocery, gymPlace] }));
});

const gym: Destination = {
  id: "d-gym",
  name: "Gym",
  kind: "concrete",
  freeway: null,
  address: "1 Fit St",
  lat: 37.7,
  lng: -122.4,
  category: "gym",
  placeId: "ChIJgym",
};
const work: Destination = {
  id: "d-work",
  name: "Work",
  kind: "concrete",
  freeway: null,
  address: "500 Office Rd",
  lat: 37.78,
  lng: -122.4,
  category: null,
  placeId: null,
};
const oak = listing({ address: "9 Oak Ave", lat: 37.761, lng: -122.43 });
const noPin = listing({ address: "77 Elm St", lat: null, lng: null });

function renderView(destinations: Destination[] = [gym, work], listings = [oak, noPin]) {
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

async function openPanel(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Destinations" }));
  return screen.getByRole("region", { name: "Destinations" });
}

const panelQueries = () => within(screen.getByRole("region", { name: "Destinations" }));

describe("UI15: the phone sheet opens at peek height and expands", () => {
  const handle = (panel: HTMLElement) => within(panel).getByRole("button", { name: /^(Expand|Collapse) destinations$/ });

  it("the handle expands and collapses the sheet", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    expect(handle(panel)).toHaveAccessibleName("Expand destinations");
    expect(handle(panel)).toHaveAttribute("aria-expanded", "false");
    await user.click(handle(panel));
    expect(handle(panel)).toHaveAccessibleName("Collapse destinations");
    expect(handle(panel)).toHaveAttribute("aria-expanded", "true");
    await user.click(handle(panel));
    expect(handle(panel)).toHaveAttribute("aria-expanded", "false");
  });

  it("a swipe up on the title expands it and a swipe down collapses it; a mouse drag doesn't", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    const title = within(panel).getByRole("heading", { name: "Destinations" });
    const swipe = (from: number, to: number, pointerType = "touch") => {
      fireEvent.pointerDown(title, { clientY: from, pointerType });
      fireEvent.pointerUp(title, { clientY: to, pointerType });
    };
    swipe(500, 400, "mouse");
    expect(handle(panel)).toHaveAttribute("aria-expanded", "false");
    swipe(500, 480); // too short to count
    expect(handle(panel)).toHaveAttribute("aria-expanded", "false");
    swipe(500, 400);
    expect(handle(panel)).toHaveAttribute("aria-expanded", "true");
    swipe(400, 500);
    expect(handle(panel)).toHaveAttribute("aria-expanded", "false");
  });

  it("searching to add a destination leaves the peek or expanded choice as it was", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "+ Add destination" }));
    await user.click(within(panel).getByRole("button", { name: "Cancel" }));
    expect(handle(panel)).toHaveAttribute("aria-expanded", "false");
    await user.click(handle(panel));
    await user.click(within(panel).getByRole("button", { name: "+ Add destination" }));
    await user.click(within(panel).getByRole("button", { name: "Cancel" }));
    expect(handle(panel)).toHaveAttribute("aria-expanded", "true");
  });
});

describe("D10: destinations panel", () => {
  it("opens from the map and closes again", async () => {
    const user = userEvent.setup();
    renderView();
    expect(screen.queryByRole("region", { name: "Destinations" })).not.toBeInTheDocument();
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "Close destinations" }));
    expect(screen.queryByRole("region", { name: "Destinations" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Destinations" })).toBeInTheDocument();
  });

  it("D1: lists every saved destination with its address and category", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    const rows = within(within(panel).getByRole("list", { name: "Saved destinations" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("Gym"),
      expect.stringContaining("Work"),
    ]);
    expect(rows[0]).toHaveTextContent("1 Fit St · Gym");
    expect(rows[1]).toHaveTextContent("500 Office Rd");
  });

  it("row actions are icons, each named for screen readers and with a tooltip", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    const actions: [string, string][] = [
      ["Open Gym in Google Maps", "Open in Google Maps"],
      ["Rename Gym", "Rename"],
      ["Delete Gym", "Delete"],
    ];
    for (const [name, tooltip] of actions) {
      const el = within(panel).getByRole(name.startsWith("Open") ? "link" : "button", { name });
      expect(el).toHaveAttribute("title", tooltip);
      expect(el).toHaveTextContent(/^$/); // an icon, no visible words
    }
  });

  it("invites adding one when there are none", async () => {
    const user = userEvent.setup();
    renderView([]);
    const panel = await openPanel(user);
    expect(panel).toHaveTextContent("No destinations yet");
  });

  it("renames a destination", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "Rename Work" }));
    const input = within(panel).getByRole("textbox", { name: "New name for Work" });
    await user.clear(input);
    await user.type(input, "Office{Enter}");
    expect(actions.renameDestinationAction).toHaveBeenCalledWith("d-work", "Office");
    expect(within(panel).queryByRole("textbox", { name: "New name for Work" })).not.toBeInTheDocument();
  });

  it("keeps the rename open and shows why when it fails", async () => {
    actions.renameDestinationAction.mockResolvedValueOnce("Name is required");
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "Rename Work" }));
    await user.clear(within(panel).getByRole("textbox", { name: "New name for Work" }));
    await user.click(within(panel).getByRole("button", { name: "Save" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent("Name is required");
    expect(within(panel).getByRole("textbox", { name: "New name for Work" })).toBeInTheDocument();
  });

  it("deletes a destination after a confirm, and not without one", async () => {
    const confirm = vi.spyOn(window, "confirm");
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    confirm.mockReturnValueOnce(false);
    await user.click(within(panel).getByRole("button", { name: "Delete Gym" }));
    expect(actions.deleteDestinationAction).not.toHaveBeenCalled();
    confirm.mockReturnValueOnce(true);
    await user.click(within(panel).getByRole("button", { name: "Delete Gym" }));
    expect(actions.deleteDestinationAction).toHaveBeenCalledWith("d-gym");
  });
});

describe("D11: add a destination by place search", () => {
  it("focuses the search box, leaves the saved list usable, and exits on Cancel", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "+ Add destination" }));
    expect(within(panel).getByRole("searchbox", { name: "Search places" })).toHaveFocus();
    // The saved list isn't greyed out or blocked while adding.
    expect(within(panel).getByRole("button", { name: "Rename Gym" })).toBeEnabled();
    await user.click(within(panel).getByRole("button", { name: "Delete Work" }));
    expect(confirmSpy).toHaveBeenCalled();
    await user.click(within(panel).getByRole("button", { name: "Cancel" }));
    expect(within(panel).queryByRole("searchbox", { name: "Search places" })).not.toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Rename Gym" })).toBeInTheDocument();
  });

  it("D4: shows results with Add, saves the chosen place and leaves add mode", async () => {
    const user = userEvent.setup();
    renderView([work]);
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "+ Add destination" }));
    await user.type(within(panel).getByRole("searchbox", { name: "Search places" }), "grocery");
    const results = await within(panel).findByRole("list", { name: "Search results" });
    const row = within(results).getByText("Corner Grocery").closest("li")!;
    expect(row).toHaveTextContent("10 Market St, San Francisco, CA · Grocery store");
    await user.click(within(row).getByRole("button", { name: "Add" }));
    expect(actions.addDestinationAction).toHaveBeenCalledWith({
      name: "Corner Grocery",
      address: "10 Market St, San Francisco, CA",
      lat: 37.79,
      lng: -122.39,
      category: "grocery_store",
      googlePlaceId: "ChIJgrocery",
    });
    expect(within(panel).queryByRole("searchbox", { name: "Search places" })).not.toBeInTheDocument();
  });

  it("marks a result that's already saved instead of offering Add", async () => {
    const user = userEvent.setup();
    renderView([gym]);
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "+ Add destination" }));
    await user.type(within(panel).getByRole("searchbox", { name: "Search places" }), "gym");
    const results = await within(panel).findByRole("list", { name: "Search results" });
    const row = within(results).getByText("Gym").closest("li")!;
    expect(within(row).queryByRole("button", { name: "Add" })).not.toBeInTheDocument();
    expect(row).toHaveTextContent("Saved");
  });

  it("says when nothing is found, and when the search fails", async () => {
    actions.searchPlacesAction.mockImplementation(async () => ({ places: [] }));
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "+ Add destination" }));
    const box = within(panel).getByRole("searchbox", { name: "Search places" });
    await user.type(box, "zzzz");
    expect(await within(panel).findByText("No places found for “zzzz”.")).toBeInTheDocument();
    actions.searchPlacesAction.mockImplementation(async () => ({ error: "Search failed. Try again in a moment." }));
    await user.type(box, "y");
    expect(await within(panel).findByRole("alert")).toHaveTextContent("Search failed");
  });

  it("prefers places near the selected listing", async () => {
    const user = userEvent.setup();
    renderView();
    await user.click(screen.getByRole("button", { name: "9 Oak Ave" })); // its pin
    await openPanel(user);
    await user.click(panelQueries().getByRole("button", { name: "+ Add destination" }));
    await user.type(panelQueries().getByRole("searchbox", { name: "Search places" }), "gym");
    await panelQueries().findByRole("list", { name: "Search results" });
    expect(actions.searchPlacesAction).toHaveBeenLastCalledWith("gym", { center: { lat: 37.761, lng: -122.43 } });
  });

  it("with no listing selected, prefers places in the map's view", async () => {
    const user = userEvent.setup();
    renderView();
    await user.click(screen.getByRole("button", { name: "Pan the map" }));
    await openPanel(user);
    await user.click(panelQueries().getByRole("button", { name: "+ Add destination" }));
    await user.type(panelQueries().getByRole("searchbox", { name: "Search places" }), "gym");
    await panelQueries().findByRole("list", { name: "Search results" });
    expect(actions.searchPlacesAction).toHaveBeenLastCalledWith("gym", { bounds: PANNED_VIEW });
  });
});

describe("D6: add a freeway entrance from the add search", () => {
  async function search(user: ReturnType<typeof userEvent.setup>, query: string, destinations = [work]) {
    renderView(destinations);
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "+ Add destination" }));
    await user.type(within(panel).getByRole("searchbox", { name: "Search places" }), query);
    return panel;
  }
  const lists = (panel: HTMLElement) =>
    within(panel)
      .getAllByRole("list", { name: /^(Freeways|Search results)$/ })
      .map((l) => l.getAttribute("aria-label"));

  it("D6: a freeway and direction shows its row above the place results; Add saves it and leaves add mode", async () => {
    const user = userEvent.setup();
    const panel = await search(user, "405 N");
    await within(panel).findByRole("list", { name: "Search results" });
    expect(lists(panel)).toEqual(["Freeways", "Search results"]);
    const freeways = within(panel).getByRole("list", { name: "Freeways" });
    expect(freeways).toHaveTextContent("405 NI-405 North · nearest entrance per listing");
    await user.click(within(freeways).getByRole("button", { name: "Add 405 N" }));
    expect(actions.addFreewayDestinationAction).toHaveBeenCalledWith({
      name: "405 N",
      freeway: expect.objectContaining({ number: "405", networks: ["US:I"], direction: "N" }),
    });
    expect(actions.addDestinationAction).not.toHaveBeenCalled();
    expect(within(panel).queryByRole("searchbox", { name: "Search places" })).not.toBeInTheDocument();
  });

  it("D6: a bare number (maybe an address) offers both directions below the place results", async () => {
    const user = userEvent.setup();
    const panel = await search(user, "405");
    await within(panel).findByRole("list", { name: "Search results" });
    expect(lists(panel)).toEqual(["Search results", "Freeways"]);
    const freeways = within(panel).getByRole("list", { name: "Freeways" });
    expect(within(freeways).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Add 405 N",
      "Add 405 S",
    ]);
  });

  it("D6: an address isn't taken for a freeway, and a freeway already saved isn't offered again", async () => {
    const user = userEvent.setup();
    const saved: Destination = {
      ...work,
      id: "d-405",
      name: "My 405",
      kind: "freeway",
      freeway: { number: "405", networks: ["US:I"], direction: "N" },
      lat: null,
      lng: null,
    };
    const panel = await search(user, "405 Main St", [saved]);
    await within(panel).findByRole("list", { name: "Search results" });
    expect(within(panel).queryByRole("list", { name: "Freeways" })).not.toBeInTheDocument();
    const box = within(panel).getByRole("searchbox", { name: "Search places" });
    await user.clear(box);
    await user.type(box, "405 N");
    const freeways = await within(panel).findByRole("list", { name: "Freeways" });
    expect(within(freeways).queryByRole("button", { name: "Add 405 N" })).not.toBeInTheDocument();
    expect(freeways).toHaveTextContent("Saved");
  });

  it("D6: with no places found, the freeway row still shows, without a \"No places found\" message", async () => {
    actions.searchPlacesAction.mockImplementation(async () => ({ places: [] }));
    const user = userEvent.setup();
    const panel = await search(user, "405 S");
    expect(await within(panel).findByRole("button", { name: "Add 405 S" })).toBeInTheDocument();
    await vi.waitFor(() => expect(actions.searchPlacesAction).toHaveBeenCalled());
    await vi.waitFor(() => expect(within(panel).queryByText("Searching…")).not.toBeInTheDocument());
    expect(within(panel).queryByText(/No places found/)).not.toBeInTheDocument();
  });
});

describe("D11: filter saved destinations", () => {
  const savedNames = (panel: HTMLElement) =>
    within(within(panel).getByRole("list", { name: "Saved destinations" }))
      .getAllByRole("button", { name: /^Rename / })
      .map((b) => b.getAttribute("aria-label")!.replace("Rename ", ""));

  it("a funnel field above the list filters by name, address and category", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    const filter = within(panel).getByRole("searchbox", { name: "Filter saved destinations" });
    expect(filter).toHaveAttribute("placeholder", "Filter saved…");
    await user.type(filter, "office");
    expect(savedNames(panel)).toEqual(["Work"]);
    await user.clear(filter);
    await user.type(filter, "GYM");
    expect(savedNames(panel)).toEqual(["Gym"]);
    await user.clear(filter);
    expect(savedNames(panel)).toEqual(["Gym", "Work"]);
  });

  it("says when nothing matches, and leaves add mode and the trip settings alone", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    await user.type(within(panel).getByRole("searchbox", { name: "Filter saved destinations" }), "zzz");
    expect(panel).toHaveTextContent("No saved destinations match “zzz”.");
    expect(within(panel).queryByRole("list", { name: "Saved destinations" })).not.toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: /^Trip settings/ })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "+ Add destination" })).toBeEnabled();
  });

  it("there's nothing to filter before the first destination", async () => {
    const user = userEvent.setup();
    renderView([]);
    const panel = await openPanel(user);
    expect(within(panel).queryByRole("searchbox", { name: "Filter saved destinations" })).not.toBeInTheDocument();
  });

  it("D14: tapping the pin of a filtered-out destination still selects its row", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    await user.type(within(panel).getByRole("searchbox", { name: "Filter saved destinations" }), "work");
    await user.click(screen.getByRole("button", { name: "Destination: Gym" }));
    expect(within(panel).getByRole("button", { name: /^Gym/ })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("D14: destinations on the map", () => {
  const pin = (name: RegExp | string) => screen.queryByRole("button", { name });
  const pins = () => screen.queryAllByTestId("destination-pin");
  const revealRequest = () => screen.queryByRole("status");

  it("while the panel is open, every checked destination has a pin named after it; closing hides them", async () => {
    const user = userEvent.setup();
    renderView();
    expect(pins()).toHaveLength(0);
    const panel = await openPanel(user);
    expect(pins().map((p) => p.getAttribute("aria-label"))).toEqual(["Destination: Gym", "Destination: Work"]);
    expect(pin("Destination: Gym")).toHaveAttribute("aria-pressed", "false");
    await user.click(within(panel).getByRole("button", { name: "Close destinations" }));
    expect(pins()).toHaveLength(0);
  });

  it("D9: only checked destinations have pins; checking or unchecking one adds or removes its pin", async () => {
    window.localStorage.setItem("rental-tracker:destinations:checked", JSON.stringify(["d-work"]));
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    expect(pins().map((p) => p.getAttribute("aria-label"))).toEqual(["Destination: Work"]);
    await user.click(within(panel).getByRole("checkbox", { name: "Travel time to Gym" }));
    expect(pins().map((p) => p.getAttribute("aria-label"))).toEqual(["Destination: Gym", "Destination: Work"]);
    await user.click(within(panel).getByRole("checkbox", { name: "Travel time to Work" }));
    expect(pins().map((p) => p.getAttribute("aria-label"))).toEqual(["Destination: Gym"]);
  });

  it("D9: pressing an unchecked destination still shows its pin, until another is pressed", async () => {
    window.localStorage.setItem("rental-tracker:destinations:checked", JSON.stringify(["d-work"]));
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    expect(pin("Destination: Gym")).not.toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: /^Gym/ }));
    expect(pin("Destination: Gym")).toHaveAttribute("aria-pressed", "true");
    await user.click(within(panel).getByRole("button", { name: /^Work/ }));
    expect(pin("Destination: Gym")).not.toBeInTheDocument();
    expect(pin("Destination: Work")).toHaveAttribute("aria-pressed", "true");
  });

  it("pressing a saved destination highlights its pin with its full name and asks to bring it into view", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    const gymRow = within(panel).getByRole("button", { name: /^Gym/ });
    await user.click(gymRow);
    expect(gymRow).toHaveAttribute("aria-pressed", "true");
    expect(pin("Destination: Gym")).toHaveAttribute("aria-pressed", "true");
    expect(pin("Destination: Gym")).toHaveTextContent("Gym");
    expect(pin("Destination: Work")).toHaveAttribute("aria-pressed", "false");
    expect(revealRequest()).toHaveTextContent("37.7,-122.4 (request 1)");
    await user.click(within(panel).getByRole("button", { name: /^Work/ }));
    expect(pin("Destination: Work")).toHaveAttribute("aria-pressed", "true");
    expect(pin("Destination: Gym")).toHaveAttribute("aria-pressed", "false");
    expect(revealRequest()).toHaveTextContent("37.78,-122.4 (request 2)");
  });

  it("tapping a destination's pin selects its row in the panel, without asking the map to move", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: /^Gym/ }));
    await user.click(pin("Destination: Work")!);
    expect(within(panel).getByRole("button", { name: /^Work/ })).toHaveAttribute("aria-pressed", "true");
    expect(within(panel).getByRole("button", { name: /^Gym/ })).toHaveAttribute("aria-pressed", "false");
    expect(pin("Destination: Work")).toHaveAttribute("aria-pressed", "true");
    // Still the request from pressing Gym: a tapped pin is already in view.
    expect(revealRequest()).toHaveTextContent("(request 1)");
  });

  it("a deleted destination's pin leaves the map", async () => {
    const user = userEvent.setup();
    const { rerender } = renderView();
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: /^Gym/ }));
    rerender(
      <CollectionView
        collectionId={COLLECTION_ID}
        fields={fields}
        labels={labels}
        listings={[oak, noPin]}
        initialListingId={null}
        destinations={[work]}
      />,
    );
    expect(pin("Destination: Gym")).not.toBeInTheDocument();
    expect(pin("Destination: Work")).toBeInTheDocument();
    expect(revealRequest()).not.toBeInTheDocument();
  });

  it("pressing a search result adds it as a highlighted search-result pin; Cancel removes it", async () => {
    const user = userEvent.setup();
    renderView([work]);
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "+ Add destination" }));
    await user.type(within(panel).getByRole("searchbox", { name: "Search places" }), "grocery");
    const results = await within(panel).findByRole("list", { name: "Search results" });
    await user.click(within(results).getByRole("button", { name: /^Corner Grocery/ }));
    expect(pin("Search result: Corner Grocery")).toHaveAttribute("aria-pressed", "true");
    expect(revealRequest()).toHaveTextContent("37.79,-122.39");
    expect(pin("Destination: Work")).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "Cancel" }));
    expect(pin(/Corner Grocery/)).not.toBeInTheDocument();
  });

  it("adding the search result on the map keeps its pin, now as a saved destination", async () => {
    const user = userEvent.setup();
    const { rerender } = renderView([work]);
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole("button", { name: "+ Add destination" }));
    await user.type(within(panel).getByRole("searchbox", { name: "Search places" }), "grocery");
    const results = await within(panel).findByRole("list", { name: "Search results" });
    await user.click(within(results).getByRole("button", { name: /^Corner Grocery/ }));
    const row = within(results).getByText("Corner Grocery").closest("li")!;
    await user.click(within(row).getByRole("button", { name: "Add" }));
    // The server's refresh brings the new destination into the list.
    rerender(
      <CollectionView
        collectionId={COLLECTION_ID}
        fields={fields}
        labels={labels}
        listings={[oak, noPin]}
        initialListingId={null}
        destinations={[work, { ...grocery, id: "d-new", kind: "concrete", freeway: null, placeId: grocery.googlePlaceId }]}
      />,
    );
    expect(pin("Destination: Corner Grocery")).toHaveAttribute("aria-pressed", "true");
    expect(pin("Search result: Corner Grocery")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Corner Grocery/ })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("D15: open a destination in Google Maps", () => {
  it("each saved destination links to its exact place in Google Maps, in a new tab", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    const link = within(panel).getByRole("link", { name: "Open Gym in Google Maps" });
    const url = new URL(link.getAttribute("href")!);
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps/search/");
    expect(url.searchParams.get("query_place_id")).toBe("ChIJgym");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("without a Google place id, it searches Google Maps for the name and address", async () => {
    const user = userEvent.setup();
    renderView();
    const panel = await openPanel(user);
    const url = new URL(within(panel).getByRole("link", { name: "Open Work in Google Maps" }).getAttribute("href")!);
    expect(url.searchParams.get("query")).toBe("Work, 500 Office Rd");
    expect(url.searchParams.has("query_place_id")).toBe(false);
  });
});
