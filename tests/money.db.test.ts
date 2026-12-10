/**
 * Phase 4 (final features): interfirm payments (both firms in one transaction, oldest bills first,
 * never more than owed) and booking amounts (taken, used on a bill, refunded; never below zero).
 */
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/current-user";
import * as s from "@/db/schema";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, productByName } from "./viraj-helpers";
import { VIRAJ_MODULES } from "@/scripts/demo-data";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
let current: CurrentUser | null = null;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));

const TODAY = "2026-11-20";
afterAll(async () => {
  await pool.end();
});

describe.skipIf(skip)("interfirm payments and booking amounts", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  const opts = { today: TODAY };
  const bank = async (firmId: string) => (await db.select().from(s.bankAccounts).where(eq(s.bankAccounts.firmId, firmId)).limit(1))[0].id;

  beforeAll(async () => {
    await freshVirajData(db);
  }, 120_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
  });

  it("one payment updates both firms together, oldest bills first; the dashboard balance drops by the same amount; a double click pays once", async () => {
    const { payFirm, openInterfirmBills, owedBetween } = await import("@/db/interfirm-pay-writer");
    const before = await owedBetween(db, F.B2.id, F.MB.id);
    expect(before).toBeGreaterThan(0);
    const bills = await openInterfirmBills(db, F.B2.id, F.MB.id);
    const amount = bills[0].duePaise + 1_000_00 <= before ? bills[0].duePaise + 1_000_00 : before;
    const v = { payerFirmId: F.B2.id, payeeFirmId: F.MB.id, amountPaise: amount, mode: "RTGS" as const, fromBankAccountId: await bank(F.B2.id), toBankAccountId: await bank(F.MB.id), reference: "UTR123456", date: TODAY };
    const key = `pay-${randomUUID()}`;
    const [a, b] = await Promise.all([payFirm(db, v, { ...opts, requestKey: key }), payFirm(db, v, { ...opts, requestKey: key })]);
    expect(a.id).toBe(b.id);
    expect(a.paymentNo).toMatch(/^B2\/PAY\/2026-27\/\d{4}$/);
    expect(a.bills[0]).toMatchObject({ saleId: bills[0].id, amountPaise: bills[0].duePaise });
    // The receiving firm's receipts, linked and with the same reference.
    const rs = await db.select().from(s.receipts).where(eq(s.receipts.interfirmPaymentId, a.id));
    expect(rs.reduce((x, r) => x + r.totalPaise, 0)).toBe(amount);
    expect(rs.every((r) => r.firmId === F.MB.id)).toBe(true);
    const lines = await db.select().from(s.receiptLines).where(eq(s.receiptLines.receiptId, rs[0].id));
    expect(lines[0]).toMatchObject({ reference: "UTR123456", bankAccountId: await bank(F.MB.id) });
    expect(await owedBetween(db, F.B2.id, F.MB.id)).toBe(before - amount);
    // The dashboard's "Branch 2 owes Main Branch" goes down by the same amount.
    const { dueSql } = await import("@/db/bill-due");
    const [{ n }] = (await db.execute<{ n: string }>(sql`select coalesce(sum(${dueSql("s")}), 0) as n from sales s where s.kind = 'INTERFIRM' and s.status = 'FINAL' and s.firm_id = ${F.MB.id} and s.buyer_firm_id = ${F.B2.id}`)).rows;
    expect(Number(n)).toBe(before - amount);
  });

  it("can't pay more than owed: “More than owed by ₹X”, nothing saved", async () => {
    const { payFirm, owedBetween } = await import("@/db/interfirm-pay-writer");
    const owed = await owedBetween(db, F.B2.id, F.MB.id);
    const count = async () => (await db.select({ n: sql<number>`count(*)::int` }).from(s.interfirmPayments))[0].n;
    const n0 = await count();
    await expect(payFirm(db, { payerFirmId: F.B2.id, payeeFirmId: F.MB.id, amountPaise: owed + 500_00, mode: "CASH" }, opts)).rejects.toThrow("More than owed by ₹500");
    expect(await count()).toBe(n0);
  });

  it("booking amount: taken, used on a sale (balance and balance due drop by the same amount), can't use or refund more than the balance", async () => {
    const { takeBooking, refundBooking, bookingBalanceOf } = await import("@/db/booking-amount-writer");
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const { saleDue } = await import("@/db/bill-due");
    const [farmer] = await db.select().from(s.customers).where(sql`${s.customers.mobile} is not null`).limit(1);
    const start = await bookingBalanceOf(db, farmer.id, F.MB.id);
    const t = await takeBooking(db, { firmId: F.MB.id, customerId: farmer.id, forWhat: "Rotavator 7 ft, delivery after harvest", lines: [{ mode: "CASH", amountPaise: 5_000_00 }] }, opts);
    expect(t.balancePaise).toBe(start + 5_000_00);
    const [r] = await db.select().from(s.receipts).where(eq(s.receipts.id, t.id));
    expect(r).toMatchObject({ isBooking: true, customerId: farmer.id, saleId: null });

    const oil = await productByName(db, "Gearbox oil 5 L");
    const line = { itemId: oil.id, qty: "2", ratePaise: 1_450_00 };
    await expect(saveAndDeliverSale(db, { firmId: F.MB.id, customerId: farmer.id, invoiceDate: TODAY, lines: [line], useBookingPaise: start + 6_000_00 }, opts)).rejects.toThrow(/at most the bill total|booking amount is left/);
    const sale = await saveAndDeliverSale(db, { firmId: F.MB.id, customerId: farmer.id, invoiceDate: TODAY, lines: [line], useBookingPaise: 2_000_00 }, opts);
    expect(await bookingBalanceOf(db, farmer.id, F.MB.id)).toBe(start + 3_000_00);
    expect(await saleDue(db, sale.id)).toBe(sale.totalPaise - 2_000_00);

    await expect(refundBooking(db, { firmId: F.MB.id, customerId: farmer.id, reason: "Changed his mind", lines: [{ mode: "CASH", amountPaise: start + 3_000_01 }] }, opts)).rejects.toThrow(/can be refunded/);
    const rf = await refundBooking(db, { firmId: F.MB.id, customerId: farmer.id, reason: "Changed his mind", lines: [{ mode: "CASH", amountPaise: 3_000_00 }] }, opts);
    expect(rf.balancePaise).toBe(start);
    expect(rf.refundNo).toMatch(/^MB\/RF\/26-27\//);
  });

  it("two people using the last of a booking amount at once: only one succeeds", async () => {
    const { takeBooking, bookingBalanceOf } = await import("@/db/booking-amount-writer");
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const [c] = await db.select().from(s.customers).where(sql`not exists (select 1 from booking_entries b where b.customer_id = ${s.customers.id})`).limit(1);
    await takeBooking(db, { firmId: F.MB.id, customerId: c.id, forWhat: "Cultivator", lines: [{ mode: "CASH", amountPaise: 1_000_00 }] }, opts);
    const oil = await productByName(db, "Gearbox oil 5 L");
    const sell = () => saveAndDeliverSale(db, { firmId: F.MB.id, customerId: c.id, invoiceDate: TODAY, lines: [{ itemId: oil.id, qty: "1", ratePaise: 1_450_00 }], useBookingPaise: 1_000_00 }, opts);
    const results = await Promise.allSettled([sell(), sell()]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect(await bookingBalanceOf(db, c.id, F.MB.id)).toBe(0);
  });

  it("a Salesperson never sees interfirm payments: the action and the page refuse", async () => {
    const { payFirmAction } = await import("@/lib/actions/money");
    current = dealerUser("Salesperson", [F.B2.id], VIRAJ_MODULES);
    expect(await payFirmAction({ payerFirmId: F.B2.id, payeeFirmId: F.MB.id, amountPaise: 100, mode: "CASH" }, randomUUID())).toMatchObject({ ok: false });
    const { interfirmPayForm } = await import("@/lib/money-data");
    await expect(interfirmPayForm()).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;403" });
    const { listInterfirm } = await import("@/lib/interfirm-data");
    await expect(listInterfirm()).rejects.toBeTruthy();
  });
});
