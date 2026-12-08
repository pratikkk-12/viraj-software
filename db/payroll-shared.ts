/** Shared by the payroll and incentive writers: the locked employee and the payment rows of a payout. */
import { eq } from "drizzle-orm";
import type { PaymentLine } from "../lib/payment-modes";
import type { Tx } from "./client";
import { UserFacingError } from "./quote-writer";
import { employees, expensePaymentLines } from "./schema";

/** The employee, locked (SELECT ... FOR UPDATE) until the transaction ends. */
export async function lockEmployee(tx: Tx, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id ?? "")) throw new UserFacingError("Please choose the employee.");
  const [e] = await tx.select().from(employees).where(eq(employees.id, id)).for("update");
  if (!e) throw new UserFacingError("This employee could not be found.");
  return e;
}

/** How a salary, advance or incentive payment was paid. */
export async function insertPayment(tx: Tx, expenseId: string, lines: PaymentLine[]) {
  if (lines.length) await tx.insert(expensePaymentLines).values(lines.map((l, n) => ({ expenseId, lineNo: n + 1, mode: l.mode, amountPaise: l.amountPaise, bankAccountId: l.bankAccountId ?? null, reference: l.reference ?? null })));
}
