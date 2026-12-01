// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DeleteCollection, NewCollectionForm, RenameCollectionForm } from "@/components/CollectionForms";
import { COLLECTION_ID } from "./fixtures";

const actions = vi.hoisted(() => ({
  createCollectionAction: vi.fn(),
  renameCollectionAction: vi.fn(),
  deleteCollectionAction: vi.fn(async () => {}),
}));
vi.mock("@/app/actions", () => actions);
afterEach(() => vi.restoreAllMocks());

beforeEach(() => {
  actions.createCollectionAction.mockReset();
  actions.renameCollectionAction.mockReset();
  actions.deleteCollectionAction.mockClear();
});

describe("C1: create a collection", () => {
  it("submits the name", async () => {
    const user = userEvent.setup();
    actions.createCollectionAction.mockResolvedValue(undefined);
    render(<NewCollectionForm />);
    await user.type(screen.getByLabelText("New collection"), "SF search");
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect((actions.createCollectionAction.mock.calls[0][1] as FormData).get("name")).toBe("SF search");
  });

  it("shows why a name was rejected", async () => {
    const user = userEvent.setup();
    actions.createCollectionAction.mockResolvedValue({ error: "Name is required" });
    render(<NewCollectionForm />);
    // The browser's own required-field check is bypassed to reach the server's validation.
    screen.getByLabelText("New collection").removeAttribute("required");
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Name is required");
  });
});

describe("C1: rename a collection", () => {
  it("starts from the current name and confirms the save", async () => {
    const user = userEvent.setup();
    actions.renameCollectionAction.mockResolvedValue({ ok: true });
    render(<RenameCollectionForm collectionId={COLLECTION_ID} name="SF search" />);
    const input = screen.getByLabelText("Collection name");
    expect(input).toHaveValue("SF search");
    await user.clear(input);
    await user.type(input, "SF 2027");
    await user.click(screen.getByRole("button", { name: "Rename" }));

    const [collectionId, , fd] = actions.renameCollectionAction.mock.calls[0];
    expect(collectionId).toBe(COLLECTION_ID);
    expect((fd as FormData).get("name")).toBe("SF 2027");
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
  });
});

describe("C1: delete a collection", () => {
  it("deletes only after a confirm that says how many listings go with it", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<DeleteCollection collectionId={COLLECTION_ID} name="SF search" listingCount={3} />);
    expect(screen.getByText(/Its 3 listings/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete SF search" }));
    expect(actions.deleteCollectionAction).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Delete SF search" }));
    expect(confirm).toHaveBeenLastCalledWith(expect.stringMatching(/^Delete "SF search"\? Its 3 listings/));
    expect(actions.deleteCollectionAction).toHaveBeenCalledWith(COLLECTION_ID);
  });

  it("UI3: shows a trash can and the word Delete, named after the collection", () => {
    render(<DeleteCollection collectionId={COLLECTION_ID} name="SF search" listingCount={3} />);
    expect(screen.getByRole("button", { name: "Delete SF search" })).toHaveTextContent(/^Delete$/);
  });

  it("says so when there are no listings to lose", () => {
    render(<DeleteCollection collectionId={COLLECTION_ID} name="Empty" listingCount={0} />);
    expect(screen.getByText("It has no listings.")).toBeInTheDocument();
  });
});
