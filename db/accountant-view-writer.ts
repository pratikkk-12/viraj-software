/**
 * Settings > Accountant view (Owner only): the % added to costs in the Accountant's login. Only
 * the % is saved; real costs are never changed. Every change is logged (who, when, old, new).
 */
import { eq } from "drizzle-orm";
import type { DB } from "./client";
import { UserFacingError } from "./quote-writer";
import { accountantViewChanges, settings } from "./schema";

/** "12.5" or 12.5 -> "12.50"; throws a plain-words error unless 0 to 50 with up to 2 decimals. */
export function cleanPct(v: string | number): string {
  const s = String(v ?? "").trim().replace(/%$/, "").trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s) || Number(s) > 50) throw new UserFacingError("Please type a % from 0 to 50 (up to 2 decimals), e.g. 10 or 12.5.");
  return Number(s).toFixed(2);
}

export async function setAccountantCostPct(db: DB, v: string | number, by: { userId?: string | null; name: string }) {
  const pct = cleanPct(v);
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ pct: settings.accountantCostPct }).from(settings).where(eq(settings.id, 1)).for("update");
    const old = row ? Number(row.pct).toFixed(2) : "10.00";
    if (!row) throw new UserFacingError("Settings aren't set up yet. Please open Settings > General first.");
    if (old === pct) return { pct, changed: false };
    await tx.update(settings).set({ accountantCostPct: pct }).where(eq(settings.id, 1));
    await tx.insert(accountantViewChanges).values({ oldPct: old, newPct: pct, byUserId: by.userId ?? null, byName: by.name });
    return { pct, changed: true };
  });
}
