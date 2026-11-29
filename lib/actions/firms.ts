"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { createFirm, updateFirm } from "@/db/firm-writer";
import { UserFacingError } from "@/db/quote-writer";
import { settings } from "@/db/schema";
import { logActivity } from "@/lib/activity";
import { allow, CHANGE_PASSWORD_FIRST, signedInUser } from "@/lib/auth/guard";
import { getCurrentUser } from "@/lib/auth/current-user";
import { FIRM_COOKIE, getFirmContext } from "@/lib/firm-context";
import { GROUP_VIEW, type FirmFormInput } from "@/lib/firms";
import { MODULE_KEYS, MODULES, type ModuleKey } from "@/lib/modules";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "We couldn't save that right now. Please try again." };
}

/** The firm picker: remembers the choice on this device (only firms the person may use). */
export async function chooseFirmAction(firmId: string): Promise<Result<{ id: string }>> {
  const raw = await getCurrentUser();
  if (raw?.mustChangePassword) return { ok: false, message: CHANGE_PASSWORD_FIRST };
  if (!(await signedInUser())) return { ok: false, message: "Please sign in again." };
  const ctx = await getFirmContext();
  const ok = firmId === GROUP_VIEW ? ctx.canGroup : ctx.firms.some((f) => f.id === firmId);
  if (!ok) return { ok: false, message: "You don't have access to that firm." };
  (await cookies()).set(FIRM_COOKIE, firmId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
  return { ok: true, data: { id: firmId } };
}

export async function saveFirmAction(firmId: string | null, input: FirmFormInput): Promise<Result<{ id: string; shortName: string }>> {
  const g = await allow("settings.edit");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const row = firmId ? await updateFirm(db, z.string().uuid().parse(firmId), input) : await createFirm(db, input);
    await logActivity({ area: "Firms", action: firmId ? "changed" : "created", summary: `${firmId ? "Changed" : "Added"} firm ${row.shortName} (${row.legalName})`, entityType: "firm", entityId: row.id });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: row.id, shortName: row.shortName } };
  } catch (e) {
    return fail(e, "firm");
  }
}

/** Settings > Modules (Admin only). Home and Settings always stay on. */
export async function saveModulesAction(on: string[]): Promise<Result<{ on: string[] }>> {
  const g = await allow("settings.edit");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const keys = z.array(z.enum(MODULE_KEYS)).max(MODULE_KEYS.length).parse(on);
    const clean = [...new Set<ModuleKey>([...keys, ...MODULE_KEYS.filter((k) => MODULES[k].locked)])];
    const [before] = await db.select({ on: settings.modulesOn }).from(settings).where(eq(settings.id, 1));
    await db.update(settings).set({ modulesOn: clean }).where(eq(settings.id, 1));
    const was = new Set(before?.on ?? []);
    const added = clean.filter((k) => !was.has(k)).map((k) => MODULES[k].label);
    const removed = [...was].filter((k) => !clean.includes(k as ModuleKey)).map((k) => MODULES[k as ModuleKey]?.label ?? k);
    const parts = [added.length ? `switched on: ${added.join(", ")}` : "", removed.length ? `switched off: ${removed.join(", ")}` : ""].filter(Boolean);
    await logActivity({ area: "Settings", action: "modules", summary: `Modules ${parts.join("; ") || "saved (no change)"}`, entityType: "settings", entityId: null });
    revalidatePath("/", "layout");
    return { ok: true, data: { on: clean } };
  } catch (e) {
    return fail(e, "modules");
  }
}
