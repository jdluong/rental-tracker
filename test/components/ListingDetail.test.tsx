// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ListingDetail } from "@/components/ListingDetail";
import { COLLECTION_ID, fields, labels, listing } from "./fixtures";

const actions = vi.hoisted(() => ({
  setListingUnavailableAction: vi.fn(async () => {}),
  deleteListingAction: vi.fn(async () => {}),
  removeListingFromCollectionAction: vi.fn(async () => {}),
  setListingPhotoAction: vi.fn<(...args: unknown[]) => Promise<string | undefined>>(async () => undefined),
  removeListingPhotoAction: vi.fn(async () => {}),
  setFavoriteAction: vi.fn(async () => {}),
  setListingLabelAction: vi.fn(async () => {}),
}));
// Real compression needs a real browser (canvas); a stand-in returns a fixed result.
const compressed = vi.hoisted(() => ({
  image: new Blob(["full"], { type: "image/webp" }),
  thumbnail: new Blob(["thumb"], { type: "image/webp" }),
  width: 800,
  height: 600,
}));
vi.mock("@/lib/compress-image", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/compress-image")>()),
  compressPhoto: vi.fn(async () => compressed),
}));

vi.mock("@/app/actions", () => actions);
afterEach(() => vi.restoreAllMocks());

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const full = listing({
  address: "1450 Valencia St, San Francisco, CA",
  unit: "3",
  price: 3250,
  beds: 1,
  baths: 1,
  sqft: 720,
  propertyType: "condo",
  availableDate: "2027-02-01",
  url: "https://www.zillow.com/homedetails/1",
  description: "Corner unit, south-facing.",
  notes: "Ask about the parking permit.",
  addedAt: "2026-11-29T10:00:00Z",
  values: {
    f_park01: "street",
    f_laun01: false,
    f_pets01: ["cats", "dogs"],
    f_comm01: 25,
    f_secr01: "555-0100",
    f_link01: "https://example.com/plan.pdf",
    f_dep001: 3250,
    f_tour01: "2026-12-05",
  },
});

function renderDetail(l = full, onClose = vi.fn(), onRemoved = vi.fn(), withLabels = labels) {
  render(
    <ListingDetail
      listing={l}
      fields={fields}
      labels={withLabels}
      collectionId={COLLECTION_ID}
      onClose={onClose}
      onRemoved={onRemoved}
    />,
  );
  return { panel: screen.getByRole("dialog"), onClose, onRemoved };
}

