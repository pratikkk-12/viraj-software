/**
 * Booking amounts from customers, per customer per firm (booking_entries is the ledger):
 * - "Take booking amount": a receipt in the firm's receipt series, marked Booking amount.
 * - "Use booking amount" on Save and deliver: counts as received on the bill.
 * - "Refund booking amount" with a reason and payment rows (Owner, Accounts).
 * The customer's row is locked while the balance is checked, so it can never go below zero.
 * Free of Next.js imports so scripts and tests can use it.
 */
import { and, eq, sql } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { linesTotal, modeLabel, type PaymentLine } from "../lib/payment-modes";
import { formatINRShort } from "../lib/pricing";
import { todayInIndia } from "../lib/tickets";
import { assertOpenMonth } from "./bill-due";
import type { DB, Tx } from "./client";
import { nextNoteNumber } from "./correction-writer";
import { nextFirmNumber } from "./firm-writer";
import { once } from "./request-key";
import { UserFacingError } from "./quote-writer";
import { checkPaymentLines } from "./receipt-writer";
import { bookingEntries, customers, firms, receiptLines, receipts, refunds } from "./schema";

type Conn = DB | Tx;
type By = { userId?: string | null; name?: string | null };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Booking balance of a customer in a firm (pass a transaction that has locked the customer when it matters). */
export async function bookingBalanceOf(conn: Conn, customerId: string, firmId: string) {
  const [{ n }] = await conn.select({ n: sql<string>`coalesce(sum(${bookingEntries.amountPaise}), 0)` }).from(bookingEntries).where(and(eq(bookingEntries.customerId, customerId), eq(bookingEntries.firmId, firmId)));
  return Number(n);
}

async function lockCustomer(tx: Tx, customerId: string) {
  const [c] = await tx.select().from(customers).where(eq(customers.id, customerId)).for("update");
  if (!c) throw new UserFacingError("Please choose the customer.");
  return c;
}

export async function takeBooking(db: DB, v: { firmId: string; customerId: string; forWhat: string; lines: PaymentLine[]; date?: string | null }, opts: { by?: By; requestKey?: string | null; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  const date = v.date?.trim() || today;
  if (!ISO.test(date) || date > today) throw new UserFacingError("Please choose a date that isn't in the future.");
  const forWhat = v.forWhat.trim().replace(/\s+/g, " ").slice(0, 200);
  if (forWhat.length < 3) throw new UserFacingError("Please write what the booking amount is for.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "booking-take", async () => {
      const c = await lockCustomer(tx, v.customerId);
      const [firm] = await tx.select().from(firms).where(eq(firms.id, v.firmId));
      if (!firm) throw new UserFacingError("Please choose the firm.");
      await assertOpenMonth(tx, firm.id, date, "This booking amount");
      const lines = await checkPaymentLines(tx, firm.id, v.lines);
      const total = linesTotal(lines);
      const num = await nextFirmNumber(tx, firm, "RCT", date);
      const [r] = await tx.insert(receipts).values({ firmId: firm.id, receiptNo: num.no, receivedOn: date, customerId: c.id, isBooking: true, totalPaise: total, receivedByName: opts.by?.name ?? null, createdBy: opts.by?.userId ?? null }).returning();
      await tx.insert(receiptLines).values(lines.map((l, n) => ({ receiptId: r.id, lineNo: n + 1, mode: l.mode, amountPaise: l.amountPaise, bankAccountId: l.bankAccountId ?? null, reference: l.reference ?? null })));
      await tx.insert(bookingEntries).values({ firmId: firm.id, customerId: c.id, kind: "TAKEN", amountPaise: total, entryDate: date, forWhat, receiptId: r.id, createdByName: opts.by?.name ?? null });
      await reportActivity(tx, { area: "Sales", action: "booking amount", summary: `Booking amount ${num.no}: ${formatINRShort(total)} from ${c.companyName} for ${forWhat} (${lines.map((l) => modeLabel(l.mode)).join(" + ")})`, entityType: "receipt", entityId: r.id });
      return { id: r.id, receiptNo: num.no, totalPaise: total, balancePaise: await bookingBalanceOf(tx, c.id, firm.id) };
    }),
  );
}

/** Inside Save and deliver's transaction: uses part of the customer's booking balance on this bill. */
export async function useBookingOnSale(tx: Tx, v: { firmId: string; customerId: string; saleId: string; invoiceNo: string; amountPaise: number; date: string; by?: By }) {
  if (!Number.isInteger(v.amountPaise) || v.amountPaise <= 0) return 0;
  await lockCustomer(tx, v.customerId);
  const bal = await bookingBalanceOf(tx, v.customerId, v.firmId);
  if (v.amountPaise > bal) throw new UserFacingError(bal <= 0 ? "This customer has no booking amount in this firm." : `Only ${formatINRShort(bal)} of booking amount is left.`);
  await tx.insert(bookingEntries).values({ firmId: v.firmId, customerId: v.customerId, kind: "USED", amountPaise: -v.amountPaise, entryDate: v.date, forWhat: `Used on ${v.invoiceNo}`, saleId: v.saleId, createdByName: v.by?.name ?? null });
  return v.amountPaise;
}

export async function refundBooking(db: DB, v: { firmId: string; customerId: string; reason: string; lines: PaymentLine[]; date?: string | null }, opts: { by?: By; requestKey?: string | null; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  const date = v.date?.trim() || today;
  if (!ISO.test(date) || date > today) throw new UserFacingError("Please choose a date that isn't in the future.");
  const reason = v.reason.trim().replace(/\s+/g, " ").slice(0, 300);
  if (reason.length < 3) throw new UserFacingError("Please write why the booking amount is refunded.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "booking-refund", async () => {
      const c = await lockCustomer(tx, v.customerId);
      const [firm] = await tx.select().from(firms).where(eq(firms.id, v.firmId));
      if (!firm) throw new UserFacingError("Please choose the firm.");
      await assertOpenMonth(tx, firm.id, date, "This refund");
      const lines = await checkPaymentLines(tx, firm.id, v.lines);
      const total = linesTotal(lines);
      const bal = await bookingBalanceOf(tx, c.id, firm.id);
      if (total > bal) throw new UserFacingError(bal <= 0 ? "This customer has no booking amount in this firm." : `Only ${formatINRShort(bal)} of booking amount can be refunded.`);
      const refundNo = await nextNoteNumber(tx, firm, "RF", date);
      const [r] = await tx.insert(refunds).values({ firmId: firm.id, refundNo, refundedOn: date, customerId: c.id, totalPaise: total, reason: `Booking amount refunded: ${reason}`, lines, createdByName: opts.by?.name ?? null }).returning();
      await tx.insert(bookingEntries).values({ firmId: firm.id, customerId: c.id, kind: "REFUND", amountPaise: -total, entryDate: date, forWhat: reason, refundId: r.id, createdByName: opts.by?.name ?? null });
      await reportActivity(tx, { area: "Sales", action: "booking refund", summary: `Refund ${refundNo}: ${formatINRShort(total)} of booking amount to ${c.companyName} (${reason})`, entityType: "refund", entityId: r.id });
      return { id: r.id, refundNo, totalPaise: total, balancePaise: bal - total };
    }),
  );
}
