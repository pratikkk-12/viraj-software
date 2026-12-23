/**
 * Subsidy cases: a case points to the real bill and the serial on it (never a second bill), money is
 * only linked (never changed), Approved → Make the sale uses the booking amount, every status change
 * is in the history, a double click saves once, and firms and roles are respected.
 */
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import type { CurrentUser } from "@/lib/auth/current-user";
import { VIRAJ_MODULES } from "@/scripts/demo-data";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, isForbidden } from "./viraj-helpers";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
let current: CurrentUser | null = null;
let firmCookie: string | undefined;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => (firmCookie ? { value: firmCookie } : undefined), set: () => {}, delete: () => {} }) }));

afterAll(async () => {
  await pool.end();
});

const as = (role: string, firms: string[] | "all" = "all") => {
  current = dealerUser(role, firms, VIRAJ_MODULES);
};
let n = 0;
const key = () => `subsidy-test-${Date.now()}-${++n}`;
const A = () => import("@/lib/actions/subsidy");
const D = () => import("@/lib/subsidy-data");

describe.skipIf(skip)("Subsidy cases", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let farmer: s.Customer;
  let other: s.Customer;

  /** An available machine unit in a firm (not on any case). */
  async function freeUnit(firmId: string) {
    const r = await db.execute<{ id: string; serial_no: string; item_id: string; sell: string }>(sql`
      select u.id, u.serial_no, u.item_id, i.selling_price_paise as sell from serial_units u join inv_items i on i.id = u.item_id
      where u.firm_id = ${firmId} and u.status = 'AVAILABLE' and i.has_serials
        and not exists (select 1 from subsidy_cases c where c.unit_id = u.id)
      order by u.serial_no limit 1`);
    const u = r.rows[0];
    return { id: u.id, serialNo: u.serial_no, itemId: u.item_id, sellPaise: Number(u.sell) };
  }

  /** A customer bill with one machine, made the normal way. */
  async function billWithMachine(firmId: string, customerId: string) {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const u = await freeUnit(firmId);
    const r = await saveAndDeliverSale(db, { firmId, customerId, lines: [{ itemId: u.itemId, serials: [u.serialNo], ratePaise: u.sellPaise }], by: { name: "Test" } });
    return { saleId: r.id, invoiceNo: r.invoiceNo, unit: u };
  }

  beforeAll(async () => {
    await freshVirajData(db);
    F = await firmsByCode(db);
    const cs = await db.select().from(s.customers).where(sql`${s.customers.mobile} is not null and ${s.customers.deletedAt} is null`).orderBy(s.customers.companyName);
    [farmer, other] = [cs[0], cs[1]];
    firmCookie = F.MB.id;
  }, 180_000);

  it("a case can't point to a serial that isn't on its bill, and a sold serial can't be sold again", async () => {
    as("Owner");
    const { startCaseFromBillAction } = await A();
    const one = await billWithMachine(F.MB.id, farmer.id);
    const two = await billWithMachine(F.MB.id, other.id);
    // Bill one with the unit of bill two: refused.
    const wrong = await startCaseFromBillAction({ saleId: one.saleId, unitId: two.unit.id, scheme: "MahaDBT farm machinery" }, key());
    expect(wrong).toEqual({ ok: false, message: "That serial number isn't on this bill." });
    const before = await db.select().from(s.sales).where(eq(s.sales.id, one.saleId));
    const ok = await startCaseFromBillAction({ saleId: one.saleId, unitId: one.unit.id, scheme: "MahaDBT farm machinery", status: "DOCS_SUBMITTED" }, key());
    expect(ok.ok).toBe(true);
    const [c] = await db.select().from(s.subsidyCases).where(eq(s.subsidyCases.id, ok.ok ? ok.data.id : ""));
    expect(c).toMatchObject({ saleId: one.saleId, unitId: one.unit.id, serialNo: one.unit.serialNo, customerId: farmer.id, status: "DOCS_SUBMITTED", fromOldBill: true });
    expect(c.caseNo).toMatch(/^MB\/SUB\/\d\d-\d\d\/\d{4}$/);
    // Nothing about the bill changed.
    expect(await db.select().from(s.sales).where(eq(s.sales.id, one.saleId))).toEqual(before);
    // The same machine can't get a second case.
    const again = await startCaseFromBillAction({ saleId: one.saleId, unitId: one.unit.id, scheme: "Another" }, key());
    expect(again.ok).toBe(false);

    // "Make the sale" on an Approved case with a serial that's already sold: refused, case unchanged.
    const { createSubsidyCaseAction, moveSubsidyCaseAction } = await A();
    const nc = await createSubsidyCaseAction({ customerId: other.id, itemId: one.unit.itemId, scheme: "MahaDBT farm machinery" }, key());
    if (!nc.ok) throw new Error(nc.message);
    expect((await moveSubsidyCaseAction(nc.data.id, { status: "APPROVED" }, key())).ok).toBe(true);
    const { saveAndDeliverAction } = await import("@/lib/actions/sales");
    const sold = await saveAndDeliverAction({ customerId: other.id, subsidyCaseId: nc.data.id, requestKey: key(), lines: [{ itemId: one.unit.itemId, serials: [one.unit.serialNo], ratePaise: one.unit.sellPaise }] });
    expect(sold.ok).toBe(false);
    if (!sold.ok) expect(sold.message).toMatch(/already sold|just sold/);
    const [still] = await db.select().from(s.subsidyCases).where(eq(s.subsidyCases.id, nc.data.id));
    expect(still).toMatchObject({ status: "APPROVED", saleId: null, unitId: null });
    // A case can't be moved to Machine billed (or later) without its bill.
    const noBill = await moveSubsidyCaseAction(nc.data.id, { status: "DOCS_SUBMITTED" }, key());
    expect(noBill.ok).toBe(false);
  });

  it("Approved, then Make the sale, uses the booking amount; linking money never changes it, and the money box adds up", async () => {
    as("Owner");
    const { takeBooking } = await import("@/db/booking-amount-writer");
    const { createSubsidyCaseAction, moveSubsidyCaseAction, linkSubsidyMoneyAction, subsidyLinkableAction } = await A();
    const u = await freeUnit(F.MB.id);
    const c = await createSubsidyCaseAction({ customerId: farmer.id, itemId: u.itemId, scheme: "MahaDBT farm machinery", applicationNo: "MDBT/2026/1001" }, key());
    if (!c.ok) throw new Error(c.message);
    // The clean order: booking amount when the farmer applies, linked to the case.
    const bank = (await db.select().from(s.bankAccounts).where(eq(s.bankAccounts.firmId, F.MB.id)))[0];
    const b = await takeBooking(db, { firmId: F.MB.id, customerId: farmer.id, forWhat: "Rotavator, subsidy case", lines: [{ mode: "UPI", amountPaise: 10_000_00, bankAccountId: bank.id, reference: "UPI 1234" }] }, { by: { name: "Test" } });
    const offer = await subsidyLinkableAction(c.data.id);
    expect(offer.ok && offer.data.receipts.some((r) => r.id === b.id && r.isBooking)).toBe(true);
    const receiptBefore = await db.select().from(s.receipts).where(eq(s.receipts.id, b.id));
    const linesBefore = await db.select().from(s.receiptLines).where(eq(s.receiptLines.receiptId, b.id));
    const k = key();
    expect((await linkSubsidyMoneyAction(c.data.id, { receiptId: b.id }, k)).ok).toBe(true);
    // Linking (twice, same key) changes nothing about the receipt, and links once.
    expect((await linkSubsidyMoneyAction(c.data.id, { receiptId: b.id }, k)).ok).toBe(true);
    expect(await db.select().from(s.receipts).where(eq(s.receipts.id, b.id))).toEqual(receiptBefore);
    expect(await db.select().from(s.receiptLines).where(eq(s.receiptLines.receiptId, b.id))).toEqual(linesBefore);
    expect(await db.select().from(s.subsidyCaseMoney).where(eq(s.subsidyCaseMoney.caseId, c.data.id))).toHaveLength(1);
    // Already linked: refused for another case too.
    const c2 = await createSubsidyCaseAction({ customerId: farmer.id, itemId: u.itemId, scheme: "Other scheme" }, key());
    if (!c2.ok) throw new Error(c2.message);
    expect((await linkSubsidyMoneyAction(c2.data.id, { receiptId: b.id }, key())).ok).toBe(false);

    // Before Approved, Make the sale is refused by the case.
    const { saveAndDeliverAction } = await import("@/lib/actions/sales");
    const early = await saveAndDeliverAction({ customerId: farmer.id, subsidyCaseId: c.data.id, useBookingPaise: 10_000_00, requestKey: key(), lines: [{ itemId: u.itemId, serials: [u.serialNo], ratePaise: u.sellPaise }] });
    expect(early.ok).toBe(false);
    expect((await db.select().from(s.serialUnits).where(eq(s.serialUnits.id, u.id)))[0].status).toBe("AVAILABLE"); // nothing was billed

    expect((await moveSubsidyCaseAction(c.data.id, { status: "APPROVED" }, key())).ok).toBe(true);
    // The sale form starts with the farmer and machine.
    const { getSaleStart } = await import("@/lib/sales-data");
    const start = await getSaleStart({ subsidy: c.data.id });
    expect(start).toMatchObject({ customer: { id: farmer.id }, productId: u.itemId, subsidy: { id: c.data.id, caseNo: c.data.caseNo } });
    const sale = await saveAndDeliverAction({ customerId: farmer.id, subsidyCaseId: c.data.id, useBookingPaise: 10_000_00, requestKey: key(), lines: [{ itemId: u.itemId, serials: [u.serialNo], ratePaise: u.sellPaise }] });
    if (!sale.ok) throw new Error(sale.message);
    const [after] = await db.select().from(s.subsidyCases).where(eq(s.subsidyCases.id, c.data.id));
    expect(after).toMatchObject({ status: "BILLED", saleId: sale.data.id, unitId: u.id, serialNo: u.serialNo });
    const [bill] = await db.select().from(s.sales).where(eq(s.sales.id, sale.data.id));
    expect(after.machinePricePaise).toBe(bill.totalPaise);
    // The booking amount was used on the bill.
    const used = await db.select().from(s.bookingEntries).where(and(eq(s.bookingEntries.saleId, sale.data.id), eq(s.bookingEntries.kind, "USED")));
    expect(used.map((e) => e.amountPaise)).toEqual([-10_000_00]);

    // The rest is received on the bill, then linked: billed − received + refunded = 0.
    const { receiveSalePayment } = await import("@/db/receipt-writer");
    const rest = bill.totalPaise - 10_000_00;
    const r2 = await receiveSalePayment(db, sale.data.id, { lines: [{ mode: "CASH", amountPaise: rest }] }, { by: { name: "Test" } });
    expect((await linkSubsidyMoneyAction(c.data.id, { receiptId: r2.id }, key())).ok).toBe(true);
    const { getSubsidyCase } = await D();
    const page = (await getSubsidyCase(c.data.id))!;
    expect(page.box).toEqual({ billedPaise: bill.totalPaise, receivedPaise: bill.totalPaise, refundedPaise: 0, balancePaise: 0 });
    expect(page.money.map((m) => m.kind)).toEqual(["BOOKING", "RECEIPT"]);
    expect(page.money[0].lines).toEqual([{ mode: "UPI", amountPaise: 10_000_00, reference: "UPI 1234" }]);

    // The chips: on the customer, the bill and the unit.
    const { subsidyChips } = await D();
    expect((await subsidyChips({ saleId: sale.data.id })).map((x) => x.id)).toEqual([c.data.id]);
    expect((await subsidyChips({ unitIds: [u.id] }))[0]).toMatchObject({ id: c.data.id, href: `/subsidy/${c.data.id}` });
  });

  it("Rejected needs a reason; the booking refund links as money out; status changes are in the history; a double click saves once", async () => {
    as("Owner");
    const { takeBooking, refundBooking } = await import("@/db/booking-amount-writer");
    const { createSubsidyCaseAction, moveSubsidyCaseAction, linkSubsidyMoneyAction, addSubsidyNoteAction } = await A();
    const u = await freeUnit(F.MB.id);
    const k = key();
    const c = await createSubsidyCaseAction({ customerId: other.id, itemId: u.itemId, scheme: "MahaDBT farm machinery", appliedOn: "2026-01-10" }, k);
    const twice = await createSubsidyCaseAction({ customerId: other.id, itemId: u.itemId, scheme: "MahaDBT farm machinery", appliedOn: "2026-01-10" }, k);
    if (!c.ok || !twice.ok) throw new Error("create failed");
    expect(twice.data.id).toBe(c.data.id);
    expect((await moveSubsidyCaseAction(c.data.id, { status: "APPROVED", date: "2026-01-05" }, key()))).toEqual({ ok: false, message: "The date can't be before the date applied." });
    const mk = key();
    expect((await moveSubsidyCaseAction(c.data.id, { status: "APPROVED", date: "2026-01-15" }, mk)).ok).toBe(true);
    expect((await moveSubsidyCaseAction(c.data.id, { status: "APPROVED", date: "2026-01-15" }, mk)).ok).toBe(true);
    expect((await moveSubsidyCaseAction(c.data.id, { status: "REJECTED" }, key())).ok).toBe(false); // no reason
    expect((await moveSubsidyCaseAction(c.data.id, { status: "REJECTED", reason: "Land record didn't match" }, key())).ok).toBe(true);
    const nk = key();
    await addSubsidyNoteAction(c.data.id, "Farmer informed", nk);
    await addSubsidyNoteAction(c.data.id, "Farmer informed", nk);
    const ev = await db.select().from(s.subsidyCaseEvents).where(eq(s.subsidyCaseEvents.caseId, c.data.id));
    expect(ev.filter((e) => e.kind === "STATUS").map((e) => e.message)).toEqual([expect.stringMatching(/^Applied → Approved \(2026-01-15\)/), expect.stringMatching(/^Approved → Rejected .*: Land record didn't match/)]);
    expect(ev.filter((e) => e.kind === "NOTE")).toHaveLength(1);
    expect(ev.filter((e) => e.kind === "CREATED")).toHaveLength(1);
    expect(ev.every((e) => e.byName === "Test Owner")).toBe(true);
    const [row] = await db.select().from(s.subsidyCases).where(eq(s.subsidyCases.id, c.data.id));
    expect(row).toMatchObject({ status: "REJECTED", approvedOn: "2026-01-15", rejectReason: "Land record didn't match" });

    // Rejected: refund the booking amount (existing feature), then link the refund.
    const b = await takeBooking(db, { firmId: F.MB.id, customerId: other.id, forWhat: "Subsidy machine", lines: [{ mode: "CASH", amountPaise: 5_000_00 }] }, { by: { name: "Test" } });
    const f = await refundBooking(db, { firmId: F.MB.id, customerId: other.id, reason: "Subsidy rejected", lines: [{ mode: "CASH", amountPaise: 5_000_00 }] }, { by: { name: "Test" } });
    expect((await linkSubsidyMoneyAction(c.data.id, { receiptId: b.id }, key())).ok).toBe(true);
    expect((await linkSubsidyMoneyAction(c.data.id, { refundId: f.id }, key())).ok).toBe(true);
    const { getSubsidyCase } = await D();
    expect((await getSubsidyCase(c.data.id))!.box).toEqual({ billedPaise: 0, receivedPaise: 5_000_00, refundedPaise: 5_000_00, balancePaise: 0 });
  });

  it("a Branch manager sees only their firm's cases; a Salesperson can't open a case and sees only the chip and status", async () => {
    as("Owner");
    const { createSubsidyCaseAction } = await A();
    const u = await freeUnit(F.B2.id);
    firmCookie = F.B2.id;
    const b2 = await createSubsidyCaseAction({ customerId: farmer.id, itemId: u.itemId, scheme: "MahaDBT farm machinery" }, key());
    firmCookie = F.MB.id;
    const mb = await createSubsidyCaseAction({ customerId: farmer.id, itemId: u.itemId, scheme: "MahaDBT farm machinery" }, key());
    if (!b2.ok || !mb.ok) throw new Error("create failed");
    expect(b2.data.caseNo).toMatch(/^B2\/SUB\//);

    as("Branch manager", [F.B2.id]);
    firmCookie = F.B2.id;
    const { listSubsidyCases, subsidyFilters, getSubsidyCase, subsidyChips } = await D();
    const list = await listSubsidyCases(await subsidyFilters({}));
    expect(list.cases.length).toBeGreaterThan(0);
    expect(list.cases.every((c) => c.firm === F.B2.shortName)).toBe(true);
    expect(await getSubsidyCase(mb.data.id)).toBeNull(); // another firm's case, even by its link
    expect((await getSubsidyCase(b2.data.id))?.canManage).toBe(false); // view only
    const { moveSubsidyCaseAction, createSubsidyCaseAction: create } = await A();
    expect((await moveSubsidyCaseAction(b2.data.id, { status: "APPROVED" }, key())).ok).toBe(false);
    expect((await create({ customerId: farmer.id, itemId: u.itemId, scheme: "x scheme" }, key())).ok).toBe(false);

    as("Salesperson", [F.B2.id]);
    await expect(getSubsidyCase(b2.data.id)).rejects.toSatisfy(isForbidden);
    await expect(subsidyFilters({})).rejects.toSatisfy(isForbidden);
    const chips = await subsidyChips({ customerId: farmer.id });
    expect(chips.length).toBeGreaterThan(0);
    expect(chips.every((c) => c.href === null && !!c.statusLabel)).toBe(true);
    expect((await moveSubsidyCaseAction(b2.data.id, { status: "APPROVED" }, key())).ok).toBe(false);
    firmCookie = F.MB.id;
  });
});
