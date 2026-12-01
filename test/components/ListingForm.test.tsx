// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ListingForm } from "@/components/ListingForm";
import { COLLECTION_ID, fields, labels, listing } from "./fixtures";

const { saveListingAction } = vi.hoisted(() => ({
  saveListingAction: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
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

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const { searchAddressAction } = vi.hoisted(() => ({ searchAddressAction: vi.fn() }));
vi.mock("@/app/actions", () => ({ saveListingAction, searchAddressAction }));
vi.mock("@/components/map", async () => ({
  LocationPicker: (await import("./fixtures")).FakeLocationPicker,
}));

beforeEach(() => {
  saveListingAction.mockReset();
  searchAddressAction.mockReset().mockResolvedValue([]);
});

/** The FormData the form submitted on its last save. */
function submitted(): FormData {
  const call = saveListingAction.mock.calls.at(-1)!;
  return call[3] as FormData;
}

describe("L1: add a listing by hand", () => {
  it("has the built-in fields and one input per custom field, matching its type", () => {
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} />);
    for (const name of [/^Address/, "Unit", "Title", "Rent / month ($)", "Bedrooms", "Bathrooms", "Sq ft", "Type", "Available", "Link", "Description", "Notes"])
      expect(screen.getByLabelText(name)).toBeInTheDocument();

    expect(within(screen.getByLabelText("Parking")).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "—",
      "none",
      "street",
      "garage",
    ]);
    expect(within(screen.getByLabelText("In-unit laundry")).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "—",
      "Yes",
      "No",
    ]);
    const pets = screen.getByRole("group", { name: "Pets" });
    expect(within(pets).getAllByRole("checkbox").map((c) => c.getAttribute("value"))).toEqual(["cats", "dogs"]);
    expect(screen.getByLabelText("Tour date")).toHaveAttribute("type", "date");
    expect(screen.getByLabelText(/Landlord phone/)).toHaveAccessibleName(/hidden/);
  });

  it("submits the address, the map pin, built-in facts and field values", async () => {
    const user = userEvent.setup();
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} />);
    await user.type(screen.getByLabelText(/^Address/), "123 Main St");
    await user.click(screen.getByRole("button", { name: "Tap the map" }));
    expect(screen.getByText(/Pin placed/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Rent / month ($)"), "2400");
    await user.selectOptions(screen.getByLabelText("Parking"), "garage");
    await user.selectOptions(screen.getByLabelText("In-unit laundry"), "yes");
    await user.click(screen.getByRole("checkbox", { name: "cats" }));
    await user.type(screen.getByLabelText("Notes"), "Great light");
    await user.click(screen.getByRole("button", { name: "Add listing" }));

    expect(saveListingAction).toHaveBeenCalledOnce();
    const [collectionId, listingId] = saveListingAction.mock.calls[0];
    expect(collectionId).toBe(COLLECTION_ID);
    expect(listingId).toBeNull();
    const fd = submitted();
    expect(fd.get("address")).toBe("123 Main St");
    expect([fd.get("lat"), fd.get("lng")]).toEqual(["37.75", "-122.42"]);
    expect(fd.get("price")).toBe("2400");
    expect(fd.get("field:f_park01")).toBe("garage");
    expect(fd.get("field:f_laun01")).toBe("yes");
    expect(fd.getAll("field:f_pets01")).toEqual(["cats"]);
    expect(fd.get("notes")).toBe("Great light");
  });

  it("picking a suggested address places the pin there", async () => {
    const user = userEvent.setup();
    searchAddressAction.mockResolvedValue([{ label: "123 Main St, Oakland, CA", lat: 37.8, lng: -122.27 }]);
    render(<ListingForm collectionId={COLLECTION_ID} fields={[]} listing={null} />);
    await user.type(screen.getByLabelText(/^Address/), "123 Main");
    await user.click(await screen.findByRole("option", { name: "123 Main St, Oakland, CA" }, { timeout: 3000 }));

    expect(screen.getByText("Pin at 37.8,-122.27")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add listing" }));
    expect(submitted().get("address")).toBe("123 Main St, Oakland, CA");
    expect([submitted().get("lat"), submitted().get("lng")]).toEqual(["37.8", "-122.27"]);
  });

  it("can save without a map pin", async () => {
    const user = userEvent.setup();
    render(<ListingForm collectionId={COLLECTION_ID} fields={[]} listing={null} />);
    await user.type(screen.getByLabelText(/^Address/), "77 Elm St");
    await user.click(screen.getByRole("button", { name: "Add listing" }));
    expect([submitted().get("lat"), submitted().get("lng")]).toEqual(["", ""]);
  });

  it("shows every error from a failed save and keeps what was typed", async () => {
    const user = userEvent.setup();
    saveListingAction.mockResolvedValueOnce({
      errors: ["Address is required", "Price must be a whole number from 0 to 10,000,000"],
      raw: { address: "", price: "abc", beds: "2", "field:f_park01": "garage", "field:f_pets01": ["dogs"] },
    });
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} />);
    await user.click(screen.getByRole("button", { name: "Add listing" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Address is required");
    expect(alert).toHaveTextContent("Price must be a whole number");
    expect(screen.getByLabelText("Rent / month ($)")).toHaveValue("abc");
    expect(screen.getByLabelText("Bedrooms")).toHaveValue("2");
    expect(screen.getByLabelText("Parking")).toHaveValue("garage");
    expect(screen.getByRole("checkbox", { name: "dogs" })).toBeChecked();
  });
});

describe("L2: edit a listing", () => {
  const existing = listing({
    title: "Sunny loft",
    address: "1 Main St",
    unit: "4",
    price: 3000,
    availableDate: "2027-01-15",
    url: "https://example.com/a",
    notes: "Ask about parking",
    values: { f_park01: "street", f_laun01: true, f_pets01: ["dogs"], f_comm01: 25 },
  });

  it("starts from the listing's current values, including its pin", () => {
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={existing} />);
    expect(screen.getByLabelText(/^Address/)).toHaveValue("1 Main St");
    expect(screen.getByLabelText("Title")).toHaveValue("Sunny loft");
    expect(screen.getByLabelText("Rent / month ($)")).toHaveValue("3000");
    expect(screen.getByLabelText("Available")).toHaveValue("2027-01-15");
    expect(screen.getByLabelText("Link")).toHaveValue("https://example.com/a");
    expect(screen.getByLabelText("Parking")).toHaveValue("street");
    expect(screen.getByLabelText("In-unit laundry")).toHaveValue("yes");
    expect(screen.getByRole("checkbox", { name: "dogs" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "cats" })).not.toBeChecked();
    expect(screen.getByLabelText("Commute (min)")).toHaveValue("25");
    expect(screen.getByLabelText("Notes")).toHaveValue("Ask about parking");
    expect(screen.getByText(/Pin placed/)).toBeInTheDocument();
  });

  it("saves changes to this listing and cancels back to it", async () => {
    const user = userEvent.setup();
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={existing} />);
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      `/c/${COLLECTION_ID}?listing=${existing.id}`,
    );
    const price = screen.getByLabelText("Rent / month ($)");
    await user.clear(price);
    await user.type(price, "2850");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(saveListingAction.mock.calls[0][1]).toBe(existing.id);
    expect(submitted().get("price")).toBe("2850");
    expect(submitted().get("field:f_park01")).toBe("street");
  });
});

