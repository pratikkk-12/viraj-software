/**
 * Read-only queries for firms and module switches (Settings > Firms, Settings > Modules, the header).
 */
import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { ensurePrimaryFirm } from "@/db/firm-writer";
import { accountantViewChanges, firms, settings } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { need } from "@/lib/auth/guard";
import { getFirmContext } from "@/lib/firm-context";
import { LEGACY_MODULES } from "@/lib/modules";

/** For the header picker: the person's firms and the one on screen. */
export async function getFirmPicker() {
  await connection();
  await need();
  const ctx = await getFirmContext();
  return {
    multi: ctx.multi,
    canGroup: ctx.canGroup,
    currentId: ctx.current?.id ?? null,
    firms: ctx.firms.map((f) => ({ id: f.id, shortName: f.shortName, code: f.code })),
  };
}

/** Every firm (inactive ones too), for Settings > Firms. */
export async function listFirmsForSettings() {
  await connection();
  await need(["settings.edit", "bank_accounts.manage", "gst_lock.manage"]);
  await ensurePrimaryFirm(db);
  return db.select().from(firms).orderBy(asc(firms.sortOrder), asc(firms.shortName));
}

/** One firm for Settings: everything for "Change settings"; bank_accounts.manage alone gets its name only (for the bank accounts). */
export async function getFirmForSettings(id: string) {
  await connection();
  const me = await need(["settings.edit", "bank_accounts.manage", "gst_lock.manage"]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [f] = await db.select().from(firms).where(eq(firms.id, id));
  if (!f) return null;
  return { ...f, canEditFirm: can(me, "settings.edit"), canManageBanks: can(me, "bank_accounts.manage"), canGst: can(me, "gst_lock.manage"), canUnlockGst: can(me, "gst_lock.unlock") };
}

/** Which modules are on (Settings > Modules). */
export async function getModulesOn() {
  await connection();
  await need();
  const [s] = await db.select({ modulesOn: settings.modulesOn, comingSoonSet: settings.comingSoonSet }).from(settings).where(eq(settings.id, 1));
  return { on: s?.modulesOn ?? LEGACY_MODULES, comingSoonSet: s?.comingSoonSet ?? "lab" };
}

/** Settings > Accountant view (Owner only): the % and every change to it, newest first. */
export async function getAccountantViewSettings() {
  await connection();
  await need("settings.accountant_view");
  const [[s], changes] = await Promise.all([
    db.select({ pct: settings.accountantCostPct }).from(settings).where(eq(settings.id, 1)),
    db.select().from(accountantViewChanges).orderBy(desc(accountantViewChanges.at)).limit(50),
  ]);
  return {
    pct: Number(s?.pct ?? 10),
    changes: changes.map((c) => ({ id: c.id, oldPct: Number(c.oldPct), newPct: Number(c.newPct), byName: c.byName, at: c.at.toISOString() })),
  };
}
