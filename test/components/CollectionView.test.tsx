// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CollectionView } from "@/components/CollectionView";
import { COLLECTION_ID, fields, labels, listing } from "./fixtures";

const actions = vi.hoisted(() => ({
  setListingUnavailableAction: vi.fn(async () => {}),
  deleteListingAction: vi.fn(async () => {}),
  removeListingFromCollectionAction: vi.fn(async () => {}),
  setFavoriteAction: vi.fn(async () => {}),
  setListingLabelAction: vi.fn(async () => {}),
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
    await user.click(screen.getByRole("button", { name: "Delete listing" }));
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
