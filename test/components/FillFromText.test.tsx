// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ListingForm } from "@/components/ListingForm";
import { COLLECTION_ID, fields, listing } from "./fixtures";

const { saveListingAction, searchAddressAction, fillFromTextAction } = vi.hoisted(() => ({
  saveListingAction: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  searchAddressAction: vi.fn(),
  fillFromTextAction: vi.fn(),
}));
vi.mock("@/app/actions", () => ({ saveListingAction, searchAddressAction, fillFromTextAction }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/map", async () => ({
  LocationPicker: (await import("./fixtures")).FakeLocationPicker,
}));

beforeEach(() => {
  saveListingAction.mockReset();
  searchAddressAction.mockReset().mockResolvedValue([]);
  fillFromTextAction.mockReset();
});

const PASTED = "Sunny 2 bed by the lake. $2,450/mo. Garage parking, cats OK.";

/** What a model call found, as the server action returns it (already checked against the fields). */
const FOUND = {
  address: "500 Oak St, Oakland, CA",
  price: "2450",
  beds: "2",
  "field:f_park01": "garage",
  "field:f_pets01": ["cats"],
  description: "Sunny 2 bed by the lake.",
};

async function fillFromText(user: ReturnType<typeof userEvent.setup>, text = PASTED) {
  await user.click(screen.getByRole("button", { name: "Fill from text" }));
  await user.click(screen.getByLabelText("Listing text"));
  await user.paste(text);
  await user.click(screen.getByRole("button", { name: "Fill" }));
}

