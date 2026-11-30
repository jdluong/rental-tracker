// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AddressSearch, type PickedAddress } from "@/components/AddressSearch";

// Without a Google key the component uses the OpenStreetMap search, a server action.
const { searchAddressAction } = vi.hoisted(() => ({ searchAddressAction: vi.fn() }));
vi.mock("@/app/actions", () => ({ searchAddressAction }));

const results = [
  { label: "123 Main St, San Francisco, CA", lat: 37.79, lng: -122.39 },
  { label: "123 Main St, Oakland, CA", lat: 37.8, lng: -122.27 },
];

beforeEach(() => {
  searchAddressAction.mockReset();
  searchAddressAction.mockResolvedValue(results);
});

function Harness({ onPick }: { onPick: (p: PickedAddress) => void }) {
  const [text, setText] = useState("");
  return (
    <>
      <label htmlFor="address">Address</label>
      <AddressSearch value={text} onTextChange={setText} onPick={onPick} />
    </>
  );
}

describe("L1: address suggestions", () => {
  it("doesn't search until three characters are typed, then searches once typing pauses", async () => {
    const user = userEvent.setup();
    render(<Harness onPick={vi.fn()} />);
    await user.type(screen.getByRole("combobox", { name: "Address" }), "12");
    // Wait past the 0.7 s typing pause: two characters must never trigger a search.
    await new Promise((r) => setTimeout(r, 1000));
    expect(searchAddressAction).not.toHaveBeenCalled();

    await user.type(screen.getByRole("combobox"), "3 Main");
    expect(searchAddressAction).not.toHaveBeenCalled(); // still typing
    expect(await screen.findAllByRole("option", {}, { timeout: 3000 })).toHaveLength(2);
    // One request for the whole burst of typing, not one per keystroke.
    expect(searchAddressAction).toHaveBeenCalledOnce();
    expect(searchAddressAction).toHaveBeenCalledWith("123 Main");
  });

  it("picking a suggestion fills the address and reports its location", async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await user.type(screen.getByRole("combobox"), "123 Main");
    await user.click(await screen.findByRole("option", { name: "123 Main St, Oakland, CA" }, { timeout: 3000 }));

    expect(onPick).toHaveBeenCalledWith({ address: "123 Main St, Oakland, CA", lat: 37.8, lng: -122.27 });
    expect(screen.getByRole("combobox")).toHaveValue("123 Main St, Oakland, CA");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("can be used with the keyboard", async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await user.type(screen.getByRole("combobox"), "123 Main");
    await screen.findAllByRole("option", {}, { timeout: 3000 });
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("option", { name: "123 Main St, San Francisco, CA" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowDown}{ArrowUp}");
    expect(screen.getByRole("option", { name: "123 Main St, San Francisco, CA" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("option", { name: "123 Main St, Oakland, CA" })).toHaveAttribute("aria-selected", "false");
    await user.keyboard("{Enter}");
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ lat: 37.79, lng: -122.39 }));
  });

  it("closes the suggestions with Escape", async () => {
    const user = userEvent.setup();
    render(<Harness onPick={vi.fn()} />);
    await user.type(screen.getByRole("combobox"), "123 Main");
    await screen.findAllByRole("option", {}, { timeout: 3000 });
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
