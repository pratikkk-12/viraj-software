"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { saveBankAccount, setBankAccountActive } from "@/db/bank-account-writer";
import { UserFacingError } from "@/db/quote-writer";
import { receiveSalePayment } from "@/db/receipt-writer";
import { bankAccounts, sales } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { allow } from "@/lib/auth/guard";
import { assertFirmAccess } from "@/lib/firm-context";
import { paymentRowsSchema, type PaymentRowInput } from "@/lib/validation/payments";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was posted twice. Press Retry to try again." };
}

const key = z.string().min(8).max(80);
const uuid = z.string().uuid();

/** "Receive payment" on a bill the person can already see: one receipt with one or more rows. */
export async function receivePaymentAction(saleId: string, rows: PaymentRowInput[], requestKey: string, receivedOn?: string | null): Promise<Result<{ receiptId: string; receiptNo: string; duePaise: number; repeat?: boolean }>> {
  const g = await allow("payments.receive");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const id = uuid.parse(saleId);
    const [s] = await db.select({ firmId: sales.firmId, kind: sales.kind }).from(sales).where(eq(sales.id, id));
    if (!s || s.kind !== "RETAIL") throw new UserFacingError("This bill could not be found.");
    // Only bills they can already see: their firms, and sales or sale prices.
    await assertFirmAccess(s.firmId, "this bill");
    if (!(can(g.me, "sales.create") || can(g.me, "money.sale_prices"))) throw new UserFacingError("This bill could not be found.");
    const r = await receiveSalePayment(db, id, { lines: paymentRowsSchema.min(1).max(10).parse(rows), receivedOn: z.string().max(10).nullish().parse(receivedOn) }, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { receiptId: r.id, receiptNo: r.receiptNo, duePaise: r.duePaise, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "receive payment");
  }
}

const bankSchema = z.object({
  nickname: z.string().max(60),
  bankName: z.string().max(100),
  accountNo: z.string().max(30),
  ifsc: z.string().max(20),
  branch: z.string().max(100).nullish(),
  upiId: z.string().max(80).nullish(),
  printOnInvoice: z.boolean().optional(),
  isActive: z.boolean().optional(),
});
export type BankAccountFormInput = z.input<typeof bankSchema>;

/** Settings > Firms > Bank accounts: add or change (bank_accounts.manage). */
export async function saveBankAccountAction(firmId: string, id: string | null, v: BankAccountFormInput): Promise<Result<{ id: string }>> {
  const g = await allow("bank_accounts.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const row = await saveBankAccount(db, uuid.parse(firmId), id ? uuid.parse(id) : null, bankSchema.parse(v));
    revalidatePath("/", "layout");
    return { ok: true, data: { id: row.id } };
  } catch (e) {
    return fail(e, "bank account");
  }
}

/** Switch a bank account off (kept on old receipts, never deleted) or back on. */
export async function setBankAccountActiveAction(id: string, active: boolean): Promise<Result<{ id: string }>> {
  const g = await allow("bank_accounts.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const bid = uuid.parse(id);
    const [a] = await db.select({ id: bankAccounts.id }).from(bankAccounts).where(eq(bankAccounts.id, bid));
    if (!a) throw new UserFacingError("That bank account could not be found. Please refresh the page.");
    await setBankAccountActive(db, bid, z.boolean().parse(active));
    revalidatePath("/", "layout");
    return { ok: true, data: { id: bid } };
  } catch (e) {
    return fail(e, "bank account active");
  }
}