describe("X1: fill a listing from pasted text", () => {
  it("is disabled with a short explanation when the server has no Anthropic key", () => {
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} />);
    const button = screen.getByRole("button", { name: "Fill from text" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(/ANTHROPIC_API_KEY/);
  });

  it("fills empty fields, marks them From text, and saves nothing until Save", async () => {
    const user = userEvent.setup();
    fillFromTextAction.mockResolvedValue({ ok: true, values: FOUND });
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} canFillFromText />);
    // Typed before filling: the text's price must not replace it.
    await user.type(screen.getByLabelText("Rent / month ($)"), "2300");
    await fillFromText(user);

    expect(fillFromTextAction).toHaveBeenCalledExactlyOnceWith(COLLECTION_ID, PASTED);
    expect(await screen.findByRole("status")).toHaveTextContent("Filled 5 fields from the text");
    expect(screen.getByLabelText("Rent / month ($)")).toHaveValue("2300");
    expect(screen.getByLabelText("Rent / month ($)")).not.toHaveAccessibleDescription("From text");
    expect(screen.getByLabelText("Bedrooms")).toHaveValue("2");
    expect(screen.getByLabelText("Bedrooms")).toHaveAccessibleDescription("From text");
    expect(screen.getByLabelText("Parking")).toHaveValue("garage");
    expect(screen.getByLabelText("Parking")).toHaveAccessibleDescription("From text");
    expect(screen.getByRole("checkbox", { name: "cats" })).toBeChecked();
    expect(screen.getByRole("group", { name: "Pets" })).toHaveAccessibleDescription("From text");
    // A field the text didn't mention stays as it was, unmarked.
    expect(screen.getByLabelText("In-unit laundry")).toHaveValue("");
    expect(screen.getByLabelText("In-unit laundry")).not.toHaveAccessibleDescription("From text");
    // The description was empty, so it gets the listing's description the model found.
    expect(screen.getByLabelText("Description")).toHaveValue("Sunny 2 bed by the lake.");
    expect(screen.getByLabelText("Description")).toHaveAccessibleDescription("From text");
    expect(saveListingAction).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Add listing" }));
    const fd = saveListingAction.mock.calls[0][3] as FormData;
    expect(fd.get("price")).toBe("2300");
    expect(fd.get("beds")).toBe("2");
    expect(fd.get("field:f_park01")).toBe("garage");
    expect(fd.getAll("field:f_pets01")).toEqual(["cats"]);
    expect(fd.get("description")).toBe("Sunny 2 bed by the lake.");
  });

  it("puts the address in the search box with its suggestions open; picking one places the pin", async () => {
    const user = userEvent.setup();
    fillFromTextAction.mockResolvedValue({ ok: true, values: FOUND });
    searchAddressAction.mockResolvedValue([{ label: "500 Oak St, Oakland, CA 94607", lat: 37.8, lng: -122.27 }]);
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} canFillFromText />);
    await fillFromText(user);

    const address = screen.getByRole("combobox", { name: /^Address/ });
    expect(address).toHaveValue("500 Oak St, Oakland, CA");
    expect(address).toHaveAccessibleDescription("From text");
    expect(screen.getByText(/Pick an address from the suggestions/)).toBeInTheDocument();
    await user.click(await screen.findByRole("option", { name: "500 Oak St, Oakland, CA 94607" }, { timeout: 3000 }));
    expect(screen.getByText("Pin at 37.8,-122.27")).toBeInTheDocument();
    expect(address).not.toHaveAccessibleDescription("From text");
  });

  it("never overwrites an existing listing's values when editing", async () => {
    const user = userEvent.setup();
    fillFromTextAction.mockResolvedValue({ ok: true, values: { ...FOUND, sqft: "900" } });
    const existing = listing({ address: "9 Pine St", price: 2600, beds: 3, sqft: null, description: "Mine", values: {} });
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={existing} canFillFromText />);
    await fillFromText(user);

    expect(await screen.findByRole("status")).toHaveTextContent("Filled 3 fields");
    expect(screen.getByRole("combobox", { name: /^Address/ })).toHaveValue("9 Pine St");
    expect(screen.getByLabelText("Rent / month ($)")).toHaveValue("2600");
    expect(screen.getByLabelText("Bedrooms")).toHaveValue("3");
    expect(screen.getByLabelText("Description")).toHaveValue("Mine");
    expect(screen.getByLabelText("Sq ft")).toHaveValue("900");
    expect(screen.getByLabelText("Parking")).toHaveValue("garage");
  });

  it("drops the From text mark once the field is edited", async () => {
    const user = userEvent.setup();
    fillFromTextAction.mockResolvedValue({ ok: true, values: FOUND });
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} canFillFromText />);
    await fillFromText(user);

    const beds = await screen.findByLabelText("Bedrooms");
    await user.type(beds, "5");
    expect(beds).toHaveValue("25");
    expect(beds).not.toHaveAccessibleDescription("From text");
    await user.selectOptions(screen.getByLabelText("Parking"), "street");
    expect(screen.getByLabelText("Parking")).not.toHaveAccessibleDescription("From text");
    // Untouched fields keep their mark.
    expect(screen.getByLabelText("Description")).toHaveAccessibleDescription("From text");
  });

  it("shows the error and leaves the form unchanged when the call fails", async () => {
    const user = userEvent.setup();
    fillFromTextAction.mockResolvedValue({ ok: false, error: "The model couldn't be reached. Try again." });
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} canFillFromText />);
    await fillFromText(user);

    expect(await screen.findByRole("alert")).toHaveTextContent("The model couldn't be reached");
    expect(screen.getByLabelText("Bedrooms")).toHaveValue("");
    expect(screen.getByLabelText("Description")).toHaveValue("");
    // The pasted text is still there to try again.
    expect(screen.getByLabelText("Listing text")).toHaveValue(PASTED);
  });

  it("X1/X4: sends at most 60,000 characters and says when the text was cut", async () => {
    const user = userEvent.setup();
    fillFromTextAction.mockResolvedValue({ ok: true, values: { beds: "2" } });
    render(<ListingForm collectionId={COLLECTION_ID} fields={[]} listing={null} canFillFromText />);
    await user.click(screen.getByRole("button", { name: "Fill from text" }));
    await user.click(screen.getByLabelText("Listing text"));
    await user.paste("x".repeat(60_000) + "TAIL");
    await user.click(screen.getByRole("button", { name: "Fill" }));

    const sent = fillFromTextAction.mock.calls[0][1] as string;
    expect(sent).toHaveLength(60_000);
    expect(sent).not.toContain("TAIL");
    expect(await screen.findByRole("status")).toHaveTextContent(
      "The text was cut at 60,000 characters; the rest wasn't read.",
    );
  });

  it("X1/X4: says nothing about cutting when the whole text was read", async () => {
    const user = userEvent.setup();
    fillFromTextAction.mockResolvedValue({ ok: true, values: { beds: "2" } });
    render(<ListingForm collectionId={COLLECTION_ID} fields={[]} listing={null} canFillFromText />);
    await fillFromText(user, "x".repeat(59_000) + " 2 bed");

    expect(fillFromTextAction.mock.calls[0][1]).toHaveLength(59_006);
    expect(await screen.findByRole("status")).toHaveTextContent("Filled 1 field from the text");
    expect(screen.getByRole("status")).not.toHaveTextContent("cut");
    // The model found no description, so the pasted page doesn't become one.
    expect(screen.getByLabelText("Description")).toHaveValue("");
  });
});

