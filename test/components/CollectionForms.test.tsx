// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  CollectionTitle,
  DeleteCollection,
  DuplicateCollection,
  NewCollectionForm,
  RenameCollectionForm,
} from "@/components/CollectionForms";
import { COLLECTION_ID } from "./fixtures";

const actions = vi.hoisted(() => ({
  createCollectionAction: vi.fn(),
  renameCollectionAction: vi.fn(),
  deleteCollectionAction: vi.fn(async () => {}),
  duplicateCollectionAction: vi.fn(),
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

describe("C1: rename a collection by double-clicking its name", () => {
  it("saves the new name on Enter and shows it as the heading", async () => {
    const user = userEvent.setup();
    actions.renameCollectionAction.mockResolvedValue({ ok: true });
    render(<CollectionTitle collectionId={COLLECTION_ID} name="Culver" />);
    await user.dblClick(screen.getByRole("heading", { name: "Culver", level: 1 }));
    const input = screen.getByRole("textbox", { name: "Collection name" });
    expect(input).toHaveValue("Culver");
    await user.clear(input);
    await user.type(input, "Culver City{Enter}");

    const [collectionId, , fd] = actions.renameCollectionAction.mock.calls[0];
    expect(collectionId).toBe(COLLECTION_ID);
    expect((fd as FormData).get("name")).toBe("Culver City");
    expect(await screen.findByRole("heading", { name: "Culver City", level: 1 })).toBeInTheDocument();
    expect(actions.renameCollectionAction).toHaveBeenCalledTimes(1);
  });

  it("saves when the field loses focus", async () => {
    const user = userEvent.setup();
    actions.renameCollectionAction.mockResolvedValue({ ok: true });
    render(<CollectionTitle collectionId={COLLECTION_ID} name="Culver" />);
    await user.dblClick(screen.getByRole("heading", { name: "Culver" }));
    const input = screen.getByRole("textbox", { name: "Collection name" });
    await user.clear(input);
    await user.type(input, "Palms");
    await user.click(document.body);
    expect((actions.renameCollectionAction.mock.calls[0][2] as FormData).get("name")).toBe("Palms");
    expect(await screen.findByRole("heading", { name: "Palms" })).toBeInTheDocument();
  });

  it("Escape keeps the old name without saving", async () => {
    const user = userEvent.setup();
    render(<CollectionTitle collectionId={COLLECTION_ID} name="Culver" />);
    await user.dblClick(screen.getByRole("heading", { name: "Culver" }));
    await user.type(screen.getByRole("textbox", { name: "Collection name" }), "Nope{Escape}");
    expect(screen.getByRole("heading", { name: "Culver" })).toBeInTheDocument();
    expect(actions.renameCollectionAction).not.toHaveBeenCalled();
  });

  it("a blank name changes nothing", async () => {
    const user = userEvent.setup();
    render(<CollectionTitle collectionId={COLLECTION_ID} name="Culver" />);
    await user.dblClick(screen.getByRole("heading", { name: "Culver" }));
    await user.clear(screen.getByRole("textbox", { name: "Collection name" }));
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Culver" })).toBeInTheDocument();
    expect(actions.renameCollectionAction).not.toHaveBeenCalled();
  });

  it("shows why a name was rejected and keeps editing", async () => {
    const user = userEvent.setup();
    actions.renameCollectionAction.mockResolvedValue({ error: "Name is too long (80 characters max)" });
    render(<CollectionTitle collectionId={COLLECTION_ID} name="Culver" />);
    await user.dblClick(screen.getByRole("heading", { name: "Culver" }));
    await user.type(screen.getByRole("textbox", { name: "Collection name" }), "x{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Name is too long");
    expect(screen.getByRole("textbox", { name: "Collection name" })).toBeInTheDocument();
  });
});

describe("C3: duplicate a collection", () => {
  it("C3: asks for a name, defaulting to \"<name> copy\", and submits it", async () => {
    const user = userEvent.setup();
    actions.duplicateCollectionAction.mockResolvedValue(undefined);
    render(<DuplicateCollection collectionId={COLLECTION_ID} name="SF search" />);
    const input = screen.getByLabelText("Name of the copy");
    expect(input).toHaveValue("SF search copy");
    await user.clear(input);
    await user.type(input, "SF backup");
    await user.click(screen.getByRole("button", { name: "Duplicate" }));
    const [collectionId, , fd] = actions.duplicateCollectionAction.mock.calls[0];
    expect(collectionId).toBe(COLLECTION_ID);
    expect((fd as FormData).get("name")).toBe("SF backup");
  });

  it("C3: shows why it failed", async () => {
    const user = userEvent.setup();
    actions.duplicateCollectionAction.mockResolvedValue({ error: "Collection not found" });
    render(<DuplicateCollection collectionId={COLLECTION_ID} name="SF search" />);
    await user.click(screen.getByRole("button", { name: "Duplicate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Collection not found");
  });
});
