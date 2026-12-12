// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CopyListing } from "@/components/CopyListing";
import { COLLECTION_ID } from "./fixtures";

const actions = vi.hoisted(() => ({ copyListingAction: vi.fn() }));
vi.mock("@/app/actions", () => actions);

const LISTING_ID = "00000000-0000-4000-8000-000000000001";
const LA = "22222222-2222-4222-8222-222222222222";
const NYC = "33333333-3333-4333-8333-333333333333";
const others = [
  { id: LA, name: "LA search" },
  { id: NYC, name: "NYC search" },
];

beforeEach(() => actions.copyListingAction.mockReset());

function renderCopy(collections = others) {
  const onDone = vi.fn();
  render(
    <CopyListing collectionId={COLLECTION_ID} listingId={LISTING_ID} title="12 Oak St" collections={collections} onDone={onDone} />,
  );
  return onDone;
}

describe("C4: copy or move a listing to another collection", () => {
  it("C4: copies to the picked collection and reports where it went", async () => {
    const user = userEvent.setup();
    actions.copyListingAction.mockResolvedValue({ ok: true, collectionId: NYC, collectionName: "NYC search", listingId: "new-id" });
    const onDone = renderCopy();
    await user.click(screen.getByRole("button", { name: "Copy to…" }));
    const form = screen.getByRole("form", { name: "Copy to another collection" });
    await user.selectOptions(within(form).getByLabelText("Collection"), "NYC search");
    await user.click(within(form).getByRole("button", { name: "Copy" }));

    expect(actions.copyListingAction).toHaveBeenCalledWith({
      fromCollectionId: COLLECTION_ID,
      listingId: LISTING_ID,
      to: { collectionId: NYC },
      move: false,
      allowDuplicate: false,
    });
    expect(onDone).toHaveBeenCalledWith({
      verb: "Copied",
      title: "12 Oak St",
      collectionId: NYC,
      collectionName: "NYC search",
      listingId: "new-id",
    });
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  it("C4: warns about a listing the target already has, and copies only once confirmed", async () => {
    const user = userEvent.setup();
    actions.copyListingAction.mockResolvedValueOnce({ duplicate: { title: "12 Oak Street", reason: "address" } });
    actions.copyListingAction.mockResolvedValueOnce({ ok: true, collectionId: LA, collectionName: "LA search", listingId: "n" });
    const onDone = renderCopy();
    await user.click(screen.getByRole("button", { name: "Copy to…" }));
    await user.click(screen.getByRole("button", { name: "Copy" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "LA search already has 12 Oak Street, at the same address and unit. Copy it anyway?",
    );
    expect(onDone).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Copy anyway" }));
    expect(actions.copyListingAction).toHaveBeenLastCalledWith(expect.objectContaining({ allowDuplicate: true }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("C4: picking another collection after a warning asks again", async () => {
    const user = userEvent.setup();
    actions.copyListingAction.mockResolvedValue({ duplicate: { title: "12 Oak St", reason: "url" } });
    renderCopy();
    await user.click(screen.getByRole("button", { name: "Copy to…" }));
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("with the same link");
    await user.selectOptions(screen.getByLabelText("Collection"), "NYC search");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
  });

  it("C4: moves into a collection created from the picker", async () => {
    const user = userEvent.setup();
    actions.copyListingAction.mockResolvedValue({ ok: true, collectionId: "c-new", collectionName: "Oakland", listingId: "n" });
    const onDone = renderCopy();
    await user.click(screen.getByRole("button", { name: "Move to…" }));
    const form = screen.getByRole("form", { name: "Move to another collection" });
    await user.selectOptions(within(form).getByLabelText("Collection"), "New collection…");
    await user.type(within(form).getByLabelText("New collection name"), "Oakland");
    await user.click(within(form).getByRole("button", { name: "Move" }));

    expect(actions.copyListingAction).toHaveBeenCalledWith(
      expect.objectContaining({ to: { newCollectionName: "Oakland" }, move: true }),
    );
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ verb: "Moved", collectionName: "Oakland" }));
  });

  it("C4: with no other collection, offers a new one", async () => {
    const user = userEvent.setup();
    renderCopy([]);
    await user.click(screen.getByRole("button", { name: "Copy to…" }));
    expect(screen.getByLabelText("Collection")).toHaveDisplayValue("New collection…");
    expect(screen.getByLabelText("New collection name")).toBeRequired();
  });

  it("C4: shows an error and stays open", async () => {
    const user = userEvent.setup();
    actions.copyListingAction.mockResolvedValue({ error: "Collection not found" });
    const onDone = renderCopy();
    await user.click(screen.getByRole("button", { name: "Copy to…" }));
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Collection not found");
    expect(onDone).not.toHaveBeenCalled();
  });
});