describe("X4: Paste & fill", () => {
  afterEach(() => vi.restoreAllMocks());

  it("fills from the clipboard in one tap", async () => {
    const user = userEvent.setup();
    await navigator.clipboard.writeText(PASTED);
    fillFromTextAction.mockResolvedValue({ ok: true, values: FOUND });
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} canFillFromText />);
    await user.click(screen.getByRole("button", { name: "Paste & fill" }));

    expect(fillFromTextAction).toHaveBeenCalledExactlyOnceWith(COLLECTION_ID, PASTED);
    expect(await screen.findByRole("status")).toHaveTextContent("Filled 6 fields from the text");
    expect(screen.getByLabelText("Bedrooms")).toHaveValue("2");
    expect(screen.getByLabelText("Bedrooms")).toHaveAccessibleDescription("From text");
    expect(screen.getByLabelText("Parking")).toHaveValue("garage");
    expect(screen.queryByLabelText("Listing text")).not.toBeInTheDocument();
    expect(saveListingAction).not.toHaveBeenCalled();
  });

  it("opens the text box, focused, when clipboard access is denied", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "readText").mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} canFillFromText />);
    await user.click(screen.getByRole("button", { name: "Paste & fill" }));

    const box = await screen.findByLabelText("Listing text");
    expect(box).toHaveFocus();
    expect(box).toHaveAccessibleDescription(/Couldn't read the clipboard. Paste the listing's text here./);
    expect(fillFromTextAction).not.toHaveBeenCalled();

    // Pasting by hand then fills as usual.
    fillFromTextAction.mockResolvedValue({ ok: true, values: FOUND });
    await user.paste(PASTED);
    await user.click(screen.getByRole("button", { name: "Fill" }));
    expect(fillFromTextAction).toHaveBeenCalledExactlyOnceWith(COLLECTION_ID, PASTED);
    expect(await screen.findByRole("status")).toHaveTextContent("Filled 6 fields");
  });

  it("opens the text box, focused, when the clipboard is empty", async () => {
    const user = userEvent.setup();
    await navigator.clipboard.writeText("   ");
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} canFillFromText />);
    await user.click(screen.getByRole("button", { name: "Paste & fill" }));

    expect(await screen.findByLabelText("Listing text")).toHaveFocus();
    expect(screen.getByText("Couldn't read the clipboard. Paste the listing's text here.")).toBeInTheDocument();
    expect(fillFromTextAction).not.toHaveBeenCalled();
  });

  it("keeps the clipboard text in the box with the error when the fill fails", async () => {
    const user = userEvent.setup();
    await navigator.clipboard.writeText(PASTED);
    fillFromTextAction.mockResolvedValue({ ok: false, error: "The model couldn't be reached. Try again." });
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} canFillFromText />);
    await user.click(screen.getByRole("button", { name: "Paste & fill" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The model couldn't be reached");
    expect(screen.getByLabelText("Listing text")).toHaveValue(PASTED);
    expect(screen.getByLabelText("Bedrooms")).toHaveValue("");
  });

  it("is disabled with the same explanation when the server has no Anthropic key", () => {
    render(<ListingForm collectionId={COLLECTION_ID} fields={fields} listing={null} />);
    const button = screen.getByRole("button", { name: "Paste & fill" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(/ANTHROPIC_API_KEY/);
  });
});
