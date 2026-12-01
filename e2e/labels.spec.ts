import {
  addListing,
  backToCollection,
  closeDetails,
  createCollection,
  details,
  expect,
  listRow,
  openFieldSettings,
  showList,
  test,
} from "./helpers";
import type { Page } from "@playwright/test";

async function addLabel(page: Page, name: string, color: string) {
  const form = page.getByRole("form", { name: "Add label" });
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Color").selectOption({ label: color });
  await form.getByRole("button", { name: "Add label" }).click();
  await expect(labelRow(page, name)).toBeVisible();
  await expect(form.getByLabel("Name")).toHaveValue("");
}

/** A label's row in collection settings. */
const labelRow = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Labels" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });

/** The labels shown on a listing's row in the list. */
const rowLabels = (page: Page, title: string) => listRow(page, title).getByRole("list", { name: "Labels" }).getByRole("listitem");

test("F2: create labels, put them on listings from the form and the details, and see them in the list", async ({
  page,
}) => {
  const name = await createCollection(page);
  await openFieldSettings(page);
  await addLabel(page, "Toured", "Green");
  await addLabel(page, "Applied", "Blue");
  await addLabel(page, "Pass", "Red");
  await backToCollection(page, name);

  // From the form: check a label when adding the listing.
  await addListing(page, { address: "10 Label St", labels: ["Applied"] });
  const toggles = details(page).getByRole("group", { name: "Labels" });
  await expect(toggles.getByRole("button", { name: "Applied" })).toHaveAttribute("aria-pressed", "true");

  // From the details: one tap each.
  await toggles.getByRole("button", { name: "Toured" }).click();
  await expect(toggles.getByRole("button", { name: "Toured" })).toHaveAttribute("aria-pressed", "true");
  await toggles.getByRole("button", { name: "Applied" }).click();
  await expect(toggles.getByRole("button", { name: "Applied" })).toHaveAttribute("aria-pressed", "false");

  await page.reload();
  await closeDetails(page);
  await showList(page);
  await expect(rowLabels(page, "10 Label St")).toHaveText(["Toured"]);
});

test("F2: rename, reorder and delete labels; listings follow", async ({ page }) => {
  const name = await createCollection(page);
  await openFieldSettings(page);
  await addLabel(page, "Toured", "Green");
  await addLabel(page, "Pass", "Red");
  await backToCollection(page, name);
  await addListing(page, { address: "11 Label St", labels: ["Toured", "Pass"] });
  await closeDetails(page);
  await showList(page);
  await expect(rowLabels(page, "11 Label St")).toHaveText(["Toured", "Pass"]);

  await openFieldSettings(page);
  await labelRow(page, "Pass").getByRole("button", { name: "Move Pass up" }).click();
  await labelRow(page, "Toured").getByRole("button", { name: "Edit Toured" }).click();
  const edit = page.getByRole("form", { name: "Edit Toured" });
  await edit.getByLabel("Name").fill("Visited");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(labelRow(page, "Visited")).toBeVisible();
  await backToCollection(page, name);
  await showList(page);
  await expect(rowLabels(page, "11 Label St")).toHaveText(["Pass", "Visited"]);

  await openFieldSettings(page);
  page.once("dialog", (d) => d.accept());
  await labelRow(page, "Pass").getByRole("button", { name: "Delete Pass" }).click();
  await expect(labelRow(page, "Pass")).toHaveCount(0);
  await backToCollection(page, name);
  await showList(page);
  await expect(rowLabels(page, "11 Label St")).toHaveText(["Visited"]);
});

test("F2: a label used in another collection is suggested with its color", async ({ page }) => {
  await createCollection(page);
  await openFieldSettings(page);
  await addLabel(page, "Viewing booked", "Yellow");

  await createCollection(page);
  await openFieldSettings(page);
  const form = page.getByRole("form", { name: "Add label" });
  await form.getByLabel("Name").fill("Viewing booked");
  await expect(form.getByLabel("Color")).toHaveValue("amber");
});
