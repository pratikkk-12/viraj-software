"use server";

/** Interfirm payments ("Pay Main Branch") and booking amounts (take, refund). Checked on the server. */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { refundBooking, takeBooking } from "@/db/booking-amount-writer";
import { payFirm } from "@/db/interfirm-pay-writer";
import { UserFacingError } from "@/db/quote-writer";
import { allow } from "@/lib/auth/guard";
import { assertFirmAccess } from "@/lib/firm-context";
import { NEW_MODES, type PaymentMode } from "@/lib/payment-modes";
import { paymentRowsSchema, type PaymentRowInput } from "@/lib/validation/payments";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was saved twice. Please try again." };
}

const uuid = z.string().uuid();
const key = z.string().min(8).max(80);

const paySchema = z.object({
  payerFirmId: uuid,
  payeeFirmId: uuid,
  amountPaise: z.number().int().positive("Please enter the amount."),
  mode: z.enum(NEW_MODES as [PaymentMode, ...PaymentMode[]]),
  fromBankAccountId: uuid.nullish(),
  toBankAccountId: uuid.nullish(),
  reference: z.string().max(60).nullish(),
  date: z.string().max(10).nullish(),
});
export type PayFirmFormInput = z.input<typeof paySchema>;

/** "Pay Main Branch" from the paying firm (interfirm.pay; the paying firm must be one of the person's). */
export async function payFirmAction(v: PayFirmFormInput, requestKey: string): Promise<Result<{ paymentNo: string; bills: string[]; owedAfterPaise: number }>> {
  const g = await allow("interfirm.pay");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = paySchema.parse(v);
    await assertFirmAccess(p.payerFirmId, "the paying firm");
    const r = await payFirm(db, p, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { paymentNo: r.paymentNo, bills: r.bills.map((b) => b.invoiceNo), owedAfterPaise: r.owedAfterPaise } };
  } catch (e) {
    return fail(e, "interfirm payment");
  }
}

/** "Take booking amount" (bookings.manage). */
export async function takeBookingAction(firmId: string, customerId: string, forWhat: string, rows: PaymentRowInput[], requestKey: string): Promise<Result<{ receiptNo: string; balancePaise: number }>> {
  const g = await allow("bookings.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await assertFirmAccess(uuid.parse(firmId), "this firm");
    const r = await takeBooking(db, { firmId, customerId: uuid.parse(customerId), forWhat: z.string().max(200).parse(forWhat), lines: paymentRowsSchema.min(1).max(10).parse(rows) }, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { receiptNo: r.receiptNo, balancePaise: r.balancePaise } };
  } catch (e) {
    return fail(e, "booking amount");
  }
}

/** "Refund booking amount" (Owner, Accounts: corrections.manage). */
export async function refundBookingAction(firmId: string, customerId: string, reason: string, rows: PaymentRowInput[], requestKey: string): Promise<Result<{ refundNo: string; balancePaise: number }>> {
  const g = await allow("corrections.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await assertFirmAccess(uuid.parse(firmId), "this firm");
    const r = await refundBooking(db, { firmId, customerId: uuid.parse(customerId), reason: z.string().max(300).parse(reason), lines: paymentRowsSchema.min(1).max(10).parse(rows) }, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { refundNo: r.refundNo, balancePaise: r.balancePaise } };
  } catch (e) {
    return fail(e, "booking refund");
  }
}

/** The customer's booking balance in a firm (for "Use booking amount" on the sale form). Reads only. */
export async function bookingBalanceAction(firmId: string, customerId: string): Promise<Result<{ balancePaise: number }>> {
  const g = await allow("bookings.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await assertFirmAccess(uuid.parse(firmId), "this firm");
    const { bookingBalanceOf } = await import("@/db/booking-amount-writer");
    return { ok: true, data: { balancePaise: await bookingBalanceOf(db, uuid.parse(customerId), firmId) } };
  } catch (e) {
    return fail(e, "booking balance");
  }
}
