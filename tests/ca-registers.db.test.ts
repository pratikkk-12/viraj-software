/**
 * Phase 3 (final features): CA registers. Totals match the bills, notes and receipts to the paisa;
 * cancelled bills show as Cancelled; only ca.export can download; the CA role saves nothing.
 */
import { eq, sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/current-user";
import * as s from "@/db/schema";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, productByName } from "./viraj-helpers";
import { VIRAJ_MODULES } from "@/scripts/demo-data";
import { DEALER_ROLES } from "@/lib/auth/permissions";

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

/** A sheet's column total (the bold "Total" row), by header. */
function total(ws: ExcelJS.Worksheet, header: string) {
  const col = (ws.getRow(1).values as unknown[]).indexOf(header);
  let t: number | null = null;
  ws.eachRow((r) => {
    const v = r.values as unknown[];
    if (v.includes("Total")) t = Number(v[col] ?? 0);
  });
  return t ?? 0;
}

describe.skipIf(skip)("CA registers", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  const from = "2026-11-01";
  const to = "2026-11-30";

  beforeAll(async () => {
    await freshVirajData(db);
  }, 120_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
  });

  it("totals match the bills, credit notes and receipts to the paisa; cancelled bills are listed as Cancelled at 0", async () => {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const { cancelBill, createNote } = await import("@/db/correction-writer");
    const oil = await productByName(db, "Gearbox oil 5 L");
    const [farmer] = await db.select().from(s.customers).limit(1);
    const a = await saveAndDeliverSale(db, { firmId: F.MB.id, customerId: farmer.id, invoiceDate: TODAY, lines: [{ itemId: oil.id, qty: "3", ratePaise: 1_450_00 }], payments: [{ mode: "CASH", amountPaise: 1_000_00 }] }, { today: TODAY });
    const b = await saveAndDeliverSale(db, { firmId: F.MB.id, customerId: farmer.id, invoiceDate: TODAY, lines: [{ itemId: oil.id, qty: "1", ratePaise: 1_450_00 }] }, { today: TODAY });
    await cancelBill(db, b.id, { reason: "Wrong customer" }, { today: TODAY });
    const [line] = await db.select().from(s.saleLines).where(eq(s.saleLines.saleId, a.id));
    await createNote(db, { saleId: a.id, kind: "RETURN", reason: "One can back", date: TODAY, lines: [{ saleLineId: line.id, qty: "1" }] }, { today: TODAY });

    const { caRegisters, caWorkbook } = await import("@/lib/ca-registers");
    const p = { firmIds: [F.MB.id], from, to, withPayroll: false };
    const d = await caRegisters(db, p);
    const wb = caWorkbook(d, p, { who: "Test", at: "now", brand: "Test" });
    const one = async (q: ReturnType<typeof sql>) => Number((await db.execute<{ n: string }>(q)).rows[0].n) / 100;

    expect(total(wb.getWorksheet("Sales")!, "Invoice total")).toBeCloseTo(await one(sql`select coalesce(sum(total_paise), 0) as n from sales where firm_id = ${F.MB.id} and status = 'FINAL' and invoice_date between ${from} and ${to}`), 2);
    expect(total(wb.getWorksheet("Credit and debit notes")!, "Note total")).toBeCloseTo(-(await one(sql`select coalesce(sum(total_paise), 0) as n from trade_notes where firm_id = ${F.MB.id} and note_type = 'CREDIT' and note_date between ${from} and ${to}`)), 2);
    expect(total(wb.getWorksheet("Receipts")!, "Amount")).toBeCloseTo(
      (await one(sql`select coalesce(sum(total_paise), 0) as n from receipts where firm_id = ${F.MB.id} and reversed_at is null and received_on between ${from} and ${to}`)) - (await one(sql`select coalesce(sum(total_paise), 0) as n from refunds where firm_id = ${F.MB.id} and refunded_on between ${from} and ${to}`)),
      2,
    );
    // The cancelled bill is there, marked Cancelled, at 0.
    const sales = wb.getWorksheet("Sales")!;
    const header = sales.getRow(1).values as unknown[];
    let found = false;
    sales.eachRow((r) => {
      const v = r.values as unknown[];
      if (v[header.indexOf("Invoice no")] === b.invoiceNo) {
        found = true;
        expect(v[header.indexOf("Status")]).toBe("Cancelled");
        expect(v[header.indexOf("Invoice total")]).toBe(0);
      }
    });
    expect(found).toBe(true);
    // HSN summary: bills less credit notes, same taxable value as the two registers together.
    const salesTaxable = total(sales, "Taxable value");
    const notesTaxable = total(wb.getWorksheet("Credit and debit notes")!, "Taxable value");
    expect(total(wb.getWorksheet("HSN summary")!, "Taxable value")).toBeCloseTo(salesTaxable + notesTaxable, 2);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Read me", "Sales", "Credit and debit notes", "Purchases", "Expenses", "Receipts", "Stock summary", "HSN summary"]);
  });

  it("salaries and advances are left out of the expense register without payroll.view", async () => {
    const { caRegisters } = await import("@/lib/ca-registers");
    const all = { firmIds: [F.MB.id], from: "2026-01-01", to: TODAY };
    const without = await caRegisters(db, { ...all, withPayroll: false });
    const withPay = await caRegisters(db, { ...all, withPayroll: true });
    expect(without.expenses.some((e) => e.category === "Salary")).toBe(false);
    expect(withPay.expenses.some((e) => e.category === "Salary")).toBe(true);
  });

  it("only ca.export downloads: Salesperson and Branch manager are refused, the CA gets the workbook", async () => {
    const { GET } = await import("@/app/api/ca/export/route");
    const url = `http://localhost/api/ca/export?firm=all&from=${from}&to=${to}`;
    for (const role of ["Salesperson", "Branch manager", "Service man"]) {
      current = dealerUser(role, "all", VIRAJ_MODULES);
      expect((await GET(new Request(url))).status, role).toBe(403);
    }
    current = dealerUser("CA", "all", VIRAJ_MODULES);
    const res = await GET(new Request(url));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toMatch(/spreadsheetml/);
  });

  it("the CA role is read only: none of its permissions saves anything", () => {
    const ca = DEALER_ROLES.find((r) => r.name === "CA")!;
    expect(ca.permissions).toContain("ca.export");
    for (const p of ["sales.create", "payments.receive", "corrections.manage", "returns.create", "gst_lock.manage", "expenses.create", "expenses.approve", "purchases.manage", "inventory.adjust", "payroll.view", "payroll.manage"]) expect(ca.permissions, p).not.toContain(p);
  });
});
