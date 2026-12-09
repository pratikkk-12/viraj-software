"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { giveAdvance, paySalary, saveEmployee } from "@/db/payroll-writer";
import { UserFacingError } from "@/db/quote-writer";
import { employees } from "@/db/schema";
import { can } from "@/lib/auth/can";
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

/** The employee must be in a firm the person may use. */
async function employeeCheck(id: string) {
  const [e] = await db.select({ firmId: employees.firmId }).from(employees).where(eq(employees.id, uuid.parse(id)));
  if (!e) throw new UserFacingError("This employee could not be found.");
  await assertFirmAccess(e.firmId, "this employee");
  return e;
}

const employeeSchema = z.object({
  firmId: uuid,
  name: z.string().max(120),
  mobile: z.string().max(20).nullish(),
  job: z.string().max(30),
  salaryPaise: z.number().int().min(0).max(1e12).nullish(),
  joinedOn: z.string().max(10).nullish(),
  isActive: z.boolean().optional(),
  userId: z.string().uuid().nullish().or(z.literal("")),
});

/** Settings > Employees: add or change. Pay is only changed with payroll.manage (ignored otherwise). */
export async function saveEmployeeAction(id: string | null, v: z.input<typeof employeeSchema>): Promise<Result<{ id: string }>> {
  const g = await allow("employees.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = employeeSchema.parse(v);
    await assertFirmAccess(p.firmId, "that firm");
    if (id) await employeeCheck(id);
    const r = await saveEmployee(db, id ? uuid.parse(id) : null, { ...p, userId: p.userId || null }, { canPay: can(g.me, "payroll.manage") });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id } };
  } catch (e) {
    return fail(e, "employee");
  }
}

const advanceSchema = z.object({ employeeId: uuid, amountPaise: z.number().int().min(0).max(1e12), date: z.string().max(10), reason: z.string().max(300), payments: paymentRowsSchema.max(10) });

/** "Advance to employee" (payroll.manage): approved straight away. Saved once per request key. */
export async function giveAdvanceAction(v: z.input<typeof advanceSchema>, requestKey: string): Promise<Result<{ id: string; expenseNo: string; repeat?: boolean }>> {
  const g = await allow("payroll.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = advanceSchema.parse(v);
    await employeeCheck(p.employeeId);
    const r = await giveAdvance(db, p, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, expenseNo: r.expenseNo, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "advance");
  }
}

const salarySchema = z.object({
  employeeId: uuid,
  month: z.string().max(7),
  date: z.string().max(10),
  salaryPaise: z.number().int().min(0).max(1e12),
  advanceBackPaise: z.number().int().min(0).max(1e12).optional(),
  /** Pay out points with the salary (Owner only). */
  points: z.number().int().min(0).max(10_00_000).optional(),
  pointsPaise: z.number().int().min(0).max(1e12).optional(),
  payments: paymentRowsSchema.max(10),
});

/** "Salary" (payroll.manage): one per employee per month; approved straight away. Saved once per request key. */
export async function paySalaryAction(v: z.input<typeof salarySchema>, requestKey: string): Promise<Result<{ id: string; expenseNo: string; netPaidPaise: number; repeat?: boolean }>> {
  const g = await allow("payroll.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = salarySchema.parse(v);
    // Paying out points is the Owner's alone, even inside a salary.
    if (p.points && !can(g.me, "incentives.manage")) return { ok: false, message: "You don't have permission to pay out points. Only the owner can." };
    await employeeCheck(p.employeeId);
    const r = await paySalary(db, p, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, expenseNo: r.expenseNo, netPaidPaise: r.netPaidPaise, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "salary");
  }
}
