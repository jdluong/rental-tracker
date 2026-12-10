// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CollectionView } from "@/components/CollectionView";
import { COLLECTION_ID, fields, labels, listing } from "./fixtures";
import { listingDisplayTitle } from "@/lib/listings";

const actions = vi.hoisted(() => ({
  setListingUnavailableAction: vi.fn(async () => {}),
  deleteListingAction: vi.fn(async () => {}),
  removeListingFromCollectionAction: vi.fn(async () => {}),
  setFavoriteAction: vi.fn(async () => {}),
  setListingLabelAction: vi.fn(async () => {}),
}));
vi.mock("@/app/actions", () => actions);
// Search, filters and sort are remembered per collection in localStorage; start each test fresh.
beforeEach(() => window.localStorage.clear());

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
  StreetView: () => null,
}));

const oak = listing({ address: "9 Oak Ave", price: 3100, beds: 2, baths: 1, sqft: 900, values: { f_park01: "street" } });
const main = listing({
  address: "123 Main St",
  price: 2400,
  beds: 0,
  sqft: null,
  values: { f_park01: "garage", f_laun01: true, f_comm01: 25, f_secr01: "555-0100" },
  notes: "Great light",
});
const noPin = listing({ address: "77 Elm St", lat: null, lng: null, price: null });

function renderView(listings = [oak, main, noPin], initialListingId: string | null = null) {
  const utils = render(
    <CollectionView
      collectionId={COLLECTION_ID}
      fields={fields}
      labels={labels}
      listings={listings}
      initialListingId={initialListingId}
    />,
  );
  const list = screen.getByRole("list", { name: "Listings" });
  /** The list row whose title is `text`. */
  const row = (text: string) => within(list).getByText(text).closest("li")!;
  /** The button that opens the row titled `text` (named by its contents, which start with the title). */
  const openRow = (text: string) =>
    within(row(text)).getByRole("button", { name: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
  return { ...utils, list, row, openRow };
}

describe("V1: list view", () => {
  it("shows every listing in the given order with price and key facts", () => {
    const { list } = renderView();
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("9 Oak Ave"),
      expect.stringContaining("123 Main St"),
      expect.stringContaining("77 Elm St"),
    ]);
    expect(rows[0]).toHaveTextContent("$3,100/mo");
    expect(rows[0]).toHaveTextContent("2 bd · 1 ba · 900 sq ft");
    expect(rows[1]).toHaveTextContent("Studio · 1 ba");
  });

  it("shows field values as chips: choices alone, other types with their field name, hidden fields never", () => {
    const { row } = renderView();
    const r = row("123 Main St");
    expect(within(r).getByText("garage")).toBeInTheDocument();
    expect(within(r).getByText("In-unit laundry: Yes")).toBeInTheDocument();
    expect(within(r).getByText("Commute (min): 25")).toBeInTheDocument();
    expect(r).not.toHaveTextContent("555-0100");
  });

  it("shows at most four field values per row, in field order", () => {
    const many = listing({
      address: "5 Busy St",
      values: {
        f_park01: "garage",
        f_laun01: true,
        f_pets01: ["cats"],
        f_comm01: 25,
        f_link01: "https://example.com/plan",
        f_dep001: 3000,
      },
    });
    const { row } = renderView([many]);
    const r = row("5 Busy St");
    for (const chip of ["garage", "In-unit laundry: Yes", "cats", "Commute (min): 25"])
      expect(within(r).getByText(chip)).toBeInTheDocument();
    expect(r).not.toHaveTextContent("Floor plan");
    expect(r).not.toHaveTextContent("Deposit");
  });

  it("marks listings without a pin as not on the map", () => {
    const { row } = renderView();
    expect(row("77 Elm St")).toHaveTextContent("not on map");
    expect(row("9 Oak Ave")).not.toHaveTextContent("not on map");
  });

  it("invites adding the first listing when the collection is empty", () => {
    render(<CollectionView collectionId={COLLECTION_ID} fields={fields} listings={[]} initialListingId={null} />);
    expect(screen.getByRole("link", { name: "Add your first listing" })).toHaveAttribute(
      "href",
      `/c/${COLLECTION_ID}/new`,
    );
  });
});

