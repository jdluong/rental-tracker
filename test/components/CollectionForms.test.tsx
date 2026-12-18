// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CollectionTitle, NewCollectionForm } from "@/components/CollectionForms";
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
  actions.duplicateCollectionAction.mockReset();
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

const menuButton = () => screen.getByRole("button", { name: "SF search: more actions" });

describe("C1/C3: the ⋯ menu beside the collection's name", () => {
  it("UI23: opens a menu of Rename, Duplicate… and Delete…, and closes on Escape", async () => {
    const user = userEvent.setup();
    render(<CollectionTitle collectionId={COLLECTION_ID} name="SF search" listingCount={3} />);
    expect(menuButton()).toHaveAttribute("aria-expanded", "false");
    await user.click(menuButton());
    expect(menuButton()).toHaveAttribute("aria-expanded", "true");
    const items = within(screen.getByRole("menu", { name: "SF search actions" })).getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["Rename", "Duplicate…", "Delete…"]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("UI23: closes when you press outside it", async () => {
    const user = userEvent.setup();
    render(
      <>
        <CollectionTitle collectionId={COLLECTION_ID} name="SF search" />
        <p>Elsewhere</p>
      </>,
    );
    await user.click(menuButton());
    await user.click(screen.getByText("Elsewhere"));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("C1: Rename puts the name into edit mode, like double-clicking it", async () => {
    const user = userEvent.setup();
    actions.renameCollectionAction.mockResolvedValue({ ok: true });
    render(<CollectionTitle collectionId={COLLECTION_ID} name="SF search" />);
    await user.click(menuButton());
    await user.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByRole("textbox", { name: "Collection name" });
    expect(input).toHaveValue("SF search");
    await user.clear(input);
    await user.type(input, "SF 2027{Enter}");
    const [collectionId, , fd] = actions.renameCollectionAction.mock.calls[0];
    expect(collectionId).toBe(COLLECTION_ID);
    expect((fd as FormData).get("name")).toBe("SF 2027");
    expect(await screen.findByRole("heading", { name: "SF 2027", level: 1 })).toBeInTheDocument();
  });

  it("C1: Delete… deletes only after a confirm that says how many listings go with it", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<CollectionTitle collectionId={COLLECTION_ID} name="SF search" listingCount={3} />);
    await user.click(menuButton());
    await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
    expect(confirm).toHaveBeenLastCalledWith(expect.stringMatching(/^Delete "SF search"\? Its 3 listings/));
    expect(actions.deleteCollectionAction).not.toHaveBeenCalled();
    await user.click(menuButton());
    await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
    expect(actions.deleteCollectionAction).toHaveBeenCalledWith(COLLECTION_ID);
  });

  it("C1: Delete… says so when there are no listings to lose", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<CollectionTitle collectionId={COLLECTION_ID} name="SF search" listingCount={0} />);
    await user.click(menuButton());
    await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("It has no listings."));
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
  async function openDuplicate() {
    const user = userEvent.setup();
    render(<CollectionTitle collectionId={COLLECTION_ID} name="SF search" />);
    await user.click(menuButton());
    await user.click(screen.getByRole("menuitem", { name: "Duplicate…" }));
    return { user, dialog: screen.getByRole("dialog", { name: "Duplicate collection" }) };
  }

  it("C3: Duplicate… asks for a name, defaulting to \"<name> copy\", and submits it", async () => {
    actions.duplicateCollectionAction.mockResolvedValue(undefined);
    const { user, dialog } = await openDuplicate();
    const input = within(dialog).getByLabelText("Name of the copy");
    expect(input).toHaveValue("SF search copy");
    await user.clear(input);
    await user.type(input, "SF backup");
    await user.click(within(dialog).getByRole("button", { name: "Duplicate" }));
    const [collectionId, , fd] = actions.duplicateCollectionAction.mock.calls[0];
    expect(collectionId).toBe(COLLECTION_ID);
    expect((fd as FormData).get("name")).toBe("SF backup");
  });

  it("C3: shows why it failed", async () => {
    actions.duplicateCollectionAction.mockResolvedValue({ error: "Collection not found" });
    const { user, dialog } = await openDuplicate();
    await user.click(within(dialog).getByRole("button", { name: "Duplicate" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Collection not found");
  });

  it("C3: Cancel closes it without duplicating", async () => {
    const { user, dialog } = await openDuplicate();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(actions.duplicateCollectionAction).not.toHaveBeenCalled();
  });
});
