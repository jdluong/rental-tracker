"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import * as repo from "@/db/repo";

// NOTE: these actions are callable by anyone who can reach the server.
// Until sign-in ships (P0 #16), set APP_PASSWORD on any deployed instance (see src/proxy.ts).

export type FormState = { error?: string; ok?: boolean } | undefined;

const nameSchema = z.string().trim().min(1, "Name is required").max(80, "Name is too long (80 characters max)");

function message(e: unknown): string {
  if (e instanceof z.ZodError) return e.issues[0]?.message ?? "Invalid input";
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}

// ---------- collections ----------

export async function createCollectionAction(_: FormState, fd: FormData): Promise<FormState> {
  const name = nameSchema.safeParse(fd.get("name") ?? "");
  if (!name.success) return { error: name.error.issues[0].message };
  const id = await repo.createCollection(await getDb(), name.data);
  redirect(`/c/${id}`);
}

export async function renameCollectionAction(collectionId: string, _: FormState, fd: FormData): Promise<FormState> {
  const name = nameSchema.safeParse(fd.get("name") ?? "");
  if (!name.success) return { error: name.error.issues[0].message };
  try {
    await repo.renameCollection(await getDb(), collectionId, name.data);
  } catch (e) {
    return { error: message(e) };
  }
  refresh();
  return { ok: true };
}
