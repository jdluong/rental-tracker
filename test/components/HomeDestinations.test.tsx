// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HomeDestinations } from "@/components/HomeDestinations";
import type { Destination, PlaceResult } from "@/lib/destinations";

const grocery: PlaceResult = {
  id: "p1",
  name: "Corner Grocery",
  address: "10 Market St",
  lat: 37.79,
  lng: -122.39,
  category: "grocery_store",
  googlePlaceId: "ChIJgrocery",
};

const actions = vi.hoisted(() => ({
  searchPlacesAction: vi.fn(async (): Promise<{ places: PlaceResult[] }> => ({ places: [] })),
  addDestinationAction: vi.fn(async (): Promise<{ id: string } | { error: string }> => ({ id: "d-new" })),
  renameDestinationAction: vi.fn<(id: string, name: string) => Promise<string | undefined>>(async () => undefined),
  deleteDestinationAction: vi.fn<(id: string) => Promise<void>>(async () => {}),
  quickRouteAction: vi.fn(),
}));
vi.mock("@/app/actions", () => actions);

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
const gym = dest("d-gym", "Gym", { category: "gym" });
const work = dest("d-work", "Work", { address: "500 Office Rd" });

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  actions.searchPlacesAction.mockImplementation(async () => ({ places: [grocery] }));
});

const savedList = () => screen.getByRole("list", { name: "Saved destinations" });

describe("D13: destinations on the home page", () => {
  it("lists every destination with its details, and no travel times or checkboxes", () => {
    render(<HomeDestinations destinations={[gym, work]} />);
    const rows = within(savedList()).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Gym St · Gym");
    expect(rows[1]).toHaveTextContent("500 Office Rd");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByText(/Select a listing|Calculate|Not calculated/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Gym in Google Maps" })).toHaveAttribute("target", "_blank");
  });

  it("adds a destination by place search, without Route, and checks it on this device", async () => {
    const user = userEvent.setup();
    render(<HomeDestinations destinations={[work]} />);
    await user.click(screen.getByRole("button", { name: "+ Add destination" }));
    await user.type(screen.getByRole("searchbox", { name: "Search places" }), "grocery");
    const results = await screen.findByRole("list", { name: "Search results" });
    // No listing is selected here, so no quick route.
    expect(within(results).queryByRole("button", { name: "Route" })).not.toBeInTheDocument();
    await user.click(within(results).getByRole("button", { name: "Add" }));
    expect(actions.addDestinationAction).toHaveBeenCalledWith(expect.objectContaining({ name: "Corner Grocery" }));
    // No map here to bias the search to.
    expect(actions.searchPlacesAction).toHaveBeenCalledWith("grocery", null);
    expect(screen.getByRole("button", { name: "+ Add destination" })).toHaveFocus();
    expect(JSON.parse(window.localStorage.getItem("rental-tracker:destinations:checked")!)).toEqual(["d-new"]);
  });

  it("renames and deletes a destination", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = userEvent.setup();
    render(<HomeDestinations destinations={[gym, work]} />);
    await user.click(screen.getByRole("button", { name: "Rename Work" }));
    const input = screen.getByRole("textbox", { name: "New name for Work" });
    await user.clear(input);
    await user.type(input, "Office{Enter}");
    expect(actions.renameDestinationAction).toHaveBeenCalledWith("d-work", "Office");
    await user.click(screen.getByRole("button", { name: "Delete Gym" }));
    expect(actions.deleteDestinationAction).toHaveBeenCalledWith("d-gym");
  });

  it("D11: filters saved destinations", async () => {
    const user = userEvent.setup();
    render(<HomeDestinations destinations={[gym, work]} />);
    await user.type(screen.getByRole("searchbox", { name: "Filter saved destinations" }), "office");
    expect(within(savedList()).getAllByRole("listitem")).toHaveLength(1);
    expect(savedList()).toHaveTextContent("Work");
  });

  it("invites adding one when there are none", () => {
    render(<HomeDestinations destinations={[]} />);
    expect(screen.getByText(/No destinations yet/)).toBeInTheDocument();
  });
});
