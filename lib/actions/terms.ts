"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { UserFacingError } from "@/db/quote-writer";
import { saveTermsSet, setDefaultTerms } from "@/db/terms-writer";
import { allow } from "@/lib/auth/guard";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "That couldn't be saved right now. Please try again." };
}

const termsSchema = z.object({
  firmId: z.string().uuid(),
  docType: z.string().max(30),
  name: z.string().max(80),
  lines: z.array(z.string().max(400)).max(30),
  isDefault: z.boolean().optional(),
  isActive: z.boolean().optional(),
});
export type TermsFormInput = z.input<typeof termsSchema>;

/** Settings > Terms: add or change a set (terms.manage). Saved bills keep their own copy. */
export async function saveTermsAction(id: string | null, v: TermsFormInput): Promise<Result<{ id: string }>> {
  const g = await allow("terms.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const row = await saveTermsSet(db, id ? z.string().uuid().parse(id) : null, termsSchema.parse(v));
    revalidatePath("/", "layout");
    return { ok: true, data: { id: row.id } };
  } catch (e) {
    return fail(e, "terms");
  }
}

export async function setDefaultTermsAction(id: string): Promise<Result<{ id: string }>> {
  const g = await allow("terms.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const row = await setDefaultTerms(db, z.string().uuid().parse(id));
    revalidatePath("/", "layout");
    return { ok: true, data: { id: row.id } };
  } catch (e) {
    return fail(e, "default terms");
  }
}
