"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { addIncentive, payIncentivesNow, saveIncentiveRule, saveServiceVisitAmount } from "@/db/incentive-writer";
import { UserFacingError } from "@/db/quote-writer";
import { employees } from "@/db/schema";
import { allow } from "@/lib/auth/guard";
import { assertFirmAccess } from "@/lib/firm-context";
import { paymentRowsSchema } from "@/lib/validation/payments";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was saved twice. Please try again." };
}

const uuid = z.string().uuid();
const key = z.string().min(8).max(80);

async function employeeCheck(id: string) {
  const [e] = await db.select({ firmId: employees.firmId }).from(employees).where(eq(employees.id, uuid.parse(id)));
  if (!e) throw new UserFacingError("This employee could not be found.");
  await assertFirmAccess(e.firmId, "this employee");
}

const ruleSchema = z.object({ itemId: uuid, kind: z.string().max(10), amountPaise: z.number().int().min(0).max(1e12).nullish(), pct: z.string().max(10).nullish(), isActive: z.boolean(), fromDate: z.string().max(10) });

/** Settings > Incentives: a product's rule (incentives.manage). */
export async function saveIncentiveRuleAction(v: z.input<typeof ruleSchema>): Promise<Result<{ id: string }>> {
  const g = await allow("incentives.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const r = await saveIncentiveRule(db, ruleSchema.parse(v));
    revalidatePath("/settings/incentives");
    return { ok: true, data: { id: r.id } };
  } catch (e) {
    return fail(e, "incentive rule");
  }
}

/** Settings > Incentives: what a completed service visit earns (incentives.manage). */
export async function saveServiceVisitAmountAction(paise: number): Promise<Result<null>> {
  const g = await allow("incentives.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await saveServiceVisitAmount(db, z.number().int().parse(paise));
    revalidatePath("/settings/incentives");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e, "visit amount");
  }
}

const manualSchema = z.object({ employeeId: uuid, amountPaise: z.number().int().min(0).max(1e12), date: z.string().max(10), reason: z.string().max(300) });

/** An incentive added by the owner, with a reason. Saved once per request key. */
export async function addIncentiveAction(v: z.input<typeof manualSchema>, requestKey: string): Promise<Result<{ id: string; repeat?: boolean }>> {
  const g = await allow("incentives.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = manualSchema.parse(v);
    await employeeCheck(p.employeeId);
    const r = await addIncentive(db, p, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "incentive");
  }
}

const payNowSchema = z.object({ employeeId: uuid, incentiveIds: z.array(uuid).min(1).max(200), date: z.string().max(10), payments: paymentRowsSchema.max(10) });

/** "Pay now": pays picked incentives with the payment rows (incentives.manage). Saved once per request key. */
export async function payIncentivesNowAction(v: z.input<typeof payNowSchema>, requestKey: string): Promise<Result<{ id: string; expenseNo: string; totalPaise: number; repeat?: boolean }>> {
  const g = await allow("incentives.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = payNowSchema.parse(v);
    await employeeCheck(p.employeeId);
    const r = await payIncentivesNow(db, p, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, expenseNo: r.expenseNo, totalPaise: r.totalPaise, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "incentive pay");
  }
}