describe("F1: fields in the listing form", () => {
  it("points to collection settings when the collection has no fields yet", () => {
    render(<ListingForm collectionId={COLLECTION_ID} fields={[]} listing={null} />);
    expect(screen.getByText(/No custom fields yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "collection settings" })).toHaveAttribute(
      "href",
      `/c/${COLLECTION_ID}/settings`,
    );
  });
});

describe("L5: photo in the listing form", () => {
  it("adds a pasted or uploaded photo to the new listing when it's saved, with a preview first", async () => {
    const user = userEvent.setup();
    render(<ListingForm collectionId={COLLECTION_ID} fields={[]} listing={null} />);
    await user.type(screen.getByLabelText(/^Address/), "123 Main St");
    await user.upload(screen.getByLabelText("Upload photo"), new File(["x"], "a.png", { type: "image/png" }));
    expect(await screen.findByRole("img", { name: "Photo of the new listing" })).toHaveAttribute("src", expect.stringMatching(/^blob:/));
    expect(saveListingAction).not.toHaveBeenCalled(); // nothing is saved until the form is

    await user.click(screen.getByRole("button", { name: "Add listing" }));
    const fd = submitted();
    expect(await (fd.get("photo") as Blob).text()).toBe("full");
    expect(await (fd.get("photoThumbnail") as Blob).text()).toBe("thumb");
    expect(fd.get("removePhoto")).toBeNull();
  });

  it("can remove a listing's current photo when saving changes", async () => {
    const user = userEvent.setup();
    const existing = listing({ address: "9 Oak Ave", photoVersion: "v1" });
    render(<ListingForm collectionId={COLLECTION_ID} fields={[]} listing={existing} />);
    expect(screen.getByRole("img", { name: "Photo of 9 Oak Ave" })).toHaveAttribute("src", `/photos/${existing.id}?v=v1`);
    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(submitted().get("removePhoto")).toBe("1");
    expect(submitted().get("photo")).toBeNull();
  });

  it("sends no photo changes when the photo wasn't touched", async () => {
    const user = userEvent.setup();
    render(<ListingForm collectionId={COLLECTION_ID} fields={[]} listing={listing({ photoVersion: "v1" })} />);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(submitted().get("photo")).toBeNull();
    expect(submitted().get("removePhoto")).toBeNull();
  });
});

describe("F2: labels in the listing form", () => {
  it("checks the listing's labels and submits the ones checked", async () => {
    const user = userEvent.setup();
    const l = listing({ address: "4 Form St", labelIds: ["lb_tour01"] });
    render(<ListingForm collectionId={COLLECTION_ID} fields={[]} labels={labels} listing={l} />);
    const group = screen.getByRole("group", { name: "Labels" });
    expect(within(group).getByRole("checkbox", { name: "Toured" })).toBeChecked();
    expect(within(group).getByRole("checkbox", { name: "Applied" })).not.toBeChecked();

    await user.click(within(group).getByRole("checkbox", { name: "Toured" }));
    await user.click(within(group).getByRole("checkbox", { name: "Applied" }));
    await user.click(within(group).getByRole("checkbox", { name: "Pass" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(submitted().getAll("label")).toEqual(["lb_appl01", "lb_nope01"]);
  });

  it("has no labels section when the collection has none", () => {
    render(<ListingForm collectionId={COLLECTION_ID} fields={[]} listing={null} />);
    expect(screen.queryByRole("group", { name: "Labels" })).not.toBeInTheDocument();
  });
});
