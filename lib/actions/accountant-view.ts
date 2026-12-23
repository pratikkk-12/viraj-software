"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { setAccountantCostPct } from "@/db/accountant-view-writer";
import { UserFacingError } from "@/db/quote-writer";
import { allow } from "@/lib/auth/guard";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

/** Settings > Accountant view: the % added to costs in the Accountant's login (Owner only). */
export async function setAccountantCostPctAction(pct: string): Promise<Result<{ pct: string; changed: boolean }>> {
  const g = await allow("settings.accountant_view");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const r = await setAccountantCostPct(db, pct, { userId: g.me.id, name: g.me.name });
    revalidatePath("/", "layout");
    return { ok: true, data: r };
  } catch (e) {
    if (e instanceof UserFacingError) return { ok: false, message: e.message };
    console.error("accountant view", e);
    return { ok: false, message: "That couldn't be saved right now. Please try again." };
  }
}
