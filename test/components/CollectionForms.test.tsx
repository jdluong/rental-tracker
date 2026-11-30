// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NewCollectionForm, RenameCollectionForm } from "@/components/CollectionForms";
import { COLLECTION_ID } from "./fixtures";

const actions = vi.hoisted(() => ({ createCollectionAction: vi.fn(), renameCollectionAction: vi.fn() }));
vi.mock("@/app/actions", () => actions);

beforeEach(() => {
  actions.createCollectionAction.mockReset();
  actions.renameCollectionAction.mockReset();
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
