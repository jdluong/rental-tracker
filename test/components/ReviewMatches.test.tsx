// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { ReviewMatch } from "@/lib/watch/types";

const actions = vi.hoisted(() => ({ checkSitesAction: vi.fn(), addMatchAction: vi.fn(), deleteMatchAction: vi.fn() }));
vi.mock("@/app/review/actions", () => actions);
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: React.ComponentProps<"a">) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const { ReviewMatches } = await import("@/components/review/ReviewMatches");

const match = (over: Partial<ReviewMatch> = {}): ReviewMatch => ({
  id: "m1",
  site: "stern",
  company: "Stern",
  key: "k1",
  url: "https://sternproperty.appfolio.com/listings/detail/k1",
  address: "1 Main St",
  unit: "4",
  rent: 3295,
  beds: 2,
  baths: 1.5,
  sqft: null,
  photoUrl: null,
  laundry: "yes",
  dogs: "yes",
  lat: null,
  lng: null,
  ...over,
});
const collections = [
  { id: "c1", name: "Westside" },
  { id: "c2", name: "Backup" },
];
const user = userEvent.setup();

beforeEach(() => {
  for (const a of Object.values(actions)) a.mockReset();
});

it("W4: a match shows its facts, company, link and only the markers that apply", () => {
  render(<ReviewMatches matches={[match({ dogs: null }), match({ id: "m2", unit: "5" })]} collections={collections} />);
  const first = within(screen.getByRole("listitem", { name: "1 Main St #4" }));
  expect(first.getByText("$3,295/mo")).toBeInTheDocument();
  expect(first.getByText("2 bd · 1.5 ba")).toBeInTheDocument();
  expect(first.getByText(/Stern/)).toBeInTheDocument();
  expect(first.getByRole("link", { name: "View on site" })).toHaveAttribute(
    "href",
    "https://sternproperty.appfolio.com/listings/detail/k1",
  );
  expect(first.getByText("Dogs: not stated")).toBeInTheDocument();
  expect(first.queryByText("Laundry: not stated")).not.toBeInTheDocument();
  const second = within(screen.getByRole("listitem", { name: "1 Main St #5" }));
  expect(second.queryByText(/not stated/)).not.toBeInTheDocument();
});

it("W3: Check sites shows one line per site", async () => {
  actions.checkSitesAction.mockResolvedValue({
    reports: [
      { site: "stern", company: "Stern", status: "ok", unitsRead: 43, matches: 1, newMatches: 1 },
      { site: "rst", company: "RST", status: "blocked", unitsRead: 0, matches: 0, newMatches: 0 },
      { site: "cwp", company: "CWP", status: "error", unitsRead: 0, matches: 0, newMatches: 0, note: "The site couldn't be read" },
    ],
  });
  render(<ReviewMatches matches={[]} collections={collections} />);
  await user.click(screen.getByRole("button", { name: "Check sites" }));
  const lines = within(await screen.findByRole("list", { name: "Last check" })).getAllByRole("listitem");
  expect(lines.map((l) => l.textContent)).toEqual([
    "Stern: 43 units read, 1 match (1 new), ok",
    "RST: blocked",
    "CWP: error. The site couldn't be read.",
  ]);
});

it("W5: Add to collection adds the match to the picked collection and links there", async () => {
  actions.addMatchAction.mockResolvedValue({
    ok: true,
    collectionId: "c2",
    collectionName: "Backup",
    listingId: "l9",
    placed: false,
  });
  render(<ReviewMatches matches={[match()]} collections={collections} />);
  await user.click(screen.getByRole("button", { name: "Add to collection" }));
  await user.selectOptions(screen.getByLabelText("Collection"), "Backup");
  await user.click(screen.getByRole("button", { name: "Add" }));
  expect(actions.addMatchAction).toHaveBeenCalledWith("m1", "c2", expect.any(FormData));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Added 1 Main St #4 to Backup, without a map pin (its address wasn't found). Open in Backup",
  );
  expect(screen.getByRole("link", { name: "Open in Backup" })).toHaveAttribute("href", "/c/c2?listing=l9");
});

it("W5: a photo that can't be copied doesn't stop the add, and the page says so", async () => {
  vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
  actions.addMatchAction.mockResolvedValue({ ok: true, collectionId: "c1", collectionName: "Westside", listingId: "l1", placed: true });
  render(<ReviewMatches matches={[match({ photoUrl: "https://images.cdn.appfolio.com/a.png" })]} collections={collections} />);
  await user.click(screen.getByRole("button", { name: "Add to collection" }));
  await user.click(screen.getByRole("button", { name: "Add" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Added 1 Main St #4 to Westside, without its photo.");
  vi.unstubAllGlobals();
});

it("W5: Delete that fails says why and keeps the match", async () => {
  actions.deleteMatchAction.mockResolvedValue({ error: "This unit is no longer in Review" });
  render(<ReviewMatches matches={[match()]} collections={collections} />);
  await user.click(screen.getByRole("button", { name: "Delete" }));
  expect(actions.deleteMatchAction).toHaveBeenCalledWith("m1");
  expect(await screen.findByRole("alert")).toHaveTextContent("This unit is no longer in Review");
  expect(screen.getByRole("listitem", { name: "1 Main St #4" })).toBeInTheDocument();
});

it("W5: with no collections, Add to collection says to create one", async () => {
  render(<ReviewMatches matches={[match()]} collections={[]} />);
  await user.click(screen.getByRole("button", { name: "Add to collection" }));
  expect(screen.getByText(/No collections yet/)).toBeInTheDocument();
});