describe("V5: open a listing in Google Maps from the list", () => {
  it("gives every row, with or without a pin, a Maps link for its own address", () => {
    const { row } = renderView();
    for (const l of [oak, main, noPin]) {
      const title = listingDisplayTitle(l);
      const link = within(row(title)).getByRole("link", { name: `Open ${title} in Google Maps` });
      expect(new URL(link.getAttribute("href")!).searchParams.get("query")).toBe(l.address);
      expect(link).toHaveAttribute("target", "_blank");
    }
  });
});

describe("V2: map view", () => {
  it("puts a pin on the map for each listing with a location, labelled with its price", () => {
    renderView();
    const pins = screen.getAllByTestId("map-pin");
    expect(pins.map((p) => p.getAttribute("aria-label"))).toEqual(["9 Oak Ave", "123 Main St"]);
    expect(pins.map((p) => p.textContent)).toEqual(["$3.1k", "$2.4k"]);
  });

  it("leaves out listings without a complete location", () => {
    const half = listing({ address: "5 Half St", lat: 37.7, lng: null });
    renderView([oak, noPin, half]);
    expect(screen.getAllByTestId("map-pin").map((p) => p.getAttribute("aria-label"))).toEqual(["9 Oak Ave"]);
  });
});

describe("V3: tap a pin for details", () => {
  it("tapping a pin shows a preview card, and Details opens the full details", async () => {
    const user = userEvent.setup();
    renderView();
    await user.click(screen.getByRole("button", { name: "123 Main St", pressed: false }));

    const preview = screen.getByTestId("preview-card");
    expect(preview).toHaveTextContent("123 Main St");
    expect(preview).toHaveTextContent("$2,400/mo");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(within(preview).getByRole("button", { name: "Details" }));
    expect(screen.getByRole("dialog", { name: "123 Main St" })).toHaveTextContent("Great light");
  });

  it("tapping empty map clears the selection", async () => {
    const user = userEvent.setup();
    renderView();
    await user.click(screen.getByRole("button", { name: "123 Main St", pressed: false }));
    await user.click(screen.getByRole("button", { name: "Empty map area" }));
    expect(screen.queryByTestId("preview-card")).not.toBeInTheDocument();
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  });
});

describe("UI16: search and sort tuck away on a phone's Map tab", () => {
  const toggle = () => screen.queryByRole("button", { name: /^Search and sort/ });

  it("offers the search button on the Map tab only, and it opens and closes", async () => {
    const user = userEvent.setup();
    renderView();
    expect(toggle()).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Map" }));
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle()!);
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    await user.click(toggle()!);
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
  });

  it("says when a search or filter is narrowing the pins", async () => {
    const user = userEvent.setup();
    renderView();
    await user.click(screen.getByRole("tab", { name: "Map" }));
    expect(toggle()).toHaveAccessibleName("Search and sort");
    await user.click(toggle()!);
    await user.type(screen.getByRole("searchbox", { name: "Search listings" }), "oak");
    expect(toggle()).toHaveAccessibleName("Search and sort, filtered");
  });
});

describe("UI11: hovering a list row highlights its pin", () => {
  const pin = (name: string) => within(screen.getByTestId("fake-map")).getByRole("button", { name });

  it("highlights the row's pin while the mouse is over it, without opening anything", async () => {
    const user = userEvent.setup();
    const { row } = renderView();
    await user.hover(row("9 Oak Ave"));
    expect(pin("9 Oak Ave")).toHaveTextContent("(highlighted)");
    expect(pin("123 Main St")).not.toHaveTextContent("(highlighted)");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("preview-card")).not.toBeInTheDocument();
    expect(pin("9 Oak Ave")).toHaveAttribute("aria-pressed", "false");
    await user.unhover(row("9 Oak Ave"));
    expect(pin("9 Oak Ave")).not.toHaveTextContent("(highlighted)");
  });

  it("a touch isn't a hover", () => {
    const { row } = renderView();
    fireEvent.pointerEnter(row("9 Oak Ave"), { pointerType: "touch" });
    expect(pin("9 Oak Ave")).not.toHaveTextContent("(highlighted)");
  });

  it("the selected listing's pin keeps its selected look", async () => {
    const user = userEvent.setup();
    const { row } = renderView();
    await user.click(pin("9 Oak Ave"));
    await user.hover(row("9 Oak Ave"));
    expect(pin("9 Oak Ave")).toHaveAttribute("aria-pressed", "true");
    expect(pin("9 Oak Ave")).not.toHaveTextContent("(highlighted)");
  });
});

