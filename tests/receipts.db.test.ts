/**
 * Phase 1: firm bank accounts and split payments (receipts), against the Viraj demo data.
 */
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/current-user";
import * as s from "@/db/schema";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, productByName } from "./viraj-helpers";
import { VIRAJ_MODULES } from "@/scripts/demo-data";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
let current: CurrentUser | null = null;
let firmCookie: string | undefined;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (n: string) => (n === "erpone_firm" && firmCookie ? { value: firmCookie } : undefined), set: () => {}, delete: () => {} }) }));

const TODAY = "2026-11-20";
afterAll(async () => {
  await pool.end();
});

describe.skipIf(skip)("split payments and firm bank accounts", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let oil: s.InvItem;
  let farmer: s.Customer;
  let sbi: s.BankAccount;
  let hdfc: s.BankAccount;
  beforeAll(async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await freshVirajData(db);
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    oil = await productByName(db, "Gearbox oil 5 L");
    [farmer] = await db.select().from(s.customers).where(eq(s.customers.mobile, "9876500004"));
    [sbi] = await db.select().from(s.bankAccounts).where(and(eq(s.bankAccounts.firmId, F.MB.id), eq(s.bankAccounts.nickname, "SBI Current")));
    [hdfc] = await db.select().from(s.bankAccounts).where(and(eq(s.bankAccounts.firmId, F.MB.id), eq(s.bankAccounts.nickname, "HDFC Current")));
  });

  /** A Main Branch oil sale (no serial numbers needed), with nothing paid. */
  async function bill(cans = 10, payments: import("@/lib/payment-modes").PaymentLine[] | null = null) {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    return saveAndDeliverSale(db, { firmId: F.MB.id, customerId: farmer.id, lines: [{ itemId: oil.id, qty: String(cans), ratePaise: 1_450_00 }], payments }, { today: TODAY });
  }

  it("Save and deliver with Cash + UPI + NEFT: one receipt in the firm's series, three lines that add up exactly in paise", async () => {
    const r0 = await bill(10); // ₹17,110 (₹14,500 + 18%)
    expect(r0.totalPaise).toBe(17_110_00);
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const { receiptsOfSale } = await import("@/db/receipt-writer");
    const r = await saveAndDeliverSale(
      db,
      {
        firmId: F.MB.id,
        customerId: farmer.id,
        lines: [{ itemId: oil.id, qty: "10", ratePaise: 1_450_00 }],
        payments: [
          { mode: "CASH", amountPaise: 5_000_33 },
          { mode: "UPI", amountPaise: 4_109_67, bankAccountId: sbi.id },
          { mode: "NEFT", amountPaise: 8_000_00, bankAccountId: hdfc.id, reference: "UTR 88123" },
        ],
      },
      { today: TODAY },
    );
    expect(r.receiptNo).toMatch(/^MB\/RCT\/2026-27\/\d{4}$/);
    const [rec] = await receiptsOfSale(db, r.id);
    expect(rec.totalPaise).toBe(17_110_00);
    expect(rec.lines.map((l) => [l.mode, l.amountPaise])).toEqual([["CASH", 5_000_33], ["UPI", 4_109_67], ["NEFT", 8_000_00]]);
    expect(rec.lines.reduce((a, l) => a + l.amountPaise, 0)).toBe(r.totalPaise);
  });

  it("saving with no payment is allowed (the full amount is due); a later receipt can't go over what is due", async () => {
    const { receiveSalePayment } = await import("@/db/receipt-writer");
    const r = await bill(10);
    expect(await db.select().from(s.receipts).where(eq(s.receipts.saleId, r.id))).toHaveLength(0);
    await receiveSalePayment(db, r.id, { lines: [{ mode: "CASH", amountPaise: 17_110_00 - 18_000_0 }] }, { today: TODAY });
    await expect(receiveSalePayment(db, r.id, { lines: [{ mode: "CASH", amountPaise: 18_000_1 }] }, { today: TODAY })).rejects.toThrow("Only ₹1,800 is due on this bill.");
    await receiveSalePayment(db, r.id, { lines: [{ mode: "CASH", amountPaise: 18_000_0 }] }, { today: TODAY });
    await expect(receiveSalePayment(db, r.id, { lines: [{ mode: "CASH", amountPaise: 100 }] }, { today: TODAY })).rejects.toThrow(/fully paid/);
  });

  it("two people receiving the last balance at the same moment: one succeeds, the other gets the plain message", async () => {
    const { receiveSalePayment } = await import("@/db/receipt-writer");
    const r = await bill(10);
    await receiveSalePayment(db, r.id, { lines: [{ mode: "CASH", amountPaise: 17_110_00 - 18_000_00 / 10 }] }, { today: TODAY });
    const due = 1_800_00;
    const both = await Promise.allSettled([
      receiveSalePayment(db, r.id, { lines: [{ mode: "UPI", amountPaise: due, bankAccountId: sbi.id }] }, { today: TODAY }),
      receiveSalePayment(db, r.id, { lines: [{ mode: "CASH", amountPaise: due }] }, { today: TODAY }),
    ]);
    expect(both.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const no = both.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(String(no.reason.message)).toMatch(/Nothing is due on this bill: it is fully paid\.|Only ₹[\d,]+ is due on this bill\./);
    const [{ n }] = (await db.execute<{ n: string }>(sql`select coalesce(sum(total_paise), 0) as n from receipts where sale_id = ${r.id}`)).rows;
    expect(Number(n)).toBe(r.totalPaise);
  });

  it("a double click with the same request key makes one receipt", async () => {
    const { receiveSalePayment } = await import("@/db/receipt-writer");
    const r = await bill(4);
    const key = `test-receipt-${Date.now()}`;
    const go = () => receiveSalePayment(db, r.id, { lines: [{ mode: "CASH", amountPaise: 1_000_00 }] }, { today: TODAY, requestKey: key });
    const [a, b] = await Promise.all([go(), go()]);
    expect(a.receiptNo).toBe(b.receiptNo);
    expect(await db.select().from(s.receipts).where(eq(s.receipts.saleId, r.id))).toHaveLength(1);
  });

  it("Cash with a bank account is refused; RTGS or NEFT without a reference is refused; another firm's or a switched-off account is refused", async () => {
    const { receiveSalePayment } = await import("@/db/receipt-writer");
    const { setBankAccountActive } = await import("@/db/bank-account-writer");
    const r = await bill(4);
    const pay = (l: import("@/lib/payment-modes").PaymentLine) => receiveSalePayment(db, r.id, { lines: [l] }, { today: TODAY });
    await expect(pay({ mode: "CASH", amountPaise: 100, bankAccountId: sbi.id })).rejects.toThrow(/Cash doesn't go into a bank account/);
    await expect(pay({ mode: "RTGS", amountPaise: 100, bankAccountId: sbi.id })).rejects.toThrow(/UTR number for RTGS/);
    await expect(pay({ mode: "NEFT", amountPaise: 100, bankAccountId: sbi.id })).rejects.toThrow(/UTR number for NEFT/);
    await expect(pay({ mode: "UPI", amountPaise: 100 })).rejects.toThrow(/which bank account/);
    await expect(pay({ mode: "BANK", amountPaise: 100 })).rejects.toThrow(/payment mode/);
    const [b2] = await db.select().from(s.bankAccounts).where(eq(s.bankAccounts.firmId, F.B2.id));
    await expect(pay({ mode: "UPI", amountPaise: 100, bankAccountId: b2.id })).rejects.toThrow(/doesn't belong to this firm/);
    await setBankAccountActive(db, hdfc.id, false);
    await expect(pay({ mode: "NEFT", amountPaise: 100, bankAccountId: hdfc.id, reference: "UTR 1" })).rejects.toThrow(/HDFC Current is switched off/);
    await setBankAccountActive(db, hdfc.id, true);
    expect(await db.select().from(s.receipts).where(eq(s.receipts.saleId, r.id))).toHaveLength(0);
  });

  it("bank accounts: at most one 'Print on invoice' per firm; Receive payment and bank account changes are checked on the server", async () => {
    const { saveBankAccount } = await import("@/db/bank-account-writer");
    const actions = await import("@/lib/actions/receipts");
    await saveBankAccount(db, F.MB.id, hdfc.id, { ...hdfc, printOnInvoice: true });
    const printed = await db.select().from(s.bankAccounts).where(and(eq(s.bankAccounts.firmId, F.MB.id), eq(s.bankAccounts.printOnInvoice, true)));
    expect(printed.map((a) => a.nickname)).toEqual(["HDFC Current"]);
    await saveBankAccount(db, F.MB.id, sbi.id, { ...sbi, printOnInvoice: true });
    current = dealerUser("Salesperson", [F.MB.id], VIRAJ_MODULES);
    expect(await actions.saveBankAccountAction(F.MB.id, null, { nickname: "X", bankName: "Y", accountNo: "123456", ifsc: "SBIN0000001" })).toMatchObject({ ok: false, message: expect.stringMatching(/^You don't have permission/) });
    expect(await actions.setBankAccountActiveAction(sbi.id, false)).toMatchObject({ ok: false, message: expect.stringMatching(/^You don't have permission/) });
    current = dealerUser("Warranty desk", "all", VIRAJ_MODULES);
    const r = await bill(2);
    expect(await actions.receivePaymentAction(r.id, [{ mode: "CASH", amountPaise: 100 }], "test-key-warranty-1")).toMatchObject({ ok: false, message: expect.stringMatching(/^You don't have permission/) });
    // A Branch 2 salesperson can't receive money on a Main Branch bill (they can't see it).
    current = dealerUser("Salesperson", [F.B2.id], VIRAJ_MODULES);
    expect(await actions.receivePaymentAction(r.id, [{ mode: "CASH", amountPaise: 100 }], "test-key-b2-sales-1")).toMatchObject({ ok: false });
    current = dealerUser("Salesperson", [F.MB.id], VIRAJ_MODULES);
    expect(await actions.receivePaymentAction(r.id, [{ mode: "CASH", amountPaise: 100 }], "test-key-mb-sales-1")).toMatchObject({ ok: true });
    current = null;
  });

  it("full account numbers never reach a Salesperson's pages, search or Excel: only the invoice PDF's bank block", async () => {
    const sales = await import("@/lib/sales-data");
    const receipts = await import("@/lib/receipts-data");
    const { paymentsWorkbook } = await import("@/lib/payments-excel");
    const numbers = (await db.select().from(s.bankAccounts)).map((a) => a.accountNo);
    const noFull = (text: string) => {
      for (const n of numbers) expect(text, n).not.toContain(n);
    };
    // A paid Main Branch bill with a UPI line into SBI Current.
    const r = await bill(3, [{ mode: "UPI", amountPaise: 5_133_00, bankAccountId: sbi.id, reference: "UPI 1" }]);
    current = dealerUser("Salesperson", [F.MB.id], VIRAJ_MODULES);
    firmCookie = F.MB.id;
    const detail = await sales.getSale(r.id);
    expect(JSON.stringify(detail)).toContain("SBI Current ••4417");
    noFull(JSON.stringify(detail));
    noFull(JSON.stringify(await sales.getSaleFormData()));
    noFull(JSON.stringify(await sales.listSales("")));
    noFull(JSON.stringify(await sales.searchRetailCustomers(farmer.mobile ?? "")));
    const list = await receipts.listPaymentsReceived(await receipts.paymentFilters({ from: "2025-01-01", to: TODAY }));
    expect(list.rows.length).toBeGreaterThan(0);
    noFull(JSON.stringify(list));
    const xlsx = Buffer.from(await paymentsWorkbook(list).xlsx.writeBuffer());
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx as unknown as ArrayBuffer);
    const cells: string[] = [];
    wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => cells.push(String(c.value ?? "")))));
    expect(cells.join("|")).toContain("••4417");
    noFull(cells.join("|"));
    const receipt = await receipts.getReceiptView(detail!.receipts[0].id);
    noFull(JSON.stringify(receipt));
    expect(receipt).toMatchObject({ balanceAfterPaise: 0, totalPaise: 5_133_00 });
    // The invoice PDF's bank block: the full number, for the customer to pay into.
    const v = await sales.getInvoiceView(r.id);
    expect(v?.bank).toMatchObject({ accountNo: "39201144417", ifsc: "SBIN0000418", upiId: "virajmb@sbi" });
    current = null;
    firmCookie = undefined;
  });

  it("old one-line payments are moved into receipts with one line each, once; the old bank mode becomes 'Bank transfer (old entry)'", async () => {
    const { moveOldPayments, receiptsOfSale } = await import("@/db/receipt-writer");
    const r = await bill(5);
    await db.insert(s.salePayments).values([
      { saleId: r.id, firmId: F.MB.id, mode: "BANK", amountPaise: 4_000_00, reference: "NEFT 7788", receivedOn: "2026-11-01", createdByName: "Rahul More" },
      { saleId: r.id, firmId: F.MB.id, mode: "CASH", amountPaise: 1_000_00, reference: null, receivedOn: "2026-11-02", createdByName: "Rahul More" },
    ]);
    expect((await moveOldPayments(db)).moved).toBe(2);
    expect((await moveOldPayments(db)).moved).toBe(0);
    const rs = await receiptsOfSale(db, r.id);
    expect(rs.map((x) => [x.receivedOn, x.totalPaise, x.lines.length, x.lines[0].mode, x.lines[0].bankAccountId, x.lines[0].reference, x.receivedByName])).toEqual([
      ["2026-11-01", 4_000_00, 1, "OLD_BANK", null, "NEFT 7788", "Rahul More"],
      ["2026-11-02", 1_000_00, 1, "CASH", null, null, "Rahul More"],
    ]);
    const { modeLabel } = await import("@/lib/payment-modes");
    expect(modeLabel(rs[0].lines[0].mode)).toBe("Bank transfer (old entry)");
    expect(rs.every((x) => /^MB\/RCT\//.test(x.receiptNo))).toBe(true);
  });

  it("the demo story's sales have receipts (some split, some part paid) and the dashboard splits Received into Cash, UPI and Bank", async () => {
    const { getDashboard } = await import("@/lib/dealer-data");
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    firmCookie = undefined;
    const d = await getDashboard({ from: "2025-01-01", to: TODAY });
    expect(d.cards.receivedCashPaise).toBeGreaterThan(0);
    expect(d.cards.receivedUpiPaise).toBeGreaterThan(0);
    expect(d.cards.receivedBankPaise).toBeGreaterThan(0);
    expect(d.cards.balanceDuePaise).toBeGreaterThan(0);
    const split = await db.execute<{ n: string }>(sql`select count(*) as n from receipts r where (select count(*) from receipt_lines l where l.receipt_id = r.id) > 1`);
    expect(Number(split.rows[0].n)).toBeGreaterThan(0);
    current = null;
  });
});
