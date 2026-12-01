// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LabelsManager } from "@/components/LabelsManager";
import { COLLECTION_ID, labels } from "./fixtures";

const actions = vi.hoisted(() => ({
  addLabelAction: vi.fn(),
  updateLabelAction: vi.fn(),
  moveLabelAction: vi.fn(async () => {}),
  deleteLabelAction: vi.fn(async () => {}),
}));
vi.mock("@/app/actions", () => actions);

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockClear();
  actions.addLabelAction.mockResolvedValue({ ok: true });
  actions.updateLabelAction.mockResolvedValue({ ok: true });
});

const addForm = () => screen.getByRole("form", { name: "Add label" });
const labelList = () => screen.getByRole("list", { name: "Labels" });
/** FormData passed to the last call of a `(collectionId, ..., prevState, formData)` action. */
const lastForm = (fn: { mock: { calls: unknown[][] } }) => fn.mock.calls.at(-1)!.at(-1) as FormData;

describe("F2: add a label", () => {
  it("submits the name and color, then clears the form", async () => {
    const user = userEvent.setup();
    render(<LabelsManager collectionId={COLLECTION_ID} labels={[]} />);
    await user.type(within(addForm()).getByLabelText("Name"), "Toured");
    await user.selectOptions(within(addForm()).getByLabelText("Color"), "Green");
    await user.click(within(addForm()).getByRole("button", { name: "Add label" }));

    expect(actions.addLabelAction.mock.calls.at(-1)![0]).toBe(COLLECTION_ID);
    const fd = lastForm(actions.addLabelAction);
    expect([fd.get("name"), fd.get("color")]).toEqual(["Toured", "green"]);
    expect(within(addForm()).getByLabelText("Name")).toHaveValue("");
  });

  it("keeps what was typed and shows the error when adding fails", async () => {
    const user = userEvent.setup();
    actions.addLabelAction.mockResolvedValue({ error: 'A label named "Toured" already exists' });
    render(<LabelsManager collectionId={COLLECTION_ID} labels={labels} />);
    await user.type(within(addForm()).getByLabelText("Name"), "toured");
    await user.click(within(addForm()).getByRole("button", { name: "Add label" }));
    expect(within(addForm()).getByRole("alert")).toHaveTextContent("already exists");
    expect(within(addForm()).getByLabelText("Name")).toHaveValue("toured");
  });

  it("copies the color of a label name used in another collection", async () => {
    const user = userEvent.setup();
    render(<LabelsManager collectionId={COLLECTION_ID} labels={[]} suggestions={[{ name: "Applied", color: "violet" }]} />);
    await user.type(within(addForm()).getByLabelText("Name"), "Applied");
    expect(within(addForm()).getByLabelText("Color")).toHaveValue("violet");
  });

  it("doesn't copy from a suggestion whose name the collection already has", async () => {
    const user = userEvent.setup();
    render(
      <LabelsManager
        collectionId={COLLECTION_ID}
        labels={labels}
        suggestions={[
          { name: "toured", color: "red" },
          { name: "Viewing booked", color: "amber" },
        ]}
      />,
    );
    const name = within(addForm()).getByLabelText("Name");
    await user.type(name, "Toured");
    expect(within(addForm()).getByLabelText("Color")).toHaveValue("gray");
    await user.clear(name);
    await user.type(name, "Viewing booked");
    expect(within(addForm()).getByLabelText("Color")).toHaveValue("amber");
  });
});

describe("F2: manage labels", () => {
  it("lists each label with its color, in order", () => {
    render(<LabelsManager collectionId={COLLECTION_ID} labels={labels} />);
    expect(within(labelList()).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("TouredGreen"),
      expect.stringContaining("AppliedBlue"),
      expect.stringContaining("PassRed"),
    ]);
  });

  it("reorders labels, and can't move past either end", async () => {
    const user = userEvent.setup();
    render(<LabelsManager collectionId={COLLECTION_ID} labels={labels} />);
    expect(screen.getByRole("button", { name: "Move Toured up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move Pass down" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Move Applied up" }));
    expect(actions.moveLabelAction).toHaveBeenCalledWith(COLLECTION_ID, "lb_appl01", -1);
  });

  it("renames and recolors a label", async () => {
    const user = userEvent.setup();
    render(<LabelsManager collectionId={COLLECTION_ID} labels={labels} />);
    await user.click(screen.getByRole("button", { name: "Edit Pass" }));
    const form = screen.getByRole("form", { name: "Edit Pass" });
    expect(within(form).getByLabelText("Color")).toHaveValue("red");
    await user.clear(within(form).getByLabelText("Name"));
    await user.type(within(form).getByLabelText("Name"), "Not for us");
    await user.selectOptions(within(form).getByLabelText("Color"), "Gray");
    await user.click(within(form).getByRole("button", { name: "Save" }));

    expect(actions.updateLabelAction.mock.calls.at(-1)!.slice(0, 2)).toEqual([COLLECTION_ID, "lb_nope01"]);
    const fd = lastForm(actions.updateLabelAction);
    expect([fd.get("name"), fd.get("color")]).toEqual(["Not for us", "gray"]);
    expect(screen.queryByRole("form", { name: "Edit Pass" })).not.toBeInTheDocument();
  });

  it("UI3: delete is a trash-can icon named after the label, with a tooltip", () => {
    render(<LabelsManager collectionId={COLLECTION_ID} labels={labels} />);
    const del = screen.getByRole("button", { name: "Delete Applied" });
    expect(del).toHaveTextContent(/^$/);
    expect(del).toHaveAttribute("title", "Delete");
  });

  it("deletes a label only after confirming", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<LabelsManager collectionId={COLLECTION_ID} labels={labels} />);
    await user.click(screen.getByRole("button", { name: "Delete Applied" }));
    expect(actions.deleteLabelAction).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Delete Applied" }));
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining("comes off every listing"));
    expect(actions.deleteLabelAction).toHaveBeenCalledWith(COLLECTION_ID, "lb_appl01");
  });
});
