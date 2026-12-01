import {
  addField,
  addListing,
  backToCollection,
  closeDetails,
  createCollection,
  details,
  expect,
  fieldRow,
  listRow,
  openListing,
  openFieldSettings,
  showList,
  test,
} from "./helpers";
import type { Page } from "@playwright/test";

/** The value of a custom field in the open details panel. */
const detailValue = (page: Page, fieldName: string) =>
  details(page).getByRole("group", { name: fieldName }).getByRole("definition");

test("F1: every field type takes a value and shows it formatted in the details", async ({ page }) => {
  const name = await createCollection(page);
  await openFieldSettings(page);
  await addField(page, "Notes to self", "Text");
  await addField(page, "Commute (min)", "Number");
  await addField(page, "Deposit", "Money ($)");
  await addField(page, "In-unit laundry", "Yes / no");
  await addField(page, "Parking", "Choice (one)", "none, street, garage");
  await addField(page, "Pets", "Choice (several)", "cats, dogs");
  await addField(page, "Tour date", "Date");
  await addField(page, "Floor plan", "Link");
  await backToCollection(page, name);

  await addListing(page, {
    address: "123 Main St",
    fields: {
      "Notes to self": "Call after 5pm",
      "Commute (min)": "25",
      Deposit: "$3,250",
      "In-unit laundry": "no",
      Parking: "garage",
      Pets: ["cats", "dogs"],
      "Tour date": "2026-12-05",
      "Floor plan": "example.com/plan.pdf",
    },
  });

  await expect(detailValue(page, "Notes to self")).toHaveText("Call after 5pm");
  await expect(detailValue(page, "Commute (min)")).toHaveText("25");
  await expect(detailValue(page, "Deposit")).toHaveText("$3,250");
  await expect(detailValue(page, "In-unit laundry")).toHaveText("No");
  await expect(detailValue(page, "Parking")).toHaveText("garage");
  await expect(detailValue(page, "Pets")).toHaveText("cats, dogs");
  await expect(detailValue(page, "Tour date")).toHaveText("Dec 5, 2026");
  await expect(details(page).getByRole("link", { name: "example.com" })).toHaveAttribute(
    "href",
    "https://example.com/plan.pdf",
  );
});

test("F1: rename, hide, reorder and delete fields; listings follow", async ({ page }) => {
  const name = await createCollection(page);
  await openFieldSettings(page);
  await addField(page, "Parking", "Choice (one)", "none, street, garage");
  await addField(page, "In-unit laundry", "Yes / no");
  await addField(page, "Commute (min)", "Number");
  await backToCollection(page, name);
  await addListing(page, {
    address: "123 Main St",
    fields: { Parking: "garage", "In-unit laundry": "yes", "Commute (min)": "25" },
  });
  await closeDetails(page);

  await openFieldSettings(page);
  // Rename keeps the values.
  await fieldRow(page, "Parking").getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("form", { name: "Edit Parking" });
  await edit.getByLabel("Name").fill("Parking type");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(fieldRow(page, "Parking type")).toBeVisible();
  // Hide one, move one up, delete one.
  await fieldRow(page, "In-unit laundry").getByRole("button", { name: "Hide" }).click();
  await expect(fieldRow(page, "In-unit laundry")).toContainText("hidden");
  await page.getByRole("button", { name: "Move Commute (min) up" }).click();
  await expect(page.getByRole("button", { name: "Move Commute (min) down" })).toBeEnabled();
  page.once("dialog", (d) => d.accept());
  await fieldRow(page, "Parking type").getByRole("button", { name: "Delete Parking type" }).click();
  await expect(fieldRow(page, "Parking type")).toHaveCount(0);
  await backToCollection(page, name);

  await showList(page);
  const row = listRow(page, "123 Main St");
  await expect(row).toContainText("Commute (min): 25");
  await expect(row).not.toContainText("In-unit laundry");
  await expect(row).not.toContainText("garage");

  await openListing(page, "123 Main St");
  await expect(details(page).getByRole("term")).toHaveText(["Commute (min)"]);
});

test("F1: changing a field's type keeps values that still fit and clears the rest", async ({ page }) => {
  const name = await createCollection(page);
  await openFieldSettings(page);
  await addField(page, "Size", "Text");
  await backToCollection(page, name);
  await addListing(page, { address: "1 Fits St", fields: { Size: "700" } });
  await closeDetails(page);
  await addListing(page, { address: "2 Clears St", fields: { Size: "big" } });
  await closeDetails(page);

  await openFieldSettings(page);
  await fieldRow(page, "Size").getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("form", { name: "Edit Size" });
  await edit.getByLabel("Type").selectOption({ label: "Number" });
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(fieldRow(page, "Size")).toContainText("Number");
  await backToCollection(page, name);

  await showList(page);
  await expect(listRow(page, "1 Fits St")).toContainText("Size: 700");
  await expect(listRow(page, "2 Clears St")).not.toContainText("Size");
});

test("F1: field names used in another collection are suggested with their type and options", async ({ page }) => {
  await createCollection(page);
  await openFieldSettings(page);
  await addField(page, "Parking", "Choice (one)", "none, street, garage");

  await createCollection(page);
  await openFieldSettings(page);
  const form = page.getByRole("form", { name: "Add field" });
  await form.getByLabel("Name").fill("Parking");
  await expect(form.getByLabel("Type")).toHaveValue("choice");
  await expect(form.getByLabel("Options")).toHaveValue("none, street, garage");
});
