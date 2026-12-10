/**
 * Phase 5 (final features): statements. The running balance equals bills − receipts − credit notes
 * + debit notes (+ refunds) for any range, with the right opening balance; both firms see the same
 * firm-to-firm balance, matching the dashboard; days overdue; who may open which statement.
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

describe.skipIf(skip)("statements", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  const opts = { today: TODAY };

  beforeAll(async () => {
    await freshVirajData(db);
  }, 120_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
  });

  it("customer: closing balance = what the bills still owe − booking balance; opening + rows = closing for any range", async () => {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const { createNote, cancelBill } = await import("@/db/correction-writer");
    const { takeBooking, bookingBalanceOf } = await import("@/db/booking-amount-writer");
    const { customerStatement } = await import("@/lib/statements");
    const { dueSql } = await import("@/db/bill-due");
    const oil = await productByName(db, "Gearbox oil 5 L");
    const [c] = await db.select().from(s.customers).where(sql`${s.customers.mobile} is not null`).limit(1);
    await takeBooking(db, { firmId: F.MB.id, customerId: c.id, forWhat: "Cultivator", lines: [{ mode: "CASH", amountPaise: 3_000_00 }], date: "2026-11-02" }, opts);
    const a = await saveAndDeliverSale(db, { firmId: F.MB.id, customerId: c.id, invoiceDate: "2026-11-05", lines: [{ itemId: oil.id, qty: "4", ratePaise: 1_450_00 }], payments: [{ mode: "CASH", amountPaise: 2_000_00 }], useBookingPaise: 1_000_00 }, opts);
    const [line] = await db.select().from(s.saleLines).where(eq(s.saleLines.saleId, a.id));
    await createNote(db, { saleId: a.id, kind: "RETURN", reason: "One can back", date: "2026-11-10", lines: [{ saleLineId: line.id, qty: "1" }] }, opts);
    const b = await saveAndDeliverSale(db, { firmId: F.MB.id, customerId: c.id, invoiceDate: "2026-11-12", lines: [{ itemId: oil.id, qty: "1", ratePaise: 1_450_00 }], payments: [{ mode: "CASH", amountPaise: 500_00 }] }, opts);
    await cancelBill(db, b.id, { reason: "Wrong customer", money: "BOOKING" }, opts);

    const st = await customerStatement(db, c.id, F.MB.id, "2000-01-01", "2099-12-31");
    const [{ due }] = (await db.execute<{ due: string }>(sql`select coalesce(sum(${dueSql("s")}), 0) as due from sales s where s.kind = 'RETAIL' and s.customer_id = ${c.id} and s.firm_id = ${F.MB.id}`)).rows;
    expect(st.closingPaise).toBe(Number(due) - (await bookingBalanceOf(db, c.id, F.MB.id)));
    expect(st.openingPaise).toBe(0);
    // Any range: opening + debits − credits = closing, and the opening is everything before the range.
    const part = await customerStatement(db, c.id, F.MB.id, "2026-11-06", "2026-11-11");
    const before = await customerStatement(db, c.id, F.MB.id, "2000-01-01", "2026-11-05");
    expect(part.openingPaise).toBe(before.closingPaise);
    expect(part.openingPaise + part.rows.reduce((x, r) => x + r.debitPaise - r.creditPaise, 0)).toBe(part.closingPaise);
    expect(part.rows.map((r) => r.what)).toEqual(["Credit note"]);
    expect(st.rows.some((r) => r.what === "Cancelled" && r.no === b.invoiceNo)).toBe(true);
    expect(st.rows.some((r) => r.what === "Booking amount used" && r.debitPaise === 0 && r.creditPaise === 0)).toBe(true);
  });

  it("firm to firm: both firms see the same balance (opposite sides), matching the dashboard and what is owed", async () => {
    const { firmStatement } = await import("@/lib/statements");
    const { owedBetween } = await import("@/db/interfirm-pay-writer");
    const ab = await firmStatement(db, F.MB.id, F.B2.id, "2000-01-01", "2099-12-31");
    const ba = await firmStatement(db, F.B2.id, F.MB.id, "2000-01-01", "2099-12-31");
    expect(ab.closingPaise).toBe(-ba.closingPaise);
    expect(ab.closingPaise).toBe((await owedBetween(db, F.B2.id, F.MB.id)) - (await owedBetween(db, F.MB.id, F.B2.id)));
  });

  it("overdue: days overdue from the oldest unpaid bill; fully paid customers aren't listed", async () => {
    const { overdueCustomers } = await import("@/lib/statements");
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const oil = await productByName(db, "Gearbox oil 5 L");
    const [base] = await db.select().from(s.customers).limit(1);
    const { id: _id, ...copy } = base;
    void _id;
    const [c] = await db.insert(s.customers).values({ ...copy, companyName: "Overdue Test Farmer", mobile: "9000000099" }).returning();
    await saveAndDeliverSale(db, { firmId: F.B3.id, customerId: c.id, invoiceDate: "2026-09-21", lines: [{ itemId: oil.id, qty: "1", ratePaise: 1_450_00 }] }, { today: "2026-09-21" });
    const rows = await overdueCustomers(db, [F.B3.id], TODAY);
    expect(rows.find((r) => r.customerId === c.id)).toMatchObject({ daysOverdue: 60, bills: 1 });
    expect(rows.every((r) => r.duePaise > 0)).toBe(true);
  });

  it("a Salesperson can open a customer statement but not a firm-to-firm one", async () => {
    const { statementPage } = await import("@/lib/statements-data");
    const [c] = await db.select().from(s.customers).limit(1);
    current = dealerUser("Salesperson", [F.MB.id], VIRAJ_MODULES);
    const page = await statementPage({ customer: c.id, from: "2026-01-01", to: TODAY });
    expect(page.kind).toBe("customer");
    await expect(statementPage({ a: F.MB.id, b: F.B2.id, from: "2026-01-01", to: TODAY })).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;403" });
    const { GET } = await import("@/app/api/statements/route");
    expect((await GET(new Request(`http://localhost/api/statements?a=${F.MB.id}&b=${F.B2.id}&from=2026-01-01&to=${TODAY}&format=xlsx`))).status).toBe(403);
    current = dealerUser("Interfirm billing", [F.MB.id], VIRAJ_MODULES);
    expect((await GET(new Request(`http://localhost/api/statements?a=${F.MB.id}&b=${F.B2.id}&from=2026-01-01&to=${TODAY}&format=xlsx`))).status).toBe(200);
    void randomUUID;
  });
});