describe("V3: listing details", () => {
  it("titles the panel with the address and unit when there's no custom title", () => {
    const { panel } = renderDetail();
    expect(within(panel).getByRole("heading", { level: 2 })).toHaveTextContent("1450 Valencia St, San Francisco, CA #3");
    // The address isn't repeated underneath a title that already is the address.
    expect(within(panel).getAllByText(/1450 Valencia St/)).toHaveLength(1);
  });

  it("UI22: shows the address under a custom title, without its ZIP code and country", () => {
    const { panel } = renderDetail(
      listing({ title: "Sunny loft", address: "1650 Sawtelle Blvd, Los Angeles, CA 90025, USA", unit: "105" }),
    );
    expect(within(panel).getByRole("heading", { level: 2 })).toHaveTextContent("Sunny loft");
    expect(within(panel).getByText("1650 Sawtelle Blvd, Los Angeles, CA · Unit 105")).toBeInTheDocument();
    expect(panel).not.toHaveTextContent("90025");
    expect(panel).not.toHaveTextContent("USA");
  });

  it("UI22: the rent and size sit on their own line under the title", () => {
    const { panel } = renderDetail();
    expect(within(panel).getByText("$3,250/mo · 1 bd · 1 ba · 720 sq ft")).toBeInTheDocument();
  });

  it("UI22: the built-in facts are listed by name, like the custom fields", () => {
    const { panel } = renderDetail();
    const value = (name: string) => within(panel).getByRole("group", { name });
    expect(value("Rent")).toHaveTextContent("$3,250/mo");
    expect(value("Bedrooms")).toHaveTextContent("1");
    expect(value("Bathrooms")).toHaveTextContent("1");
    expect(value("Sq ft")).toHaveTextContent("720");
    expect(value("Type")).toHaveTextContent("Condo");
    expect(value("Available")).toHaveTextContent("Feb 1, 2027");
  });

  it("L3/L4: shows notes, description, the title as a link to the listing's page, and when it was added", () => {
    const { panel } = renderDetail();
    expect(panel).toHaveTextContent("Ask about the parking permit.");
    expect(panel).toHaveTextContent("Corner unit, south-facing.");
    // L4: the title links to the listing's page.
    const source = within(within(panel).getByRole("heading", { level: 2 })).getByRole("link", {
      name: "1450 Valencia St, San Francisco, CA #3",
    });
    expect(source).toHaveAttribute("href", "https://www.zillow.com/homedetails/1");
    expect(source).toHaveAttribute("title", "Open on zillow.com");
    // External links open in a new tab without giving that site access to this page.
    expect(source).toHaveAttribute("target", "_blank");
    expect(source.getAttribute("rel")).toContain("noopener");
    expect(panel).toHaveTextContent("Added Nov 29, 2026");
  });

  it("links to the edit form and closes on request", async () => {
    const user = userEvent.setup();
    const { panel, onClose } = renderDetail();
    expect(within(panel).getByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      `/c/${COLLECTION_ID}/l/${full.id}/edit`,
    );
    await user.click(within(panel).getByRole("button", { name: "Close details" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("V5: open the listing in Google Maps from its details", () => {
  it("a View in Google Maps button opens a Maps search for the listing's address, in a new tab", () => {
    const { panel } = renderDetail();
    const link = within(panel).getByRole("link", { name: "View in Google Maps" });
    expect(new URL(link.getAttribute("href")!).searchParams.get("query")).toBe("1450 Valencia St, San Francisco, CA");
    expect(link).toHaveAttribute("target", "_blank");
  });
});

describe("V6: Street View needs Google's map", () => {
  it("shows no Street View on the OpenStreetMap fallback (no Google key)", () => {
    const { panel } = renderDetail();
    expect(within(panel).queryByRole("region", { name: /^Street View/ })).not.toBeInTheDocument();
  });
});

describe("F1: custom field values in details", () => {
  it("formats each field type", () => {
    const { panel } = renderDetail();
    const value = (name: string) => within(within(panel).getByRole("group", { name })).getByRole("definition");
    expect(value("Parking")).toHaveTextContent("street");
    expect(value("In-unit laundry")).toHaveTextContent("No");
    expect(value("Pets")).toHaveTextContent("cats, dogs");
    expect(value("Commute (min)")).toHaveTextContent("25");
    expect(value("Deposit")).toHaveTextContent("$3,250");
    expect(value("Tour date")).toHaveTextContent("Dec 5, 2026");
    expect(within(panel).getByRole("link", { name: "example.com" })).toHaveAttribute(
      "href",
      "https://example.com/plan.pdf",
    );
  });

  it("shows a dash for fields without a value and leaves out hidden fields", () => {
    const { panel } = renderDetail(listing({ values: {} }));
    expect(within(within(panel).getByRole("group", { name: "Parking" })).getByRole("definition")).toHaveTextContent("—");
    expect(within(panel).queryByText("Landlord phone")).not.toBeInTheDocument();
  });
});

describe("L4: a listing without a link", () => {
  it("shows the title as plain text", () => {
    const { panel } = renderDetail(listing({ address: "9 Oak Ave", url: null }));
    expect(within(panel).getByRole("heading", { level: 2 })).toHaveTextContent("9 Oak Ave");
    expect(within(within(panel).getByRole("heading", { level: 2 })).queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("L6: mark a listing as no longer available", () => {
  it("marks an available listing as no longer available", async () => {
    const user = userEvent.setup();
    const l = listing({ address: "9 Oak Ave" });
    const { panel } = renderDetail(l);
    expect(panel).not.toHaveTextContent("No longer available");
    await user.click(within(panel).getByRole("button", { name: "Mark as no longer available" }));
    expect(actions.setListingUnavailableAction).toHaveBeenLastCalledWith(l.id, true);
  });

  it("shows that a listing is no longer available and can mark it available again", async () => {
    const user = userEvent.setup();
    const l = listing({ address: "4 Rented St", unavailable: true });
    const { panel } = renderDetail(l);
    expect(panel).toHaveTextContent("No longer available");
    await user.click(within(panel).getByRole("button", { name: "Mark as available again" }));
    expect(actions.setListingUnavailableAction).toHaveBeenLastCalledWith(l.id, false);
  });
});

describe("L2: delete a listing or remove it from this collection", () => {
  beforeEach(() => {
    actions.deleteListingAction.mockClear();
    actions.removeListingFromCollectionAction.mockClear();
  });

  it("UI3: Delete listing shows a trash can and the word Delete, named after the listing", () => {
    const { panel } = renderDetail(listing({ address: "9 Oak Ave" }));
    expect(within(panel).getByRole("button", { name: "Delete 9 Oak Ave" })).toHaveTextContent(/^Delete$/);
  });

  it("deletes a listing only after confirming, then reports it removed", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm");
    const l = listing({ address: "9 Oak Ave" });
    const { panel, onRemoved } = renderDetail(l);

    confirm.mockReturnValueOnce(false);
    await user.click(within(panel).getByRole("button", { name: "Delete 9 Oak Ave" }));
    expect(actions.deleteListingAction).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();

    confirm.mockReturnValueOnce(true);
    await user.click(within(panel).getByRole("button", { name: "Delete 9 Oak Ave" }));
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('Delete "9 Oak Ave"?'));
    expect(actions.deleteListingAction).toHaveBeenCalledWith(l.id);
    await vi.waitFor(() => expect(onRemoved).toHaveBeenCalledOnce());
  });

  it("offers removing from this collection only when the listing is in another collection too", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const single = renderDetail(listing({ address: "1 Only St", collectionCount: 1 }));
    expect(within(single.panel).queryByRole("button", { name: "Remove from this collection" })).not.toBeInTheDocument();
    cleanup();

    const l = listing({ address: "2 Shared St", collectionCount: 3 });
    const { panel, onRemoved } = renderDetail(l);
    await user.click(within(panel).getByRole("button", { name: "Remove from this collection" }));
    expect(window.confirm).toHaveBeenLastCalledWith(expect.stringContaining("stays in your other 2 collections"));
    expect(actions.removeListingFromCollectionAction).toHaveBeenCalledWith(COLLECTION_ID, l.id);
    expect(actions.deleteListingAction).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(onRemoved).toHaveBeenCalledOnce());
  });

  it("warns that deleting a shared listing removes it from every collection", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { panel } = renderDetail(listing({ address: "2 Shared St", collectionCount: 2 }));
    await user.click(within(panel).getByRole("button", { name: "Delete 2 Shared St" }));
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining("from all 2 collections"));
  });
});

describe("L5: the listing's photo in details", () => {
  it("shows the photo at the top, with a URL that changes when the photo does", () => {
    const l = listing({ address: "9 Oak Ave", photoVersion: "2026-11-30T10:00:00Z" });
    const { panel } = renderDetail(l);
    expect(within(panel).getByRole("img", { name: "Photo of 9 Oak Ave" })).toHaveAttribute(
      "src",
      `/photos/${l.id}?v=2026-11-30T10%3A00%3A00Z`,
    );
  });

  it("saves an uploaded photo right away", async () => {
    const user = userEvent.setup();
    const l = listing({ address: "9 Oak Ave" });
    const { panel } = renderDetail(l);
    await user.upload(within(panel).getByLabelText("Upload photo"), new File(["x"], "a.png", { type: "image/png" }));
    await vi.waitFor(() => expect(actions.setListingPhotoAction).toHaveBeenCalled());
    const [listingId, fd] = actions.setListingPhotoAction.mock.calls.at(-1)! as [string, FormData];
    expect(listingId).toBe(l.id);
    expect(await (fd.get("photo") as Blob).text()).toBe("full");
    expect(await (fd.get("photoThumbnail") as Blob).text()).toBe("thumb");
    expect([fd.get("photoWidth"), fd.get("photoHeight")]).toEqual(["800", "600"]);
  });

  it("shows why a photo couldn't be saved", async () => {
    const user = userEvent.setup();
    actions.setListingPhotoAction.mockResolvedValueOnce("Photo is too large");
    const { panel } = renderDetail(listing({ address: "9 Oak Ave" }));
    await user.upload(within(panel).getByLabelText("Upload photo"), new File(["x"], "a.png", { type: "image/png" }));
    expect(await within(panel).findByRole("alert")).toHaveTextContent("Photo is too large");
  });

  it("removes the photo", async () => {
    const user = userEvent.setup();
    const l = listing({ address: "9 Oak Ave", photoVersion: "v1" });
    const { panel } = renderDetail(l);
    await user.click(within(panel).getByRole("button", { name: "Remove photo" }));
    await vi.waitFor(() => expect(actions.removeListingPhotoAction).toHaveBeenCalledWith(l.id));
  });
});

describe("H1/H2: favorite from the details", () => {
  it("shows an empty heart and favorites the listing in this collection", async () => {
    const user = userEvent.setup();
    const l = listing({ address: "5 Heart St" });
    renderDetail(l);
    const heart = screen.getByRole("button", { name: "Favorite 5 Heart St" });
    expect(heart).toHaveAttribute("aria-pressed", "false");
    expect(heart).toHaveTextContent("♡");
    await user.click(heart);
    expect(actions.setFavoriteAction).toHaveBeenCalledWith(COLLECTION_ID, l.id, true);
  });

  it("shows a filled heart for a favorite, and un-favorites it", async () => {
    const user = userEvent.setup();
    const l = listing({ address: "6 Heart St", isFavorite: true });
    renderDetail(l);
    const heart = screen.getByRole("button", { name: "Favorite 6 Heart St" });
    expect(heart).toHaveAttribute("aria-pressed", "true");
    expect(heart).toHaveTextContent("♥");
    await user.click(heart);
    expect(actions.setFavoriteAction).toHaveBeenCalledWith(COLLECTION_ID, l.id, false);
  });
});

describe("F2: labels in the details", () => {
  it("shows every label as a toggle, pressed for the listing's labels", () => {
    renderDetail(listing({ labelIds: ["lb_appl01"] }));
    const group = screen.getByRole("group", { name: "Labels" });
    expect(within(group).getAllByRole("button").map((b) => [b.textContent?.replace(/^[✓+] /, ""), b.getAttribute("aria-pressed")])).toEqual([
      ["Toured", "false"],
      ["Applied", "true"],
      ["Pass", "false"],
    ]);
  });

  it("puts a label on, or takes one off, with one tap", async () => {
    const user = userEvent.setup();
    const l = listing({ labelIds: ["lb_appl01"] });
    renderDetail(l);
    const group = screen.getByRole("group", { name: "Labels" });
    await user.click(within(group).getByRole("button", { name: "Toured" }));
    expect(actions.setListingLabelAction).toHaveBeenLastCalledWith(COLLECTION_ID, l.id, "lb_tour01", true);
    await user.click(within(group).getByRole("button", { name: "Applied" }));
    expect(actions.setListingLabelAction).toHaveBeenLastCalledWith(COLLECTION_ID, l.id, "lb_appl01", false);
  });

  it("points to settings when the collection has no labels yet", () => {
    renderDetail(listing(), vi.fn(), vi.fn(), []);
    expect(screen.queryByRole("group", { name: "Labels" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create labels" })).toHaveAttribute("href", `/c/${COLLECTION_ID}/settings`);
  });
});
