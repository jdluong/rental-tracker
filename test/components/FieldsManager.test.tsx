// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FieldsManager } from "@/components/FieldsManager";
import { COLLECTION_ID } from "./fixtures";
import type { FieldDef } from "@/lib/fields";

const actions = vi.hoisted(() => ({
  addFieldAction: vi.fn(),
  updateFieldAction: vi.fn(),
  setFieldVisibleAction: vi.fn(async () => {}),
  moveFieldAction: vi.fn(async () => {}),
  deleteFieldAction: vi.fn(async () => {}),
}));
vi.mock("@/app/actions", () => actions);

const fields: FieldDef[] = [
  { id: "f_park01", name: "Parking", type: "choice", options: ["none", "street", "garage"], visible: true },
  { id: "f_laun01", name: "In-unit laundry", type: "boolean", visible: true },
  { id: "f_secr01", name: "Landlord phone", type: "text", visible: false },
];

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockClear();
  actions.addFieldAction.mockResolvedValue({ ok: true });
  actions.updateFieldAction.mockResolvedValue({ ok: true });
});

const addForm = () => screen.getByRole("form", { name: "Add field" });
const fieldRow = (name: string) => within(screen.getByTestId("field-list")).getByText(name).closest("li")!;
/** FormData passed to the last call of a `(collectionId, ..., prevState, formData)` action. */
const lastForm = (fn: { mock: { calls: unknown[][] } }) => fn.mock.calls.at(-1)!.at(-1) as FormData;

describe("F1: add a field", () => {
  it("asks for options only for choice types", async () => {
    const user = userEvent.setup();
    render(<FieldsManager collectionId={COLLECTION_ID} fields={[]} />);
    expect(within(addForm()).queryByLabelText("Options")).not.toBeInTheDocument();
    await user.selectOptions(within(addForm()).getByLabelText("Type"), "Choice (several)");
    expect(within(addForm()).getByLabelText("Options")).toBeInTheDocument();
  });

  it("submits the name, type and options, then clears the form", async () => {
    const user = userEvent.setup();
    render(<FieldsManager collectionId={COLLECTION_ID} fields={[]} />);
    const form = within(addForm());
    await user.type(form.getByLabelText("Name"), "Pets");
    await user.selectOptions(form.getByLabelText("Type"), "Choice (several)");
    await user.type(form.getByLabelText("Options"), "cats, dogs");
    await user.click(form.getByRole("button", { name: "Add field" }));

    expect(actions.addFieldAction.mock.calls[0][0]).toBe(COLLECTION_ID);
    const fd = lastForm(actions.addFieldAction);
    expect([fd.get("name"), fd.get("type"), fd.get("options")]).toEqual(["Pets", "multi_choice", "cats, dogs"]);
    expect(await form.findByLabelText("Name")).toHaveValue("");
  });

  it("keeps what was typed and shows the error when adding fails", async () => {
    const user = userEvent.setup();
    actions.addFieldAction.mockResolvedValueOnce({ error: 'A field named "Parking" already exists' });
    render(<FieldsManager collectionId={COLLECTION_ID} fields={fields} />);
    const form = within(addForm());
    await user.type(form.getByLabelText("Name"), "parking");
    await user.click(form.getByRole("button", { name: "Add field" }));
    expect(await form.findByRole("alert")).toHaveTextContent("already exists");
    expect(form.getByLabelText("Name")).toHaveValue("parking");
  });

  it("copies the type and options of a field name used in another collection", async () => {
    const user = userEvent.setup();
    render(
      <FieldsManager
        collectionId={COLLECTION_ID}
        fields={[]}
        suggestions={[{ name: "Parking", type: "choice", options: ["none", "garage"] }]}
      />,
    );
    const form = within(addForm());
    await user.type(form.getByLabelText("Name"), "Parking");
    expect(form.getByLabelText("Type")).toHaveValue("choice");
    expect(form.getByLabelText("Options")).toHaveValue("none, garage");
  });
});

describe("F1: manage existing fields", () => {
  it("lists each field with its type, options and visibility", () => {
    render(<FieldsManager collectionId={COLLECTION_ID} fields={fields} />);
    expect(fieldRow("Parking")).toHaveTextContent("Choice (one): none, street, garage");
    expect(fieldRow("In-unit laundry")).toHaveTextContent("Yes / no");
    expect(fieldRow("Landlord phone")).toHaveTextContent("hidden");
  });

  it("reorders fields, and can't move past either end", async () => {
    const user = userEvent.setup();
    render(<FieldsManager collectionId={COLLECTION_ID} fields={fields} />);
    expect(screen.getByRole("button", { name: "Move Parking up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move Landlord phone down" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Move Parking down" }));
    expect(actions.moveFieldAction).toHaveBeenLastCalledWith(COLLECTION_ID, "f_park01", 1);
    await user.click(screen.getByRole("button", { name: "Move Landlord phone up" }));
    expect(actions.moveFieldAction).toHaveBeenLastCalledWith(COLLECTION_ID, "f_secr01", -1);
  });

  it("hides and shows fields", async () => {
    const user = userEvent.setup();
    render(<FieldsManager collectionId={COLLECTION_ID} fields={fields} />);
    await user.click(within(fieldRow("Parking")).getByRole("button", { name: "Hide" }));
    expect(actions.setFieldVisibleAction).toHaveBeenCalledWith(COLLECTION_ID, "f_park01", false);
    await user.click(within(fieldRow("Landlord phone")).getByRole("button", { name: "Show" }));
    expect(actions.setFieldVisibleAction).toHaveBeenCalledWith(COLLECTION_ID, "f_secr01", true);
  });

  it("edits a field's name and type", async () => {
    const user = userEvent.setup();
    render(<FieldsManager collectionId={COLLECTION_ID} fields={fields} />);
    await user.click(within(fieldRow("In-unit laundry")).getByRole("button", { name: "Edit" }));
    const form = within(screen.getByRole("form", { name: "Edit In-unit laundry" }));
    expect(form.getByText(/keeps values that still fit/)).toBeInTheDocument();
    const name = form.getByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Laundry");
    await user.selectOptions(form.getByLabelText("Type"), "Text");
    await user.click(form.getByRole("button", { name: "Save" }));

    expect(actions.updateFieldAction.mock.calls[0].slice(0, 2)).toEqual([COLLECTION_ID, "f_laun01"]);
    const fd = lastForm(actions.updateFieldAction);
    expect([fd.get("name"), fd.get("type")]).toEqual(["Laundry", "text"]);
    expect(screen.queryByRole("form", { name: "Edit In-unit laundry" })).not.toBeInTheDocument();
  });

  it("UI3: delete is a trash-can icon named after the field, with a tooltip", () => {
    render(<FieldsManager collectionId={COLLECTION_ID} fields={fields} />);
    const del = within(fieldRow("Parking")).getByRole("button", { name: "Delete Parking" });
    expect(del).toHaveTextContent(/^$/);
    expect(del).toHaveAttribute("title", "Delete");
  });

  it("deletes a field only after confirming", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm");
    render(<FieldsManager collectionId={COLLECTION_ID} fields={fields} />);

    confirm.mockReturnValueOnce(false);
    await user.click(within(fieldRow("Parking")).getByRole("button", { name: "Delete Parking" }));
    expect(actions.deleteFieldAction).not.toHaveBeenCalled();

    confirm.mockReturnValueOnce(true);
    await user.click(within(fieldRow("Parking")).getByRole("button", { name: "Delete Parking" }));
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining("values in this collection will be deleted"));
    expect(actions.deleteFieldAction).toHaveBeenCalledWith(COLLECTION_ID, "f_park01");
  });
});
