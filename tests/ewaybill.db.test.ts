/**
 * Phase 3: e-way bills, against the Viraj demo data (Branch 4 is in Karnataka).
 */
import fs from "node:fs";
import path from "node:path";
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

const typeTree = (v: unknown): unknown => (Array.isArray(v) ? [typeTree(v[0])] : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeTree(x)]).sort(([a], [b]) => String(a).localeCompare(String(b)))) : typeof v);

describe.skipIf(skip)("e-way bills", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let oil: s.InvItem;
  let rt5: s.InvItem;
  let farmer: s.Customer;
  let kaFarmer: s.Customer;
  beforeAll(async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await freshVirajData(db);
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    oil = await productByName(db, "Gearbox oil 5 L");
    rt5 = await productByName(db, "Rotavator 5 ft");
    [farmer] = await db.select().from(s.customers).where(eq(s.customers.mobile, "9876500004"));
    [kaFarmer] = await db.select().from(s.customers).where(eq(s.customers.mobile, "9876500011"));
    current = null;
    firmCookie = undefined;
  });

  /** A Main Branch oil sale with GST 0, so the goods value is exactly the rate. */
  async function sale(rupees: number, customer = farmer) {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    return saveAndDeliverSale(db, { firmId: F.MB.id, customerId: customer.id, lines: [{ itemId: oil.id, qty: "1", ratePaise: rupees * 100, gstPct: "0" }] }, { today: TODAY });
  }
  const ewbOf = async (saleId: string) => (await db.select().from(s.ewayBills).where(eq(s.ewayBills.saleId, saleId)))[0];
  const saleRow = async (id: string) => (await db.select().from(s.sales).where(eq(s.sales.id, id)))[0];

  it("Branch 4 is in Karnataka (sample GSTIN); interfirm bills to it use IGST, within Maharashtra CGST + SGST", async () => {
    expect(F.B4).toMatchObject({ stateCode: "29", gstin: expect.stringMatching(/^29/) });
    const rows = await db.select({ buyer: s.sales.buyerFirmId, intra: s.sales.intraState, igst: s.sales.igstPaise, cgst: s.sales.cgstPaise }).from(s.sales).where(eq(s.sales.kind, "INTERFIRM"));
    const toB4 = rows.filter((r) => r.buyer === F.B4.id);
    expect(toB4.length).toBeGreaterThan(0);
    expect(toB4.every((r) => !r.intra && r.igst > 0 && r.cgst === 0)).toBe(true);
    expect(rows.filter((r) => r.buyer === F.B2.id).every((r) => r.intra && r.igst === 0 && r.cgst > 0)).toBe(true);
  });

  it("within Maharashtra: ₹1,00,000 is not needed; ₹1,00,001 is (and the bill says why)", async () => {
    const a = await sale(1_00_000);
    expect(a.ewayBillNeeded).toBe(false);
    expect(await ewbOf(a.id)).toBeUndefined();
    const b = await sale(1_00_001);
    expect(b.ewayBillNeeded).toBe(true);
    expect(await ewbOf(b.id)).toMatchObject({ status: "NEEDED", reason: "E-way bill needed (goods value ₹1,00,001 within Maharashtra)", goodsValuePaise: 1_00_001_00 });
  });

  it("between states: ₹50,000 is not needed; ₹50,001 is; a customer in another state gets IGST", async () => {
    const a = await sale(50_000, kaFarmer);
    expect(a.ewayBillNeeded).toBe(false);
    expect(await saleRow(a.id)).toMatchObject({ intraState: false });
    const b = await sale(50_001, kaFarmer);
    expect(await ewbOf(b.id)).toMatchObject({ status: "NEEDED", reason: "E-way bill needed (goods value ₹50,001 going to Karnataka)" });
    // With GST: IGST only.
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const c = await saveAndDeliverSale(db, { firmId: F.MB.id, customerId: kaFarmer.id, lines: [{ itemId: oil.id, qty: "2", ratePaise: 1_450_00 }] }, { today: TODAY });
    expect(await saleRow(c.id)).toMatchObject({ intraState: false, cgstPaise: 0, sgstPaise: 0, igstPaise: 522_00 });
  });

  it("the limits come from Settings > E-way bill (Owner only), and saved bills keep their decision", async () => {
    const actions = await import("@/lib/actions/ewaybill");
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    expect(await actions.saveEwbLimitsAction({ interStateRupees: 60_000, states: [{ stateCode: "27", rupees: 1_00_000 }] })).toMatchObject({ ok: false, message: expect.stringMatching(/^You don't have permission/) });
    const before = await sale(55_000, kaFarmer);
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    expect(await actions.saveEwbLimitsAction({ interStateRupees: 60_000, states: [{ stateCode: "27", rupees: 1_00_000 }] })).toMatchObject({ ok: true });
    expect((await sale(55_000, kaFarmer)).ewayBillNeeded).toBe(false);
    expect((await ewbOf(before.id))?.status).toBe("NEEDED");
    expect(await actions.saveEwbLimitsAction({ interStateRupees: 50_000, states: [{ stateCode: "27", rupees: 1_00_000 }] })).toMatchObject({ ok: true });
  });

  it("the file has the official sample's fields and value types, sale values only; problems are refused in plain words first", async () => {
    const actions = await import("@/lib/actions/ewaybill");
    const { createRetailCustomer } = await import("@/db/sale-writer");
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    // No PIN code, no distance, a wrong vehicle number.
    const noPin = await createRetailCustomer(db, { name: "Test Farmer", mobile: "9876511111", village: "Supe", type: "FARMER" });
    const b = await sale(1_20_000, noPin);
    expect(await actions.saveEwbDetailsAction(b.id, { distanceKm: 30, vehicleNo: "MH12" })).toMatchObject({ ok: false, message: "Vehicle number looks wrong (example: MH12AB1234)" });
    const first = await actions.downloadEwbFileAction([b.id]);
    expect(first).toMatchObject({ ok: false });
    if (!first.ok) {
      expect(first.message).toContain("Customer PIN code missing");
      expect(first.message).toContain("Distance missing (in km)");
    }
    expect((await ewbOf(b.id)).status).toBe("NEEDED");
    // Fixed: downloads, and the bill shows File downloaded.
    await db.update(s.customers).set({ pincode: "412304" }).where(eq(s.customers.id, noPin.id));
    expect(await actions.saveEwbDetailsAction(b.id, { distanceKm: 30, vehicleNo: "mh 42 ab 1234" })).toMatchObject({ ok: true });
    const r = await actions.downloadEwbFileAction([b.id]);
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    const file = JSON.parse(r.data.json);
    const sample = JSON.parse(fs.readFileSync(path.join(__dirname, "../docs/ewaybill/sample.json"), "utf8"));
    expect(typeTree({ ...file, billLists: [file.billLists[0]] })).toEqual(typeTree({ ...sample, billLists: [sample.billLists[0]] }));
    expect(file.billLists[0]).toMatchObject({ docNo: (await saleRow(b.id)).invoiceNo, toGstin: "URP", toPincode: 412304, fromPincode: 413102, vehicleNo: "MH42AB1234", transDistance: 30, totInvValue: 120000 });
    expect(file.billLists[0].itemList[0]).toMatchObject({ qtyUnit: "CAN", hsnCode: "2710", taxableAmount: 120000 });
    // Sale values only: the purchase rate of the oil (₹1,050) is nowhere in the file.
    expect(r.data.json).not.toMatch(/\b1050\b/);
    expect((await ewbOf(b.id)).status).toBe("FILE_DOWNLOADED");
  });

  it("the number must be 12 digits; a double click on Enter e-way bill number saves once; cancelled on the site, then a new number", async () => {
    const actions = await import("@/lib/actions/ewaybill");
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    const b = await sale(1_10_000);
    expect(await actions.enterEwbNumberAction(b.id, { ewbNo: "18123456789", madeOn: TODAY, validTill: TODAY }, "ewb-key-short-1")).toMatchObject({ ok: false, message: expect.stringContaining("12 digits") });
    const v = { ewbNo: "1812 3456 7890", madeOn: TODAY, validTill: TODAY };
    const [x, y] = await Promise.all([actions.enterEwbNumberAction(b.id, v, "ewb-key-double-1"), actions.enterEwbNumberAction(b.id, v, "ewb-key-double-1")]);
    expect(x).toMatchObject({ ok: true, data: { ewbNo: "181234567890" } });
    expect(y).toMatchObject({ ok: true, data: { ewbNo: "181234567890" } });
    expect(await ewbOf(b.id)).toMatchObject({ status: "MADE", ewbNo: "181234567890" });
    // A different click (new key) is refused: it already has a number.
    expect(await actions.enterEwbNumberAction(b.id, v, "ewb-key-double-2")).toMatchObject({ ok: false, message: expect.stringContaining("already has e-way bill no. 1812 3456 7890") });
    // The same number on another bill is refused.
    const other = await sale(1_10_000);
    expect(await actions.enterEwbNumberAction(other.id, v, "ewb-key-other-1")).toMatchObject({ ok: false, message: expect.stringContaining("already on another bill") });
    // Printed on the invoice.
    const sales = await import("@/lib/sales-data");
    expect((await sales.getInvoiceView(b.id))?.ewayBillNo).toBe("1812 3456 7890");
    // Cancelled on the site (a reason is needed), then a new number.
    expect(await actions.cancelEwbAction(b.id, "")).toMatchObject({ ok: false });
    expect(await actions.cancelEwbAction(b.id, "Wrong vehicle number")).toMatchObject({ ok: true });
    expect(await ewbOf(b.id)).toMatchObject({ status: "CANCELLED", ewbNo: null, cancelledNos: [expect.objectContaining({ ewbNo: "181234567890", reason: "Wrong vehicle number" })] });
    expect((await sales.getInvoiceView(b.id))?.ewayBillNo).toBeNull();
    expect(await actions.enterEwbNumberAction(b.id, { ...v, ewbNo: "181234567891" }, "ewb-key-new-1")).toMatchObject({ ok: true });
    // The bill itself never changed.
    const { totalPaise, invoiceNo } = await saleRow(b.id);
    expect({ totalPaise, invoiceNo }).toEqual({ totalPaise: b.totalPaise, invoiceNo: b.invoiceNo });
  });

  it("a bill older than 180 days is refused with the plain message", async () => {
    const actions = await import("@/lib/actions/ewaybill");
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    const b = await sale(1_05_000);
    await db.execute(sql`update sales set invoice_date = ${TODAY}::date - 200 where id = ${b.id}`);
    const r = await actions.downloadEwbFileAction([b.id]);
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining("more than 180 days old, so the e-way bill site won't accept it") });
    expect(await actions.enterEwbNumberAction(b.id, { ewbNo: "181200000777", madeOn: TODAY, validTill: TODAY }, "ewb-key-old-1")).toMatchObject({ ok: false, message: expect.stringContaining("more than 180 days old") });
  });

  it("interfirm dispatch is blocked without a number; Not needed needs the permission and a reason", async () => {
    const { finaliseInterfirmSale, dispatchInterfirmSale } = await import("@/db/interfirm-writer");
    const actions = await import("@/lib/actions/ewaybill");
    const free = (await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, F.MB.id), eq(s.serialUnits.status, "AVAILABLE"), eq(s.serialUnits.itemId, rt5.id)))).slice(0, 1);
    const fin = await finaliseInterfirmSale(db, { sellerFirmId: F.MB.id, buyerFirmId: F.B4.id, lines: [{ itemId: rt5.id, serials: free.map((u) => u.serialNo), ratePaise: 64_000_00 }], requestKey: "ewb-interfirm-1" }, { today: TODAY });
    expect(fin.ewayBillNeeded).toBe(true);
    expect((await saleRow(fin.id)).igstPaise).toBeGreaterThan(0);
    await expect(dispatchInterfirmSale(db, fin.id, { vehicleNo: "MH42T7781" }, { today: TODAY })).rejects.toThrow("Add the e-way bill number before dispatch.");
    // As the action: the same message.
    const { dispatchInterfirmAction } = await import("@/lib/actions/interfirm");
    current = dealerUser("Interfirm billing", [F.MB.id], VIRAJ_MODULES);
    firmCookie = F.MB.id;
    expect(await dispatchInterfirmAction(fin.id, { vehicleNo: "MH42T7781" }, "ewb-dispatch-key-1")).toMatchObject({ ok: false, message: "Add the e-way bill number before dispatch." });
    // Interfirm billing and Branch managers can't mark it Not needed; Owner and Accounts can, with a reason.
    expect(await actions.markEwbNotNeededAction(fin.id, "Own vehicle")).toMatchObject({ ok: false, message: expect.stringMatching(/^You don't have permission/) });
    current = dealerUser("Branch manager", "all", VIRAJ_MODULES);
    expect(await actions.markEwbNotNeededAction(fin.id, "Own vehicle")).toMatchObject({ ok: false, message: expect.stringMatching(/^You don't have permission/) });
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    expect(await actions.markEwbNotNeededAction(fin.id, " ")).toMatchObject({ ok: false, message: "Please give the reason it isn't needed." });
    expect(await actions.markEwbNotNeededAction(fin.id, "Sample: goods moved by the buyer's own transport")).toMatchObject({ ok: true });
    expect(await ewbOf(fin.id)).toMatchObject({ status: "NOT_NEEDED", notNeededReason: "Sample: goods moved by the buyer's own transport" });
    await expect(dispatchInterfirmSale(db, fin.id, { vehicleNo: "MH42T7781" }, { today: TODAY })).resolves.toMatchObject({ deliveryNo: expect.any(String) });
  });

  it("someone without the permission or the firm can't touch e-way bills; the list shows only open bills of the firms in view", async () => {
    const actions = await import("@/lib/actions/ewaybill");
    const data = await import("@/lib/ewaybill-data");
    const b = await sale(1_02_000);
    current = dealerUser("Salesperson", [F.MB.id], VIRAJ_MODULES);
    expect(await actions.saveEwbDetailsAction(b.id, { distanceKm: 10 })).toMatchObject({ ok: false, message: expect.stringMatching(/^You don't have permission/) });
    current = dealerUser("Branch manager", [F.B3.id], VIRAJ_MODULES);
    expect(await actions.saveEwbDetailsAction(b.id, { distanceKm: 10 })).toMatchObject({ ok: false, message: expect.stringContaining("belongs to Main Branch") });
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    firmCookie = F.MB.id;
    const list = await data.listEwbToMake();
    expect(list.some((r) => r.saleId === b.id)).toBe(true);
    expect(list.every((r) => ["NEEDED", "FILE_DOWNLOADED", "CANCELLED"].includes(r.status))).toBe(true);
    expect(await data.ewbToMakeCount()).toBe(list.length);
    firmCookie = F.B3.id;
    expect((await data.listEwbToMake()).some((r) => r.saleId === b.id)).toBe(false);
  });

  it("the demo has e-way bills in every status", async () => {
    const rows = await db.select({ status: s.ewayBills.status, n: sql<number>`count(*)::int` }).from(s.ewayBills).groupBy(s.ewayBills.status);
    const by = Object.fromEntries(rows.map((r) => [r.status, r.n]));
    for (const st of ["NEEDED", "FILE_DOWNLOADED", "MADE", "CANCELLED", "NOT_NEEDED"]) expect(by[st], st).toBeGreaterThan(0);
  });
});
