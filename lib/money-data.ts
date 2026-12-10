/** Interfirm payments and booking amounts, for pages. */
import "server-only";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { bookingBalanceOf } from "@/db/booking-amount-writer";
import { openInterfirmBills } from "@/db/interfirm-pay-writer";
import { bankAccounts, bookingEntries, firms, interfirmPayments } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { need } from "@/lib/auth/guard";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";

const label = (a: { nickname: string; accountNo: string }) => `${a.nickname} (…${a.accountNo.slice(-4)})`;

/** "Pay another firm": the paying firm (the one on screen), what it owes each other firm, and bank accounts. */
export async function interfirmPayForm() {
  await connection();
  const me = await need(["interfirm.pay"]);
  const ctx = await getFirmContext();
  const payer = ctx.current;
  if (!payer) return { payer: null, firms: [], payments: [] };
  const others = (await db.select().from(firms).where(eq(firms.isActive, true)).orderBy(asc(firms.sortOrder))).filter((f) => f.id !== payer.id);
  const accs = await db.select().from(bankAccounts).where(and(eq(bankAccounts.isActive, true), inArray(bankAccounts.firmId, [payer.id, ...others.map((f) => f.id)]))).orderBy(asc(bankAccounts.nickname));
  const list = await Promise.all(
    others.map(async (f) => {
      const bills = await openInterfirmBills(db, payer.id, f.id);
      return { id: f.id, shortName: f.shortName, owedPaise: bills.reduce((a, b) => a + b.duePaise, 0), bills, banks: accs.filter((a) => a.firmId === f.id).map((a) => ({ id: a.id, label: label(a) })) };
    }),
  );
  const payments = await db
    .select()
    .from(interfirmPayments)
    .where(or(eq(interfirmPayments.payerFirmId, payer.id), eq(interfirmPayments.payeeFirmId, payer.id)))
    .orderBy(desc(interfirmPayments.createdAt))
    .limit(20);
  const name = new Map([[payer.id, payer.shortName], ...others.map((f) => [f.id, f.shortName] as [string, string])]);
  return {
    payer: { id: payer.id, shortName: payer.shortName, banks: accs.filter((a) => a.firmId === payer.id).map((a) => ({ id: a.id, label: label(a) })) },
    firms: list,
    payments: payments.map((p) => ({ id: p.id, paymentNo: p.paymentNo, paidOn: p.paidOn, from: name.get(p.payerFirmId) ?? "", to: name.get(p.payeeFirmId) ?? "", amountPaise: p.amountPaise, mode: p.mode, reference: p.reference, bills: p.bills.map((b) => b.invoiceNo), by: p.createdByName })),
    canPay: can(me, "interfirm.pay") && firmAllowed(me, payer.id),
  };
}

/** Booking amounts of a customer in each firm the person may use (customer page and the sale form), with bank accounts for the payment rows. */
export async function bookingBalances(customerId: string) {
  await connection();
  const me = await need(["bookings.manage", "sales.create", "customers.view"]);
  const empty = { firms: [] as { firmId: string; firm: string; balancePaise: number; banks: { id: string; label: string }[]; entries: { id: string; kind: string; amountPaise: number; date: string; forWhat: string | null; by: string | null }[] }[], canTake: false, canRefund: false };
  if (!/^[0-9a-f-]{36}$/i.test(customerId)) return empty;
  const ctx = await getFirmContext();
  const rows = await db.select({ firmId: bookingEntries.firmId }).from(bookingEntries).where(eq(bookingEntries.customerId, customerId));
  const firmIds = [...new Set([...rows.map((r) => r.firmId), ...ctx.inView])].filter((f) => firmAllowed(me, f));
  const canTake = can(me, "bookings.manage");
  const accs = firmIds.length ? await db.select().from(bankAccounts).where(and(eq(bankAccounts.isActive, true), inArray(bankAccounts.firmId, firmIds))).orderBy(desc(bankAccounts.printOnInvoice), asc(bankAccounts.nickname)) : [];
  for (const f of ctx.firms.filter((x) => firmIds.includes(x.id))) {
    const entries = await db.select().from(bookingEntries).where(and(eq(bookingEntries.customerId, customerId), eq(bookingEntries.firmId, f.id))).orderBy(asc(bookingEntries.createdAt));
    empty.firms.push({ firmId: f.id, firm: f.shortName, balancePaise: await bookingBalanceOf(db, customerId, f.id), banks: accs.filter((a) => a.firmId === f.id).map((a) => ({ id: a.id, label: label(a) })), entries: entries.map((e) => ({ id: e.id, kind: e.kind, amountPaise: e.amountPaise, date: e.entryDate, forWhat: e.forWhat, by: e.createdByName })) });
  }
  return { ...empty, canTake, canRefund: can(me, "corrections.manage") };
}
