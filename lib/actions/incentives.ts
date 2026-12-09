"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { addIncentive, payOutPoints, savePointValue, saveIncentiveRule, saveVisitPoints } from "@/db/incentive-writer";
import { UserFacingError } from "@/db/quote-writer";
import { employees } from "@/db/schema";
import { allow } from "@/lib/auth/guard";
import { assertFirmAccess } from "@/lib/firm-context";
import { paymentRowsSchema } from "@/lib/validation/payments";

/** Points (Owner only: incentives.manage). Every action checks again here, on the server. */

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was saved twice. Please try again." };
}

const uuid = z.string().uuid();
const key = z.string().min(8).max(80);
const points = z.number().int().min(0).max(10_00_000);

async function employeeCheck(id: string) {
  const [e] = await db.select({ firmId: employees.firmId }).from(employees).where(eq(employees.id, uuid.parse(id)));
  if (!e) throw new UserFacingError("This employee could not be found.");
  await assertFirmAccess(e.firmId, "this employee");
}

const ruleSchema = z.object({ itemId: uuid, points, isActive: z.boolean(), fromDate: z.string().max(10) });

/** Settings > Points: a product's points per unit sold. */
export async function saveIncentiveRuleAction(v: z.input<typeof ruleSchema>): Promise<Result<{ id: string }>> {
  const g = await allow("incentives.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const r = await saveIncentiveRule(db, ruleSchema.parse(v));
    revalidatePath("/settings/incentives");
    return { ok: true, data: { id: r.id } };
  } catch (e) {
    return fail(e, "points rule");
  }
}

/** Settings > Points: points per completed visit, by visit type. */
export async function saveVisitPointsAction(v: Record<string, number>): Promise<Result<null>> {
  const g = await allow("incentives.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await saveVisitPoints(db, z.record(z.string().max(30), points).parse(v));
    revalidatePath("/settings/incentives");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e, "visit points");
  }
}

/** Settings > Points: the value of 1 point (paise), used to suggest the rupees when paying out. */
export async function savePointValueAction(paise: number): Promise<Result<null>> {
  const g = await allow("incentives.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await savePointValue(db, z.number().int().parse(paise));
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e, "point value");
  }
}

const manualSchema = z.object({ employeeId: uuid, points, date: z.string().max(10), reason: z.string().max(300) });

/** Points added by the owner, with a reason. Saved once per request key. */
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
    return fail(e, "points");
  }
}

const payOutSchema = z.object({ employeeId: uuid, points, amountPaise: z.number().int().min(0).max(1e12), date: z.string().max(10), payments: paymentRowsSchema.max(10) });

/** "Pay out points" with the payment rows. Saved once per request key. */
export async function payOutPointsAction(v: z.input<typeof payOutSchema>, requestKey: string): Promise<Result<{ id: string; expenseNo: string; points: number; amountPaise: number; balance: number; repeat?: boolean }>> {
  const g = await allow("incentives.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = payOutSchema.parse(v);
    await employeeCheck(p.employeeId);
    const r = await payOutPoints(db, p, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, expenseNo: r.expenseNo, points: r.points, amountPaise: r.amountPaise, balance: r.balance, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "points payout");
  }
}