describe("V4: list and map share one selection", () => {
  it("opening a row selects its pin, opens its details, and records it in the URL", async () => {
    const user = userEvent.setup();
    const { row, openRow } = renderView();
    await user.click(openRow("9 Oak Ave"));

    expect(row("9 Oak Ave")).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: "9 Oak Ave", pressed: true })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "9 Oak Ave" })).toBeInTheDocument();
    expect(new URL(window.location.href).searchParams.get("listing")).toBe(oak.id);
  });

  it("tapping a pin highlights its row", async () => {
    const user = userEvent.setup();
    const { row } = renderView();
    await user.click(screen.getByRole("button", { name: "123 Main St", pressed: false }));
    expect(row("123 Main St")).toHaveAttribute("aria-current", "true");
    expect(row("9 Oak Ave")).not.toHaveAttribute("aria-current");
  });

  it("closing details keeps the listing selected", async () => {
    const user = userEvent.setup();
    const { row, openRow } = renderView();
    await user.click(openRow("9 Oak Ave"));
    await user.click(screen.getByRole("button", { name: "Close details" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(row("9 Oak Ave")).toHaveAttribute("aria-current", "true");
  });

  it("opens the listing named in the URL on first render", () => {
    renderView(undefined, main.id);
    expect(screen.getByRole("dialog", { name: "123 Main St" })).toBeInTheDocument();
  });

  it("opens a listing named in the URL after mounting, as happens when a save redirects back", () => {
    // Next.js keeps the page mounted, so ?listing=<saved id> arrives as a prop change, not a mount.
    const { rerender } = renderView(undefined, null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    rerender(
      <CollectionView collectionId={COLLECTION_ID} fields={fields} listings={[oak, main, noPin]} initialListingId={oak.id} />,
    );
    expect(screen.getByRole("dialog", { name: "9 Oak Ave" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "9 Oak Ave", pressed: true })).toBeInTheDocument();
  });

  it("ignores a URL listing that isn't in this collection", () => {
    const { list } = renderView(undefined, "99999999-9999-4999-8999-999999999999");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(within(list).getAllByRole("listitem").filter((li) => li.getAttribute("aria-current"))).toHaveLength(0);
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  });
});

describe("L6: listings that are no longer available", () => {
  const rented = listing({ address: "4 Rented St", unavailable: true, price: 2000 });

  it("stay in the list, marked as no longer available, and still open", async () => {
    const user = userEvent.setup();
    const { row, openRow } = renderView([oak, rented]);
    expect(row("4 Rented St")).toHaveTextContent("No longer available");
    expect(row("9 Oak Ave")).not.toHaveTextContent("No longer available");
    await user.click(openRow("4 Rented St"));
    expect(screen.getByRole("dialog", { name: "4 Rented St" })).toHaveTextContent("No longer available");
  });

  it("are drawn faded on the map, and say so in the preview card", async () => {
    const user = userEvent.setup();
    renderView([oak, rented]);
    expect(screen.getByRole("button", { name: "4 Rented St" })).toHaveTextContent("(faded)");
    expect(screen.getByRole("button", { name: "9 Oak Ave" })).not.toHaveTextContent("(faded)");
    await user.click(screen.getByRole("button", { name: "4 Rented St" }));
    expect(screen.getByTestId("preview-card")).toHaveTextContent("No longer available");
  });
});

describe("L2: after deleting the open listing", () => {
  it("closes its details, clears the selection and forgets it in the URL", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { openRow, rerender } = renderView([oak, main]);
    await user.click(openRow("9 Oak Ave"));
    await user.click(screen.getByRole("button", { name: "Delete 9 Oak Ave" }));
    expect(actions.deleteListingAction).toHaveBeenCalledWith(oak.id);

    // The server refresh then sends the list without it.
    rerender(<CollectionView collectionId={COLLECTION_ID} fields={fields} listings={[main]} initialListingId={null} />);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(new URL(window.location.href).searchParams.get("listing")).toBeNull();
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  });
});

describe("L5: photos in the list", () => {
  it("shows a thumbnail for listings with a photo", () => {
    const pictured = listing({ address: "6 Photo St", photoVersion: "v2" });
    const { row } = renderView([pictured, oak]);
    expect(within(row("6 Photo St")).getByRole("img", { name: "Photo of 6 Photo St" })).toHaveAttribute(
      "src",
      `/photos/${pictured.id}?v=v2&size=thumb`,
    );
    expect(within(row("9 Oak Ave")).queryByRole("img")).not.toBeInTheDocument();
  });
});

describe("H1/H2: favorites in the list and on the map", () => {
  const fav = listing({ address: "1 Loved St", price: 2000, isFavorite: true });
  const plain = listing({ address: "2 Plain St", price: 2100 });

  it("each row has a heart, filled for favorites", () => {
    const { row } = renderView([fav, plain]);
    expect(within(row("1 Loved St")).getByRole("button", { name: "Favorite 1 Loved St" })).toHaveAttribute("aria-pressed", "true");
    expect(within(row("2 Plain St")).getByRole("button", { name: "Favorite 2 Plain St" })).toHaveAttribute("aria-pressed", "false");
  });

  it("tapping a row's heart favorites it without opening the listing", async () => {
    const user = userEvent.setup();
    const { row } = renderView([fav, plain]);
    await user.click(within(row("2 Plain St")).getByRole("button", { name: "Favorite 2 Plain St" }));
    expect(actions.setFavoriteAction).toHaveBeenCalledWith(COLLECTION_ID, plain.id, true);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  const showTab = (name: "All" | "Favorites") =>
    within(screen.getByRole("tablist", { name: "Show listings" })).getByRole("tab", { name });
  const rowTitles = (list: HTMLElement) => within(list).queryAllByRole("listitem").map((r) => r.textContent);
  const pin = (title: string) => screen.queryByRole("button", { name: title, pressed: false });

  it("H2: the ♥ tab shows only favorites in the list and on the map; All shows everything again", async () => {
    const user = userEvent.setup();
    const { list } = renderView([fav, plain]);
    expect(showTab("All")).toHaveAttribute("aria-selected", "true");
    expect(showTab("Favorites")).toHaveAttribute("aria-selected", "false");

    await user.click(showTab("Favorites"));
    expect(showTab("Favorites")).toHaveAttribute("aria-selected", "true");
    expect(rowTitles(list)).toEqual([expect.stringContaining("1 Loved St")]);
    expect(pin("1 Loved St")).toBeInTheDocument();
    expect(pin("2 Plain St")).not.toBeInTheDocument();

    await user.click(showTab("All"));
    expect(showTab("All")).toHaveAttribute("aria-selected", "true");
    expect(rowTitles(list)).toEqual([expect.stringContaining("1 Loved St"), expect.stringContaining("2 Plain St")]);
    expect(pin("2 Plain St")).toBeInTheDocument();
  });

  it("H2: the ♥ tab is the same filter as \"Favorites only\", and is remembered on this device", async () => {
    const user = userEvent.setup();
    const { unmount } = renderView([fav, plain]);
    await user.click(showTab("Favorites"));
    await user.click(screen.getByRole("button", { name: /^Filters/ }));
    expect(screen.getByLabelText("Favorites only")).toBeChecked();
    // Clearing the filter there brings back All.
    await user.click(screen.getByLabelText("Favorites only"));
    expect(showTab("All")).toHaveAttribute("aria-selected", "true");

    await user.click(showTab("Favorites"));
    unmount();
    const { list } = renderView([fav, plain]);
    expect(showTab("Favorites")).toHaveAttribute("aria-selected", "true");
    expect(rowTitles(list)).toEqual([expect.stringContaining("1 Loved St")]);
  });

  it("H2: with no favorites, the ♥ tab says nothing matches and offers to clear it", async () => {
    const user = userEvent.setup();
    const { list } = renderView([plain]);
    await user.click(showTab("Favorites"));
    expect(list).toHaveTextContent("No listings match.");
    await user.click(within(list).getByRole("button", { name: "Clear search and filters" }));
    expect(showTab("All")).toHaveAttribute("aria-selected", "true");
    expect(rowTitles(list)).toEqual([expect.stringContaining("2 Plain St")]);
  });

  it("a favorite's pin shows a heart; others don't", () => {
    renderView([fav, plain]);
    expect(screen.getByRole("button", { name: "1 Loved St", pressed: false })).toHaveTextContent("♥ $2k");
    expect(screen.getByRole("button", { name: "2 Plain St", pressed: false })).not.toHaveTextContent("♥");
  });
});

describe("F2: labels in the list", () => {
  it("shows a listing's labels in the collection's order", () => {
    const { row } = renderView([listing({ address: "3 Tagged St", labelIds: ["lb_nope01", "lb_tour01", "lb_gone01"] })]);
    const chips = within(row("3 Tagged St")).getByRole("list", { name: "Labels" });
    expect(within(chips).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Toured", "Pass"]);
  });
});

describe("S1/S2: search, filter and sort the list and the map", () => {
  const a = listing({ address: "10 Alpha St", price: 2000, isFavorite: true, labelIds: ["lb_appl01"], notes: "quiet street" });
  const b = listing({ address: "20 Beta St", price: 3800, values: { f_park01: "garage" } });
  const c = listing({ address: "30 Gamma St", price: 3000, labelIds: ["lb_appl01"] });
  /** The titles of the rows in the list, in order. */
  const titles = (list: HTMLElement) =>
    within(list)
      .queryAllByRole("listitem")
      .flatMap((li) => li.textContent?.match(/^\d+ \w+ St/)?.[0] ?? []);
  const pins = () => within(screen.getByTestId("fake-map")).queryAllByTestId("map-pin").map((p) => p.getAttribute("aria-label"));

  async function openFilters(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: /^Filters/ }));
    return screen.getByRole("region", { name: "Filters" });
  }

  it("search narrows both the list and the map, and says how many match", async () => {
    const user = userEvent.setup();
    const { list } = renderView([a, b, c]);
    await user.type(screen.getByRole("searchbox", { name: "Search listings" }), "garage");
    expect(titles(list)).toEqual(["20 Beta St"]);
    expect(pins()).toEqual(["20 Beta St"]);
    expect(screen.getByRole("status")).toHaveTextContent("Showing 1 of 3 listings");
  });

  it("filters by rent and by label; the map shows the same listings", async () => {
    const user = userEvent.setup();
    const { list } = renderView([a, b, c]);
    const panel = await openFilters(user);
    await user.type(within(within(panel).getByRole("group", { name: "Rent ($)" })).getByLabelText("Max"), "3500");
    expect(titles(list)).toEqual(["10 Alpha St", "30 Gamma St"]);
    await user.click(within(within(panel).getByRole("group", { name: "Labels (any)" })).getByLabelText("Applied"));
    await user.click(within(panel).getByLabelText("Favorites only"));
    expect(titles(list)).toEqual(["10 Alpha St"]);
    expect(pins()).toEqual(["10 Alpha St"]);
    expect(screen.getByRole("button", { name: /^Filters/ })).toHaveTextContent("3");
  });

  it("sorts by rent, then flips the direction", async () => {
    const user = userEvent.setup();
    const { list } = renderView([a, b, c]);
    await user.selectOptions(screen.getByLabelText("Sort by"), "Rent");
    expect(titles(list)).toEqual(["10 Alpha St", "30 Gamma St", "20 Beta St"]);
    await user.click(screen.getByRole("button", { name: "Sort direction: Low to high" }));
    expect(titles(list)).toEqual(["20 Beta St", "30 Gamma St", "10 Alpha St"]);
  });

  it("when nothing matches, says so and can clear everything", async () => {
    const user = userEvent.setup();
    const { list } = renderView([a, b, c]);
    await user.type(screen.getByRole("searchbox", { name: "Search listings" }), "penthouse");
    expect(within(list).getByText(/No listings match/)).toBeInTheDocument();
    expect(pins()).toEqual([]);
    await user.click(within(list).getByRole("button", { name: "Clear search and filters" }));
    expect(titles(list)).toHaveLength(3);
    expect(screen.getByRole("searchbox", { name: "Search listings" })).toHaveValue("");
  });

  it("remembers the search, filters and sort for the collection", async () => {
    const user = userEvent.setup();
    const first = renderView([a, b, c]);
    await user.type(screen.getByRole("searchbox", { name: "Search listings" }), "st");
    await user.selectOptions(screen.getByLabelText("Sort by"), "Rent");
    first.unmount();

    const { list } = renderView([a, b, c]);
    expect(screen.getByRole("searchbox", { name: "Search listings" })).toHaveValue("st");
    expect(titles(list)).toEqual(["10 Alpha St", "30 Gamma St", "20 Beta St"]);
  });
});
