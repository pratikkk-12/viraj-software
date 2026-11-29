/**
 * Read-only queries for firms and module switches (Settings > Firms, Settings > Modules, the header).
 */
import "server-only";
import { asc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { ensurePrimaryFirm } from "@/db/firm-writer";
import { firms, settings } from "@/db/schema";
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
  await need("settings.edit");
  await ensurePrimaryFirm(db);
  return db.select().from(firms).orderBy(asc(firms.sortOrder), asc(firms.shortName));
}

export async function getFirmForSettings(id: string) {
  await connection();
  await need("settings.edit");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [f] = await db.select().from(firms).where(eq(firms.id, id));
  return f ?? null;
}

/** Which modules are on (Settings > Modules). */
export async function getModulesOn() {
  await connection();
  await need();
  const [s] = await db.select({ modulesOn: settings.modulesOn, comingSoonSet: settings.comingSoonSet }).from(settings).where(eq(settings.id, 1));
  return { on: s?.modulesOn ?? LEGACY_MODULES, comingSoonSet: s?.comingSoonSet ?? "lab" };
}
