/**
 * Phase 2 (final features): corrections, returns and credit notes, against the Viraj demo data.
 * Money, stock, linked firms and who may do what: never by editing a saved record.
 */
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/current-user";
import * as s from "@/db/schema";
import { verifyInventory } from "@/db/inv-verify";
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

describe.skipIf(skip)("corrections, returns and credit notes", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let rt5: s.InvItem;
  let oil: s.InvItem;
  let farmer: s.Customer;
  const opts = { today: TODAY };
  const unit = async (sn: string) => (await db.select().from(s.serialUnits).where(eq(s.serialUnits.serialNo, sn)))[0];
  const as = (role: string) => {
    current = dealerUser(role, "all", VIRAJ_MODULES);
  };

  beforeAll(async () => {
    await freshVirajData(db);
  }, 120_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    rt5 = await productByName(db, "Rotavator 5 ft");
    oil = await productByName(db, "Gearbox oil 5 L");
    farmer = (await db.select().from(s.customers).limit(1))[0];
    await db.update(s.firms).set({ gstFiledUpTo: null });
  });

  /** A rotavator sold at Main Branch (with a seller who earns points), half paid. */
  async function rotavatorSale(paidPaise = 0) {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const [u] = await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, F.MB.id), eq(s.serialUnits.status, "AVAILABLE"), eq(s.serialUnits.itemId, rt5.id))).limit(1);
    const [emp] = await db.select().from(s.employees).where(and(eq(s.employees.firmId, F.MB.id), eq(s.employees.isActive, true))).limit(1);
    const sale = await saveAndDeliverSale(db, { firmId: F.MB.id, customerId: farmer.id, invoiceDate: TODAY, soldByEmployeeId: emp?.id ?? null, lines: [{ itemId: rt5.id, serials: [u.serialNo], ratePaise: 78_000_00 }], payments: paidPaise ? [{ mode: "CASH", amountPaise: paidPaise }] : [] }, opts);
    return { sale, serialNo: u.serialNo, emp };
  }
  const pointsOf = async (saleId: string) => Number((await db.execute<{ n: string }>(sql`select coalesce(sum(points), 0) as n from incentives where sale_id = ${saleId}`)).rows[0].n);

  it("cancel bill: unit back to Available, stock back, warranty ended, points taken back, money kept as booking amount; the number stays used", async () => {
    const { cancelBill } = await import("@/db/correction-writer");
    const { saleDue } = await import("@/db/bill-due");
    const { sale, serialNo } = await rotavatorSale(10_000_00);
    expect(await pointsOf(sale.id)).toBeGreaterThan(0);
    await expect(cancelBill(db, sale.id, { reason: "Wrong customer" }, opts)).rejects.toThrow(/Choose Refund or Keep as booking amount/);
    const key = `cancel-${randomUUID()}`;
    const [a, b] = await Promise.all([cancelBill(db, sale.id, { reason: "Wrong customer", money: "BOOKING" }, { ...opts, requestKey: key }), cancelBill(db, sale.id, { reason: "Wrong customer", money: "BOOKING" }, { ...opts, requestKey: key })]);
    expect(a.id).toBe(b.id);
    expect(await unit(serialNo)).toMatchObject({ status: "AVAILABLE", saleId: null, firmId: F.MB.id });
    expect((await db.select().from(s.warranties).where(eq(s.warranties.saleId, sale.id)))[0]).toMatchObject({ endReason: "Bill cancelled" });
    expect(await pointsOf(sale.id)).toBe(0);
    expect((await db.select().from(s.bookingEntries).where(eq(s.bookingEntries.saleId, sale.id))).map((x) => [x.kind, x.amountPaise])).toEqual([["KEPT_FROM_CANCEL", 10_000_00]]);
    expect((await db.select().from(s.sales).where(eq(s.sales.id, sale.id)))[0]).toMatchObject({ status: "CANCELLED", cancelReason: "Wrong customer", invoiceNo: sale.invoiceNo });
    expect(await saleDue(db, sale.id)).toBe(0);
    // The next bill gets a new number.
    const next = await rotavatorSale();
    expect(next.sale.invoiceNo).not.toBe(sale.invoiceNo);
    expect(await verifyInventory(db)).toEqual([]);
  });

  it("cancel bill with a refund: the refund rows must add up; balance stays at zero", async () => {
    const { cancelBill } = await import("@/db/correction-writer");
    const { sale } = await rotavatorSale(5_000_00);
    await expect(cancelBill(db, sale.id, { reason: "Duplicate bill", money: "REFUND", refundLines: [{ mode: "CASH", amountPaise: 4_000_00 }] }, opts)).rejects.toThrow(/add up to/);
    await cancelBill(db, sale.id, { reason: "Duplicate bill", money: "REFUND", refundLines: [{ mode: "CASH", amountPaise: 5_000_00 }] }, opts);
    const [r] = await db.select().from(s.refunds).where(eq(s.refunds.saleId, sale.id));
    expect(r).toMatchObject({ totalPaise: 5_000_00 });
    expect(r.refundNo).toMatch(/^MB\/RF\/26-27\/\d{4}$/);
  });

  it("cancel bill with an e-invoice older than 24 hours is refused with the plain message", async () => {
    const { cancelBill } = await import("@/db/correction-writer");
    const { sale } = await rotavatorSale();
    await db.insert(s.einvoices).values({ saleId: sale.id, firmId: F.MB.id, docType: "INV", docNo: sale.invoiceNo, docDate: TODAY, status: "DONE", irn: "a".repeat(64), ackNo: "112610000000001", ackDate: "2026-11-18 10:00:00" });
    await expect(cancelBill(db, sale.id, { reason: "Wrong customer" }, { ...opts, now: new Date("2026-11-20T10:00:00+05:30") })).rejects.toThrow("The e-invoice is more than 24 hours old, so the bill can't be cancelled. Use a return or price cut (credit note) instead.");
  });

  it("return: credit note number, unit back with warranty ended, points taken back; can't return more than sold; two at once: one succeeds", async () => {
    const { createNote } = await import("@/db/correction-writer");
    const { saleDue } = await import("@/db/bill-due");
    const { sale, serialNo } = await rotavatorSale();
    const [line] = await db.select().from(s.saleLines).where(eq(s.saleLines.saleId, sale.id));
    const input = { saleId: sale.id, kind: "RETURN" as const, reason: "Customer returned it", lines: [{ saleLineId: line.id, serials: [serialNo] }] };
    const results = await Promise.allSettled([createNote(db, input, opts), createNote(db, input, opts)]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    const ok = results.find((r) => r.status === "fulfilled")!.value;
    expect(ok.noteNo).toMatch(/^MB\/CN\/26-27\/\d{4}$/);
    expect(ok.noteNo.length).toBeLessThanOrEqual(16);
    expect(await unit(serialNo)).toMatchObject({ status: "AVAILABLE", firmId: F.MB.id });
    expect((await db.select().from(s.warranties).where(eq(s.warranties.saleId, sale.id)))[0].endReason).toMatch(/^Returned on/);
    expect(await pointsOf(sale.id)).toBe(0);
    expect(await saleDue(db, sale.id)).toBe(0);
    await expect(createNote(db, input, opts)).rejects.toThrow(/already returned/);
    expect(await verifyInventory(db)).toEqual([]);
  });

  it("price cut: GST worked out like the bill, the balance due drops; paid more than the bill comes to needs Refund or booking", async () => {
    const { createNote } = await import("@/db/correction-writer");
    const { saleDue } = await import("@/db/bill-due");
    const { sale } = await rotavatorSale();
    const total = (await db.select().from(s.sales).where(eq(s.sales.id, sale.id)))[0].totalPaise;
    const [line] = await db.select().from(s.saleLines).where(eq(s.saleLines.saleId, sale.id));
    await expect(createNote(db, { saleId: sale.id, kind: "PRICE_CUT", reason: "Agreed discount", lines: [{ saleLineId: line.id, amountPaise: line.taxablePaise + 1 }] }, opts)).rejects.toThrow(/at most/);
    const n = await createNote(db, { saleId: sale.id, kind: "PRICE_CUT", reason: "Agreed discount", lines: [{ saleLineId: line.id, amountPaise: 1_000_00 }] }, opts);
    const gst = Math.round((1_000_00 * Number(line.gstPct)) / 100);
    expect(Math.abs(n.totalPaise - (1_000_00 + gst))).toBeLessThanOrEqual(100);
    expect(await saleDue(db, sale.id)).toBe(total - n.totalPaise);
    // Pay it all, then cut again: the customer has paid more than the bill now comes to.
    const { receiveSalePayment } = await import("@/db/receipt-writer");
    await receiveSalePayment(db, sale.id, { lines: [{ mode: "CASH", amountPaise: total - n.totalPaise }] }, opts);
    await expect(createNote(db, { saleId: sale.id, kind: "PRICE_CUT", reason: "Second discount", lines: [{ saleLineId: line.id, amountPaise: 500_00 }] }, opts)).rejects.toThrow(/Choose Refund or Keep as booking amount/);
    const n2 = await createNote(db, { saleId: sale.id, kind: "PRICE_CUT", reason: "Second discount", lines: [{ saleLineId: line.id, amountPaise: 500_00 }], money: "BOOKING" }, opts);
    expect(n2.excessPaise).toBe(n2.totalPaise);
    expect(await saleDue(db, sale.id)).toBe(0);
  });

  it("RT-102 credit note: from Branch 2 In transit back to Main Branch Available; both firms match, and Branch 2 can't receive it any more", async () => {
    const { createNote } = await import("@/db/correction-writer");
    const { receiveShipment, progress } = await import("@/db/interfirm-writer");
    const u = await unit("RT-102");
    expect(u).toMatchObject({ status: "IN_TRANSIT", toFirmId: F.B2.id });
    const [line] = await db.select().from(s.saleLines).where(and(eq(s.saleLines.saleId, u.saleId!), sql`'RT-102' = any(${s.saleLines.serials})`));
    const before = await progress(db, u.saleId!);
    const n = await createNote(db, { saleId: u.saleId!, kind: "RETURN", reason: "Never sent, stays at Main Branch", lines: [{ saleLineId: line.id, serials: ["RT-102"] }] }, opts);
    expect(n.noteNo).toMatch(/^MB\/CN\/26-27\//);
    expect(await unit("RT-102")).toMatchObject({ status: "AVAILABLE", firmId: F.MB.id, toFirmId: null });
    const [note] = await db.select().from(s.tradeNotes).where(eq(s.tradeNotes.id, n.id));
    expect(note).toMatchObject({ fromTransit: true, buyerFirmId: F.B2.id, money: "NONE" });
    expect((await progress(db, u.saleId!)).sent).toBe(before.sent - 1);
    await expect(receiveShipment(db, { saleId: u.saleId!, firmId: F.B2.id, serials: ["RT-102"] }, opts)).rejects.toThrow(/sent back to Main Branch/);
    // The linked purchase still matches the bill (the note sits on both).
    const [sale] = await db.select().from(s.sales).where(eq(s.sales.id, u.saleId!));
    const [pur] = await db.select().from(s.purchases).where(eq(s.purchases.id, sale.linkedPurchaseId!));
    expect(pur.totalPaise).toBe(sale.totalPaise);
    expect(await verifyInventory(db)).toEqual([]);
  });

  it("stock correction: units Lost then Found, quantity down; stock stays right", async () => {
    const { correctStock } = await import("@/db/correction-writer");
    const [u] = await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, F.MB.id), eq(s.serialUnits.status, "AVAILABLE"), eq(s.serialUnits.itemId, rt5.id))).limit(1);
    await correctStock(db, { firmId: F.MB.id, itemId: rt5.id, reason: "Lost", serials: [u.serialNo] }, opts);
    expect(await unit(u.serialNo)).toMatchObject({ status: "LOST" });
    await correctStock(db, { firmId: F.MB.id, itemId: rt5.id, reason: "Found", serials: [u.serialNo] }, opts);
    expect(await unit(u.serialNo)).toMatchObject({ status: "AVAILABLE" });
    await correctStock(db, { firmId: F.MB.id, itemId: oil.id, reason: "Damaged", direction: "REMOVE", qty: "1" }, opts);
    expect(await verifyInventory(db)).toEqual([]);
  });

  it("reverse receipt: it stops counting and the balance comes back; twice is refused", async () => {
    const { reverseReceipt } = await import("@/db/correction-writer");
    const { saleDue } = await import("@/db/bill-due");
    const { sale } = await rotavatorSale(20_000_00);
    const due = await saleDue(db, sale.id);
    const [r] = await db.select().from(s.receipts).where(eq(s.receipts.saleId, sale.id));
    await reverseReceipt(db, r.id, "Entered twice", opts);
    expect(await saleDue(db, sale.id)).toBe(due + 20_000_00);
    await expect(reverseReceipt(db, r.id, "Entered twice", opts)).rejects.toThrow(/already reversed/);
  });

  it("GST filed up to: nothing can be added or corrected in a locked month; unlocking needs the Owner and a reason", async () => {
    const { createNote, reverseReceipt } = await import("@/db/correction-writer");
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const { sale } = await rotavatorSale(1_000_00);
    await db.update(s.firms).set({ gstFiledUpTo: "2026-11" }).where(eq(s.firms.id, F.MB.id));
    await expect(saveAndDeliverSale(db, { firmId: F.MB.id, customerId: farmer.id, invoiceDate: TODAY, lines: [{ itemId: oil.id, qty: "1", ratePaise: 1_450_00 }] }, opts)).rejects.toThrow(/GST is filed up to November 2026/);
    const [line] = await db.select().from(s.saleLines).where(eq(s.saleLines.saleId, sale.id));
    await expect(createNote(db, { saleId: sale.id, kind: "PRICE_CUT", reason: "Agreed", lines: [{ saleLineId: line.id, amountPaise: 100_00 }] }, opts)).rejects.toThrow(/GST is filed up to/);
    const [r] = await db.select().from(s.receipts).where(eq(s.receipts.saleId, sale.id));
    await expect(reverseReceipt(db, r.id, "Wrong", opts)).rejects.toThrow(/GST is filed up to/);
    // A credit note dated in the next (open) month is fine.
    await createNote(db, { saleId: sale.id, kind: "PRICE_CUT", reason: "Agreed", date: "2026-12-02", lines: [{ saleLineId: line.id, amountPaise: 100_00 }] }, { today: "2026-12-02" });

    const { setGstFiledUpToAction } = await import("@/lib/actions/corrections");
    as("Accounts");
    expect(await setGstFiledUpToAction(F.MB.id, "2026-12")).toEqual({ ok: true, data: null });
    expect(await setGstFiledUpToAction(F.MB.id, "2026-10", "CA asked")).toMatchObject({ ok: false, message: "Only the Owner can unlock a month whose GST is filed." });
    as("Owner");
    expect(await setGstFiledUpToAction(F.MB.id, "2026-10")).toMatchObject({ ok: false, message: "Please write why the month is being unlocked." });
    expect(await setGstFiledUpToAction(F.MB.id, "2026-10", "CA asked to add a missed bill")).toEqual({ ok: true, data: null });
    expect((await db.select().from(s.firms).where(eq(s.firms.id, F.MB.id)))[0].gstFiledUpTo).toBe("2026-10");
  });

  it("a Branch manager can make a customer return but can't cancel bills, cut prices or correct stock", async () => {
    const { cancelBillAction, createNoteAction, correctStockAction } = await import("@/lib/actions/corrections");
    const { sale, serialNo } = await rotavatorSale();
    const [line] = await db.select().from(s.saleLines).where(eq(s.saleLines.saleId, sale.id));
    as("Branch manager");
    expect(await cancelBillAction(sale.id, { reason: "Wrong customer" }, randomUUID())).toMatchObject({ ok: false });
    expect(await createNoteAction(sale.id, { kind: "PRICE_CUT", reason: "Discount", lines: [{ saleLineId: line.id, amountPaise: 100_00 }] }, randomUUID())).toMatchObject({ ok: false, message: expect.stringMatching(/Only the Owner or Accounts/) });
    expect(await correctStockAction({ firmId: F.MB.id, itemId: oil.id, reason: "Damaged", direction: "REMOVE", qty: "1" }, randomUUID())).toMatchObject({ ok: false });
    const key = randomUUID();
    const input = { kind: "RETURN" as const, reason: "Customer returned it", lines: [{ saleLineId: line.id, serials: [serialNo] }] };
    const [a, b] = await Promise.all([createNoteAction(sale.id, input, key), createNoteAction(sale.id, input, key)]);
    expect(a).toMatchObject({ ok: true });
    expect(b).toMatchObject({ ok: true });
    expect(a.ok && b.ok && a.data.id === b.data.id).toBe(true);
    expect(await verifyInventory(db)).toEqual([]);
  });
});
