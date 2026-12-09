"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { addExpense, decideExpense, EXPENSE_CATEGORIES } from "@/db/expense-writer";
import { UserFacingError } from "@/db/quote-writer";
import { expenses } from "@/db/schema";
import { allow } from "@/lib/auth/guard";
import { actingFirm, assertFirmAccess } from "@/lib/firm-context";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };
function fail(e: unknown): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error("expense", e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was saved twice. Press Retry to try again." };
}

const schema = z.object({
  expenseDate: z.string().max(10),
  category: z.enum(EXPENSE_CATEGORIES, { message: "Please choose the category." }),
  amountPaise: z.number().int().min(0).max(1e12),
  note: z.string().max(500).nullish(),
  fileId: z.string().uuid().nullish(),
  craneId: z.string().uuid().nullish(),
  requestKey: z.string().min(8).max(80),
});
export type ExpenseFormInput = z.input<typeof schema>;

/** "Add expense" for the firm on screen. */
export async function addExpenseAction(input: ExpenseFormInput): Promise<Result<{ expenseNo: string; repeat?: boolean }>> {
  const g = await allow("expenses.create");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const v = schema.parse(input);
    const firm = await actingFirm();
    const r = await addExpense(db, { ...v, firmId: firm.id, by: { userId: g.me.id, name: g.me.name } });
    revalidatePath("/", "layout");
    return { ok: true, data: { expenseNo: r.expenseNo, repeat: r.repeat } };
  } catch (e) {
    return fail(e);
  }
}

/** Accounts: approve, or reject with a reason. */
export async function decideExpenseAction(id: string, approve: boolean, reason?: string | null): Promise<Result<{ status: string }>> {
  const g = await allow("expenses.approve");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const eid = z.string().uuid().parse(id);
    const [e] = await db.select({ firmId: expenses.firmId }).from(expenses).where(eq(expenses.id, eid));
    if (!e) throw new UserFacingError("This expense could not be found.");
    await assertFirmAccess(e.firmId, "this expense");
    const r = await decideExpense(db, eid, { approve: z.boolean().parse(approve), reason: z.string().max(300).nullish().parse(reason), byName: g.me.name });
    revalidatePath("/", "layout");
    return { ok: true, data: { status: r.status } };
  } catch (e) {
    return fail(e);
  }
}
