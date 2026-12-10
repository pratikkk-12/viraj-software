/**
 * Expenses per firm, with approval. Staff add them for their firm; Accounts approve or reject
 * (a reason is required). Approved expenses can't be changed (corrections come later).
 */
import { eq } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { nextFirmNumber, resolveFirm } from "./firm-writer";
import { once } from "./request-key";
import { assertOpenMonth } from "./bill-due";
import { UserFacingError } from "./quote-writer";
import { cranes, expenses, files } from "./schema";

export const EXPENSE_CATEGORIES = ["Fuel", "Travel", "Repairs", "Office", "Other"] as const;

export interface ExpenseInput {
  firmId: string;
  expenseDate: string;
  category: string;
  amountPaise: number;
  note?: string | null;
  fileId?: string | null;
  /** "For crane" (optional): a crane of this firm. */
  craneId?: string | null;
  by?: { userId?: string | null; name?: string | null };
  requestKey?: string | null;
}

export async function addExpense(db: DB | Tx, v: ExpenseInput, opts: { today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  return db.transaction(async (tx) =>
    once(tx, v.requestKey, "expense", async () => {
      const firm = await resolveFirm(tx, v.firmId);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.expenseDate)) throw new UserFacingError("Please enter the date of the expense.");
      if (v.expenseDate > today) throw new UserFacingError("The date can't be in the future.");
      if (!(EXPENSE_CATEGORIES as readonly string[]).includes(v.category)) throw new UserFacingError("Please choose the category.");
      if (!Number.isInteger(v.amountPaise) || v.amountPaise <= 0) throw new UserFacingError("Please enter the amount, e.g. 450.");
      if (v.amountPaise > 10_00_000_00) throw new UserFacingError("That amount looks too large for an expense. Please check it.");
      const note = v.note?.trim() || null;
      if (v.category === "Other" && !note) throw new UserFacingError("Please write a short note for “Other”.");
      if (v.fileId) {
        const [f] = await tx.select().from(files).where(eq(files.id, v.fileId));
        if (!f) throw new UserFacingError("The photo of the bill could not be found. Please upload it again.");
      }
      if (v.craneId) {
        const [c] = await tx.select({ firmId: cranes.firmId }).from(cranes).where(eq(cranes.id, v.craneId));
        if (!c || c.firmId !== firm.id) throw new UserFacingError("That crane doesn't belong to this firm. Please choose it again.");
      }
      await assertOpenMonth(tx, firm.id, v.expenseDate, "This expense");
      const num = await nextFirmNumber(tx, firm, "EXP", v.expenseDate);
      const [row] = await tx
        .insert(expenses)
        .values({ firmId: firm.id, expenseNo: num.no, expenseDate: v.expenseDate, category: v.category, amountPaise: v.amountPaise, note, fileId: v.fileId ?? null, craneId: v.craneId ?? null, createdBy: v.by?.userId ?? null, createdByName: v.by?.name ?? null, ...(opts.at ? { createdAt: opts.at } : {}) })
        .returning();
      await reportActivity(tx, { area: "Expenses", action: "added", summary: `Expense ${num.no} (${v.category}) at ${firm.shortName}`, entityType: "expense", entityId: row.id });
      return { id: row.id, expenseNo: num.no };
    }),
  );
}

/** Approve, or reject with a reason. Only pending expenses can be decided. */
export async function decideExpense(db: DB | Tx, id: string, d: { approve: boolean; reason?: string | null; byName?: string | null; at?: Date }) {
  return db.transaction(async (tx) => {
    const [e] = await tx.select().from(expenses).where(eq(expenses.id, id)).for("update");
    if (!e) throw new UserFacingError("This expense could not be found.");
    if (e.status !== "PENDING") throw new UserFacingError(`This expense is already ${e.status === "APPROVED" ? "approved" : "rejected"} and can't be changed.`);
    const reason = d.reason?.trim() || null;
    if (!d.approve && (!reason || reason.length < 3)) throw new UserFacingError("Please write the reason for rejecting it.");
    await tx
      .update(expenses)
      .set({ status: d.approve ? "APPROVED" : "REJECTED", rejectReason: d.approve ? null : reason, decidedByName: d.byName ?? null, decidedAt: d.at ?? new Date() })
      .where(eq(expenses.id, id));
    await reportActivity(tx, { area: "Expenses", action: d.approve ? "approved" : "rejected", summary: `Expense ${e.expenseNo} ${d.approve ? "approved" : `rejected: ${reason}`}`, entityType: "expense", entityId: id });
    return { id, status: d.approve ? "APPROVED" : "REJECTED" };
  });
}
