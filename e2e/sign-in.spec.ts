// X4/A1: the site password's sign-in page. These run against a server with APP_PASSWORD set (the
// "sign-in" project in playwright.config.ts); every other test runs on one without it.
import type { Page } from "@playwright/test";
import { expect, test, uniqueName, visible } from "./helpers";
import { E2E_APP_PASSWORD } from "./site-password";

const LISTING_URL = "https://www.example.com/homedetails/7-Elm-St/98765?utm=share";
const SHARED = `/new?url=${encodeURIComponent(LISTING_URL)}`;

async function signIn(page: Page, password: string) {
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("X4/A1: signing in returns to the shared /new?url=… address, and the cookie keeps you signed in", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  // Make a collection first, so /new has somewhere to add the listing.
  await page.goto("/");
  await signIn(page, E2E_APP_PASSWORD);
  await expect(page.getByRole("heading", { name: "Collections", level: 1 })).toBeVisible();
  const name = uniqueName("Signed in");
  await visible(page.getByLabel("New collection", { exact: true })).fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  // The session cookie: HttpOnly, Secure, SameSite=Lax, about 90 days, without the password.
  const [cookie] = (await context.cookies()).filter((c) => c.httpOnly);
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });
  expect(cookie.value).not.toContain(E2E_APP_PASSWORD);
  const days = (cookie.expires * 1000 - Date.now()) / 86_400_000;
  expect(days).toBeGreaterThan(89.9);
  expect(days).toBeLessThanOrEqual(90);

  // With the cookie, the Shortcut's address opens straight away.
  await page.goto(SHARED);
  await expect(page.getByRole("heading", { name: "Add listing", level: 1 })).toBeVisible();

  // On a device that isn't signed in, it asks for the password first, then comes back.
  const other = await browser.newContext({ baseURL });
  const phone = await other.newPage();
  await phone.goto(SHARED);
  await expect(phone).toHaveURL(/\/sign-in\?next=/);
  await signIn(phone, E2E_APP_PASSWORD);
  await expect(phone.getByRole("heading", { name: "Add listing", level: 1 })).toBeVisible();
  expect(new URL(phone.url()).searchParams.get("url")).toBe(LISTING_URL);
  await expect(visible(phone.getByLabel("Link", { exact: true }))).toHaveValue(LISTING_URL);
  await other.close();
});

test("X4/A1: a wrong password is rejected and stays on the sign-in page", async ({ page, context }) => {
  await page.goto(SHARED);
  await signIn(page, "not-the-password");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("That password isn't right.");
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  expect((await context.cookies()).filter((c) => c.httpOnly)).toEqual([]);

  // Signed-out requests that aren't pages get no data.
  const res = await page.request.get("/photos/00000000-0000-4000-8000-000000000000", { headers: { accept: "image/*" } });
  expect(res.status()).toBe(401);
});
