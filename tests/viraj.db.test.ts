/**
 * Viraj Agro acceptance tests (brief section 17), against the dealer demo data.
 */
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/current-user";
import * as s from "@/db/schema";
import { verifyInventory } from "@/db/inv-verify";
import { createSupplierPurchase } from "@/db/purchase-writer";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, isForbidden, productByName } from "./viraj-helpers";
import { VIRAJ_MODULES } from "@/scripts/demo-data";

const skip = !!process.env.SKIP_DB_TESTS;
/** An Available unit of a firm (the demo story moves and sells units, so tests pick one). */
async function availableUnit(firmId: string) {
  const [u] = await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, firmId), eq(s.serialUnits.status, "AVAILABLE"))).orderBy(s.serialUnits.serialNo).limit(1);
  return u;
}
const { db, pool } = testDb();
let current: CurrentUser | null = null;
let firmCookie: string | undefined;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (n: string) => (n === "erpone_firm" && firmCookie ? { value: firmCookie } : undefined), set: () => {}, delete: () => {} }) }));

const TODAY = "2026-11-20";
const opts = { today: TODAY };
afterAll(async () => {
  await pool.end();
});

describe.skipIf(skip)("Viraj Agro: products, serial numbers and supplier purchases", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let rt5: s.InvItem;
  let oil: s.InvItem;
  let supplierId: string;
  const as = (role: string, firms: (keyof typeof F)[] | "all") => {
    current = dealerUser(role, firms === "all" ? "all" : firms.map((c) => F[c].id), VIRAJ_MODULES);
    firmCookie = undefined;
  };
  beforeAll(async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await freshVirajData(db);
  }, 120_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    rt5 = await productByName(db, "Rotavator 5 ft");
    oil = await productByName(db, "Gearbox oil 5 L");
    supplierId = (await db.select().from(s.invSuppliers))[0].id;
  });

  it("their worked example, step 1: Main Branch bought RT-101 and RT-102 at ₹60,000 each", async () => {
    const [p] = await db.select().from(s.purchases).where(eq(s.purchases.purchaseNo, "MB/PUR/2025-26/0001"));
    expect(p).toMatchObject({ firmId: F.MB.id, taxablePaise: 120_000_00, igstPaise: 14_400_00, intraState: false, totalPaise: 134_400_00 });
    const [l] = await db.select().from(s.purchaseLines).where(eq(s.purchaseLines.purchaseId, p.id));
    expect(l).toMatchObject({ qty: "2.000", ratePaise: 60_000_00, serials: ["RT-101", "RT-102"] });
    const units = await db.select().from(s.serialUnits).where(eq(s.serialUnits.purchaseId, p.id));
    expect(units.map((u) => u.serialNo).sort()).toEqual(["RT-101", "RT-102"]);
    expect(await verifyInventory(db)).toEqual([]);
  });

  it("a supplier purchase needs exactly one distinct serial per unit, unique per product across the group", async () => {
    const base = { firmId: F.B2.id, supplierId, supplierInvoiceNo: "T/1", supplierInvoiceDate: TODAY };
    await expect(createSupplierPurchase(db, { ...base, lines: [{ itemId: rt5.id, qty: "2", ratePaise: 60_000_00, serials: ["T-1"] }] }, opts)).rejects.toThrow(/2 units need 2 serial numbers, one for each \(1 entered\)/);
    await expect(createSupplierPurchase(db, { ...base, lines: [{ itemId: rt5.id, qty: "2", ratePaise: 60_000_00, serials: ["T-1", "t-1"] }] }, opts)).rejects.toThrow(/T-1 is entered twice/);
    // RT-101 belongs to Main Branch: still refused in Branch 2 (unique across the whole group).
    await expect(createSupplierPurchase(db, { ...base, lines: [{ itemId: rt5.id, qty: "1", ratePaise: 60_000_00, serials: ["RT-101"] }] }, opts)).rejects.toThrow(/RT-101 is already recorded/);
    await expect(createSupplierPurchase(db, { ...base, lines: [{ itemId: oil.id, qty: "1", ratePaise: 1_000_00, serials: ["X"] }] }, opts)).rejects.toThrow(/counted by quantity/);
    await expect(createSupplierPurchase(db, { ...base, lines: [{ itemId: rt5.id, qty: "1.5", ratePaise: 60_000_00, serials: ["T-9"] }] }, opts)).rejects.toThrow(/whole units/);
  });

  it("units are created Available in the buying firm, linked to the purchase; quantity items go up as before", async () => {
    const r = await createSupplierPurchase(
      db,
      { firmId: F.B3.id, supplierId, supplierInvoiceNo: "T/2", supplierInvoiceDate: TODAY, lines: [{ itemId: rt5.id, qty: "2", ratePaise: 61_000_00, serials: ["T-201", "T-202"] }, { itemId: oil.id, qty: "10", ratePaise: 1_050_00 }] },
      opts,
    );
    expect(r.purchaseNo).toMatch(/^B3\/PUR\/2026-27\/\d{4}$/);
    const units = await db.select().from(s.serialUnits).where(eq(s.serialUnits.purchaseId, r.id));
    expect(units.map((u) => [u.serialNo, u.status, u.firmId])).toEqual([
      ["T-201", "AVAILABLE", F.B3.id],
      ["T-202", "AVAILABLE", F.B3.id],
    ]);
    const ev = await db.select().from(s.unitEvents).where(eq(s.unitEvents.unitId, units[0].id));
    expect(ev[0]).toMatchObject({ kind: "PURCHASED", firmId: F.B3.id, refNo: r.purchaseNo });
    expect(ev[0].restricted).toMatchObject({ ratePaise: 61_000_00 });
    expect(await verifyInventory(db)).toEqual([]);
  });

  it("never double-posts: the same request twice, or at the same moment, saves one purchase", async () => {
    const input = { firmId: F.B4.id, supplierId, supplierInvoiceNo: "T/3", supplierInvoiceDate: TODAY, requestKey: "test-purchase-key-0001", lines: [{ itemId: rt5.id, qty: "1", ratePaise: 60_000_00, serials: ["T-301"] }] };
    const [a, b] = await Promise.all([createSupplierPurchase(db, input, opts), createSupplierPurchase(db, input, opts)]);
    expect(a.id).toBe(b.id);
    const again = await createSupplierPurchase(db, input, opts);
    expect(again).toMatchObject({ id: a.id, repeat: true });
    expect((await db.select().from(s.purchases).where(eq(s.purchases.supplierInvoiceNo, "T/3"))).length).toBe(1);
    expect((await db.select().from(s.serialUnits).where(eq(s.serialUnits.serialNo, "T-301"))).length).toBe(1);
  });

  it("the unit page: sales staff never get the purchase rate, supplier or supplier invoice; Owner and Accounts do", async () => {
    const { getUnitPage } = await import("@/lib/units-data");
    as("Salesperson", ["MB"]);
    const mbUnit = await availableUnit(F.MB.id);
    const sp = (await getUnitPage(mbUnit.serialNo.toLowerCase())).units[0];
    expect(sp).toMatchObject({ serialNo: mbUnit.serialNo, costPaise: null, purchaseId: null });
    expect(sp.actions).toMatchObject({ sell: true, interfirm: false, receive: false });
    const bought = sp.timeline.find((e) => e.kind === "PURCHASED")!;
    expect(bought).toMatchObject({ restricted: null, refNo: null, refId: null });
    expect(JSON.stringify(sp)).not.toMatch(new RegExp(`Kisan|KI\\/20|${mbUnit.costPaise}`));

    as("Owner", "all");
    const ow = (await getUnitPage(mbUnit.serialNo)).units[0];
    expect(ow.costPaise).toBe(mbUnit.costPaise);
    expect(ow.timeline.find((e) => e.kind === "PURCHASED")!.restricted).toMatchObject({ supplier: expect.stringMatching(/Kisan/), ratePaise: mbUnit.costPaise });

    as("Stock receipt", ["B2"]);
    const rc = (await getUnitPage("RT-101")).units[0];
    expect(JSON.stringify(rc)).not.toMatch(/Kisan|KI\/20|6000000|6500000/);
    expect(rc.actions.sell).toBe(false);
  });

  it("purchases and suppliers by direct address: the no-access page for sales, branch manager and receipt staff", async () => {
    const data = await import("@/lib/units-data");
    const inv = await import("@/lib/inventory-data");
    const [p] = await db.select().from(s.purchases).limit(1);
    for (const [role, firms] of [["Salesperson", ["B2"]], ["Branch manager", ["B3"]], ["Stock receipt", ["B2"]]] as const) {
      as(role, [...firms]);
      for (const call of [() => data.getPurchase(p.id), () => data.listPurchases(), () => inv.listInvSuppliers(), () => inv.getInvSupplier(supplierId)]) {
        const e = await call().then(() => null, (x) => x);
        expect(isForbidden(e), `${role}`).toBe(true);
      }
    }
    as("Accounts", "all");
    expect((await data.getPurchase(p.id))?.purchaseNo).toBe(p.purchaseNo);
  });

  it("stock screens follow the firm: Branch 2 staff see Branch 2 stock without costs or suppliers", async () => {
    const inv = await import("@/lib/inventory-data");
    as("Salesperson", ["B2"]);
    const items = await inv.listInvItems();
    const r = items.find((i) => i.name === "Rotavator 5 ft")!;
    const [b2] = await db.select().from(s.invStock).where(and(eq(s.invStock.firmId, F.B2.id), eq(s.invStock.itemId, rt5.id)));
    expect(r.qty).toBe(b2.qtyOnHand);
    expect(r).toMatchObject({ avgCost: null, valuePaise: null, preferredSupplierName: null });
    const docs = await inv.listInvDocuments();
    expect(docs.every((d) => d.firm === "Branch 2")).toBe(true);
    expect(docs.every((d) => d.supplier === null && d.billNo === null && d.valueInPaise === null)).toBe(true);
    // A Main Branch record by its address is "not found" for Branch 2.
    const [mbDoc] = await db.select().from(s.invDocuments).where(eq(s.invDocuments.firmId, F.MB.id)).limit(1);
    expect(await inv.getInvDocument(mbDoc.id)).toBeNull();
  });
});

describe.skipIf(skip)("Viraj Agro: interfirm sale (their #1 priority)", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let rt5: s.InvItem;
  let oil: s.InvItem;
  beforeAll(async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await freshVirajData(db);
  }, 120_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    rt5 = await productByName(db, "Rotavator 5 ft");
    oil = await productByName(db, "Gearbox oil 5 L");
  });
  const unit = async (serial: string) => (await db.select().from(s.serialUnits).where(eq(s.serialUnits.serialNo, serial)))[0];
  const stock = async (firm: string, itemId: string) => (await db.select().from(s.invStock).where(and(eq(s.invStock.firmId, firm), eq(s.invStock.itemId, itemId))))[0];

  it("their worked example: RT-101 received at Branch 2 (and then sold), RT-102 still In transit", async () => {
    expect(await unit("RT-101")).toMatchObject({ status: "SOLD", firmId: F.B2.id, costPaise: 65_000_00 });
    expect(await unit("RT-102")).toMatchObject({ status: "IN_TRANSIT", firmId: F.MB.id, toFirmId: F.B2.id });
    const [sale] = await db.select().from(s.sales).where(and(eq(s.sales.kind, "INTERFIRM"), eq(s.sales.invoiceDate, "2026-01-05")));
    expect(sale.invoiceNo).toBe("MB/2025-26/0001");
    const { progress } = await import("@/db/interfirm-writer");
    expect((await progress(db, sale.id)).receivedText).toBe("1 of 2 received");
  });

  it("finalise creates exactly one linked purchase with the same rates, discounts, taxes, quantities and serials, even when sent twice at once or retried", async () => {
    const { finaliseInterfirmSale } = await import("@/db/interfirm-writer");
    const free = (await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, F.MB.id), eq(s.serialUnits.status, "AVAILABLE"), eq(s.serialUnits.itemId, rt5.id)))).slice(0, 2);
    const input = {
      sellerFirmId: F.MB.id,
      buyerFirmId: F.B3.id,
      requestKey: "test-interfirm-finalise-01",
      lines: [
        { itemId: rt5.id, serials: free.map((u) => u.serialNo), ratePaise: 65_000_00, discountPaise: 1_000_00 },
        { itemId: oil.id, qty: "4", ratePaise: 1_200_00 },
      ],
    };
    const [a, b] = await Promise.all([finaliseInterfirmSale(db, input, opts), finaliseInterfirmSale(db, input, opts)]);
    expect(a.id).toBe(b.id);
    const retry = await finaliseInterfirmSale(db, input, opts); // after a timeout: the same key
    expect(retry).toMatchObject({ id: a.id, repeat: true });
    const [sale] = await db.select().from(s.sales).where(eq(s.sales.id, a.id));
    const ps = await db.select().from(s.purchases).where(eq(s.purchases.sourceSaleId, a.id));
    expect(ps.length).toBe(1);
    const p = ps[0];
    expect(sale).toMatchObject({ linkStatus: "OK", linkedPurchaseId: p.id, invoiceNo: a.invoiceNo });
    expect(p).toMatchObject({ firmId: F.B3.id, sellerFirmId: F.MB.id, supplierInvoiceNo: sale.invoiceNo, supplierInvoiceDate: sale.invoiceDate });
    for (const k of ["taxablePaise", "discountPaise", "cgstPaise", "sgstPaise", "igstPaise", "roundOffPaise", "totalPaise", "intraState"] as const) expect(p[k], k).toEqual(sale[k]);
    const sl = await db.select().from(s.saleLines).where(eq(s.saleLines.saleId, a.id)).orderBy(s.saleLines.lineNo);
    const pl = await db.select().from(s.purchaseLines).where(eq(s.purchaseLines.purchaseId, p.id)).orderBy(s.purchaseLines.lineNo);
    const strip = (l: Record<string, unknown>) => Object.fromEntries(Object.entries(l).filter(([k]) => !["id", "saleId", "purchaseId"].includes(k)));
    expect(pl.map(strip)).toEqual(sl.map(strip));
    expect(pl[0]).toMatchObject({ qty: "2.000", ratePaise: 65_000_00, discountPaise: 1_000_00, taxablePaise: 129_000_00, cgstPaise: 7_740_00, sgstPaise: 7_740_00, serials: free.map((u) => u.serialNo) });
    // Units are reserved for the buyer, nothing has moved in stock yet.
    expect(await unit(free[0].serialNo)).toMatchObject({ status: "RESERVED", toFirmId: F.B3.id, saleId: a.id });
  });

  it("only Available units of the selling firm are accepted, with the plain reason", async () => {
    const { finaliseInterfirmSale } = await import("@/db/interfirm-writer");
    const base = { sellerFirmId: F.MB.id, buyerFirmId: F.B4.id };
    await expect(finaliseInterfirmSale(db, { ...base, lines: [{ itemId: rt5.id, serials: ["RT-102"], ratePaise: 65_000_00 }] }, opts)).rejects.toThrow("RT-102 is in transit to Branch 2.");
    await expect(finaliseInterfirmSale(db, { ...base, lines: [{ itemId: rt5.id, serials: ["RT-101"], ratePaise: 65_000_00 }] }, opts)).rejects.toThrow("RT-101 is already sold (invoice B2/2025-26/0001).");
    const [b2unit] = await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, F.B2.id), eq(s.serialUnits.status, "AVAILABLE")));
    await expect(finaliseInterfirmSale(db, { ...base, lines: [{ itemId: b2unit.itemId, serials: [b2unit.serialNo], ratePaise: 65_000_00 }] }, opts)).rejects.toThrow(`${b2unit.serialNo} is in Branch 2, not this firm.`);
    await expect(finaliseInterfirmSale(db, { ...base, buyerFirmId: F.MB.id, lines: [{ itemId: rt5.id, serials: ["RT-103"], ratePaise: 1 }] }, opts)).rejects.toThrow(/can't sell to itself/);
  });

  it("linking failed: the sale keeps 'Linking failed'; Retry posts only the missing purchase, once", async () => {
    const { finaliseInterfirmSale, retryInterfirmLink } = await import("@/db/interfirm-writer");
    const r = await finaliseInterfirmSale(db, { sellerFirmId: F.B3.id, buyerFirmId: F.B4.id, lines: [{ itemId: oil.id, qty: "2", ratePaise: 1_200_00 }] }, { ...opts, failLinkForTest: true });
    expect(r.linked).toBe(false);
    expect((await db.select().from(s.sales).where(eq(s.sales.id, r.id)))[0]).toMatchObject({ linkStatus: "FAILED", linkedPurchaseId: null });
    expect((await db.select().from(s.purchases).where(eq(s.purchases.sourceSaleId, r.id))).length).toBe(0);
    const [x, y] = await Promise.all([retryInterfirmLink(db, r.id), retryInterfirmLink(db, r.id)]);
    expect(x.purchaseNo).toBe(y.purchaseNo);
    expect((await db.select().from(s.purchases).where(eq(s.purchases.sourceSaleId, r.id))).length).toBe(1);
    expect((await db.select().from(s.sales).where(eq(s.sales.id, r.id)))[0].linkStatus).toBe("OK");
  });

  it("dispatch and receive: one of two units received becomes Available, the other stays In transit; receiving again changes nothing", async () => {
    const { finaliseInterfirmSale, receiveShipment } = await import("@/db/interfirm-writer");
    const free = (await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, F.MB.id), eq(s.serialUnits.status, "AVAILABLE"), eq(s.serialUnits.itemId, rt5.id)))).slice(0, 2);
    const mbBefore = await stock(F.MB.id, rt5.id);
    const b4Before = (await stock(F.B4.id, rt5.id)) ?? { qtyOnHand: "0.000", qtyInTransit: "0.000" };
    const fin = await finaliseInterfirmSale(db, { sellerFirmId: F.MB.id, buyerFirmId: F.B4.id, dispatch: { vehicleNo: "MH 42 A 1" }, lines: [{ itemId: rt5.id, serials: free.map((u) => u.serialNo), ratePaise: 66_000_00 }] }, opts);
    // Branch 4 is in another state: ₹1,47,840 needs an e-way bill, so "Finalise and dispatch" finalises and dispatch waits for the number.
    expect(fin).toMatchObject({ dispatched: false, ewayBillNeeded: true });
    const { enterEwbNumber } = await import("@/db/ewaybill-writer");
    const { dispatchInterfirmSale } = await import("@/db/interfirm-writer");
    await enterEwbNumber(db, fin.id, { ewbNo: "181299990001", madeOn: TODAY, validTill: TODAY }, { today: TODAY });
    await dispatchInterfirmSale(db, fin.id, { vehicleNo: "MH 42 A 1" }, opts);
    const sale = fin;
    expect(Number((await stock(F.MB.id, rt5.id)).qtyOnHand)).toBe(Number(mbBefore.qtyOnHand) - 2);
    expect(Number((await stock(F.B4.id, rt5.id)).qtyInTransit)).toBe(Number(b4Before.qtyInTransit) + 2);
    expect((await unit(free[0].serialNo)).status).toBe("IN_TRANSIT");

    const r1 = await receiveShipment(db, { saleId: sale.id, firmId: F.B4.id, serials: [free[0].serialNo], requestKey: "test-receive-key-0001" }, opts);
    expect(r1.receivedText).toBe("1 of 2 received");
    expect(await unit(free[0].serialNo)).toMatchObject({ status: "AVAILABLE", firmId: F.B4.id, costPaise: 66_000_00 });
    expect(await unit(free[1].serialNo)).toMatchObject({ status: "IN_TRANSIT" });
    const after = await stock(F.B4.id, rt5.id);
    expect(Number(after.qtyOnHand)).toBe(Number(b4Before.qtyOnHand) + 1);
    expect(Number(after.qtyInTransit)).toBe(Number(b4Before.qtyInTransit) + 1);

    // The same scan again (a new request): nothing changes.
    const again = await receiveShipment(db, { saleId: sale.id, firmId: F.B4.id, serials: [free[0].serialNo] }, opts);
    expect(again.received).toBe(0);
    expect(again.message).toMatch(new RegExp(`${free[0].serialNo} already received on`));
    expect(await stock(F.B4.id, rt5.id)).toEqual(after);
    // The same request key again (retry after a timeout): the first answer, nothing posted.
    const retry = await receiveShipment(db, { saleId: sale.id, firmId: F.B4.id, serials: [free[0].serialNo], requestKey: "test-receive-key-0001" }, opts);
    expect(retry).toMatchObject({ repeat: true, received: 1 });
    expect((await db.select().from(s.shipmentReceipts).where(eq(s.shipmentReceipts.saleId, sale.id))).length).toBe(1);
    // Only the buyer firm can receive it.
    await expect(receiveShipment(db, { saleId: sale.id, firmId: F.B2.id, serials: [free[1].serialNo] }, opts)).rejects.toThrow(/for another firm/);
    expect(await verifyInventory(db)).toEqual([]);
  });

  it("the Receive stock screen has no rates, values or vendor details", async () => {
    const data = await import("@/lib/interfirm-data");
    const [sale] = await db.select().from(s.sales).where(and(eq(s.sales.kind, "INTERFIRM"), eq(s.sales.invoiceDate, "2026-01-05")));
    current = dealerUser("Stock receipt", [F.B2.id], VIRAJ_MODULES);
    const sh = await data.getShipmentForReceive(sale.id);
    expect(sh?.lines[0].units.map((u) => [u.serialNo, !!u.receivedAt])).toEqual([
      ["RT-101", true],
      ["RT-102", false],
    ]);
    expect(JSON.stringify(sh)).not.toMatch(/6500000|7280000|Paise|gstin|Kisan/i);
    // and they can't open the interfirm invoice itself
    expect(isForbidden(await data.getInterfirmSale(sale.id).then(() => null, (e) => e))).toBe(true);
  });
});

describe.skipIf(skip)("Viraj Agro: scanning", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  beforeAll(async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await freshVirajData(db);
  }, 120_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
  });

  it("a scan into a sale accepts only Available units of the firm on screen, with the plain reason otherwise", async () => {
    const { checkUnitForSaleAction } = await import("@/lib/actions/scan");
    current = dealerUser("Salesperson", [F.B2.id], VIRAJ_MODULES);
    firmCookie = F.B2.id;
    const [b2unit] = await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, F.B2.id), eq(s.serialUnits.status, "AVAILABLE")));
    expect(await checkUnitForSaleAction(`https://viraj-software.vercel.app/u/${b2unit.serialNo}`, "sale")).toMatchObject({ ok: true, unit: { serialNo: b2unit.serialNo } });
    expect(await checkUnitForSaleAction("RT-101", "sale")).toEqual({ ok: false, message: "RT-101 is already sold (invoice B2/2025-26/0001)." });
    expect(await checkUnitForSaleAction("RT-102", "sale")).toEqual({ ok: false, message: "RT-102 is in transit to Branch 2." });
    const mbUnit = await availableUnit(F.MB.id);
    expect(await checkUnitForSaleAction(mbUnit.serialNo.toLowerCase(), "sale")).toEqual({ ok: false, message: `${mbUnit.serialNo} is in Main Branch, not this firm.` });
    expect(await checkUnitForSaleAction("NOPE-1", "sale")).toEqual({ ok: false, message: "No unit has the serial number NOPE-1." });
    // A salesperson can't scan into an interfirm sale.
    expect((await checkUnitForSaleAction(b2unit.serialNo, "interfirm")).ok).toBe(false);
  });

  it("stock count by scanning: duplicates ignored; the review shows missing and unexpected units", async () => {
    const { startCount, scanUnitForCount } = await import("@/db/count-writer");
    const [machines] = await db.select().from(s.invCategories).where(eq(s.invCategories.name, "Machines"));
    const c = await startCount(db, { firmId: F.B2.id, categoryId: machines.id }, opts);
    const [b2unit] = await db.select({ u: s.serialUnits, name: s.invItems.name }).from(s.serialUnits).innerJoin(s.invItems, eq(s.invItems.id, s.serialUnits.itemId)).where(and(eq(s.serialUnits.firmId, F.B2.id), eq(s.serialUnits.status, "AVAILABLE")));
    const mine = b2unit.u.serialNo;
    expect(await scanUnitForCount(db, c.id, mine)).toMatchObject({ ok: true, message: `${mine} counted (${b2unit.name})` });
    expect(await scanUnitForCount(db, c.id, mine.toLowerCase())).toEqual({ ok: false, duplicate: true, message: `${mine}: Already scanned` });
    expect(await scanUnitForCount(db, c.id, "RT-101")).toEqual({ ok: false, message: "RT-101 is recorded as sold (invoice B2/2025-26/0001): unexpected here" });
    const mbUnit = await availableUnit(F.MB.id);
    expect(await scanUnitForCount(db, c.id, mbUnit.serialNo)).toEqual({ ok: false, message: `${mbUnit.serialNo} is recorded at Main Branch: unexpected here` });
    expect(await scanUnitForCount(db, c.id, "GHOST-9")).toEqual({ ok: false, message: "GHOST-9: no unit has this serial number (unexpected)" });

    const inv = await import("@/lib/inventory-data");
    current = dealerUser("Stock receipt", [F.B2.id], VIRAJ_MODULES);
    firmCookie = F.B2.id;
    const d = (await inv.getCount(c.id))!;
    const b2Units = await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, F.B2.id), eq(s.serialUnits.status, "AVAILABLE")));
    expect(d.scan).toMatchObject({ expected: b2Units.length, counted: 1 });
    expect(d.scan!.missing.map((m) => m.serialNo).sort()).toEqual(b2Units.map((u) => u.serialNo).filter((x) => x !== mine).sort());
    expect(d.scan!.unexpected.map((m) => [m.serialNo, m.why])).toEqual([
      ["RT-101", "Recorded as sold"],
      [mbUnit.serialNo, "Recorded at Main Branch"],
      ["GHOST-9", "No unit has this serial number"],
    ]);
    // Completing changes no serial item's quantity.
    const { completeCount } = await import("@/db/stock-writer");
    const before = (await db.select().from(s.invStock).where(and(eq(s.invStock.firmId, F.B2.id), eq(s.invStock.itemId, b2unit.u.itemId))))[0];
    await completeCount(db, c.id, opts);
    expect((await db.select().from(s.invStock).where(and(eq(s.invStock.firmId, F.B2.id), eq(s.invStock.itemId, b2unit.u.itemId))))[0]).toEqual(before);
    expect(await verifyInventory(db)).toEqual([]);
  });
});

describe.skipIf(skip)("Viraj Agro: customer sale, GST invoice and warranty", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let rt5: s.InvItem;
  let oil: s.InvItem;
  let farmer: s.Customer;
  beforeAll(async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await freshVirajData(db);
  }, 120_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    rt5 = await productByName(db, "Rotavator 5 ft");
    oil = await productByName(db, "Gearbox oil 5 L");
    [farmer] = await db.select().from(s.customers).where(eq(s.customers.mobile, "9876500004"));
  });
  const outDocs = async (firmId: string) => (await db.select().from(s.invDocuments).where(and(eq(s.invDocuments.firmId, firmId), eq(s.invDocuments.type, "OUT")))).length;

  it("their worked example: Customer A's invoice in Branch 2's series, DEL-042, warranty from 10 Jan 2026", async () => {
    const [sale] = await db.select().from(s.sales).where(and(eq(s.sales.kind, "RETAIL"), eq(s.sales.deliveryNo, "DEL-042")));
    expect(sale).toMatchObject({ firmId: F.B2.id, invoiceNo: "B2/2025-26/0001", invoiceDate: "2026-01-10", deliveryDate: "2026-01-10", taxablePaise: 78_000_00, cgstPaise: 4_680_00, sgstPaise: 4_680_00, totalPaise: 87_360_00 });
    const [w] = await db.select().from(s.warranties).where(eq(s.warranties.saleId, sale.id));
    const { partStatus } = await import("@/lib/warranty");
    const at = (p: string) => partStatus(w.parts.find((x) => x.part === p)!, "2026-11-29").text;
    expect(at("Gearbox")).toBe("Active (until 10 Jan 2028)");
    expect(at("Blades")).toBe("Expired (on 10 Jul 2026)");
    expect((await db.select().from(s.serialUnits).where(eq(s.serialUnits.serialNo, "RT-101")))[0]).toMatchObject({ status: "SOLD", saleId: sale.id });
  });

  it("Save and deliver posts one invoice, one delivery and one stock deduction, even when sent twice at once", async () => {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const [u] = await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, F.B2.id), eq(s.serialUnits.status, "AVAILABLE"), eq(s.serialUnits.itemId, rt5.id)));
    const before = await outDocs(F.B2.id);
    const salesBefore = (await db.select().from(s.sales).where(eq(s.sales.customerId, farmer.id))).length;
    const input = { firmId: F.B2.id, customerId: farmer.id, requestKey: "test-sale-deliver-0001", lines: [{ itemId: rt5.id, serials: [u.serialNo], ratePaise: 78_000_00, discountPaise: 2_000_00 }], by: { name: "Priya Shinde" } };
    const [a, b] = await Promise.all([saveAndDeliverSale(db, input, opts), saveAndDeliverSale(db, input, opts)]);
    expect(a.id).toBe(b.id);
    expect(a.invoiceNo).toMatch(/^B2\/2026-27\/\d{4}$/);
    expect(a.deliveryNo).toMatch(/^B2\/DN\/2026-27\/\d{4}$/);
    expect(await outDocs(F.B2.id)).toBe(before + 1);
    expect((await db.select().from(s.sales).where(eq(s.sales.customerId, farmer.id))).length).toBe(salesBefore + 1);
    expect((await db.select().from(s.serialUnits).where(eq(s.serialUnits.id, u.id)))[0]).toMatchObject({ status: "SOLD", saleId: a.id });
    const ws = await db.select().from(s.warranties).where(eq(s.warranties.saleId, a.id));
    expect(ws.length).toBe(1);
    expect(ws[0].parts.map((p) => p.part)).toEqual(["Gearbox", "Frame", "Blades"]);
    expect(await verifyInventory(db)).toEqual([]);
  });

  it("a unit can't be sold twice, even by two people at the same moment", async () => {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const [u] = await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, F.B2.id), eq(s.serialUnits.status, "AVAILABLE"), eq(s.serialUnits.itemId, rt5.id)));
    const sell = (who: string) => saveAndDeliverSale(db, { firmId: F.B2.id, customerId: farmer.id, lines: [{ itemId: rt5.id, serials: [u.serialNo], ratePaise: 78_000_00 }], by: { name: who } }, opts);
    const results = await Promise.allSettled([sell("Priya Shinde"), sell("Rahul More")]);
    const ok = results.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ invoiceNo: string }>[];
    const bad = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok.length).toBe(1);
    expect(bad.length).toBe(1);
    expect(String(bad[0].reason.message)).toMatch(new RegExp(`^${u.serialNo} was just sold by (Priya|Rahul) \\(${ok[0].value.invoiceNo.replaceAll("/", "\\/")}\\)\\.$`));
    expect((await db.select().from(s.saleUnits).where(eq(s.saleUnits.unitId, u.id))).filter((x) => x.kind === "RETAIL").length).toBe(1);
  });

  it("quantity products sell without serial numbers; the payment can't be more than the total", async () => {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    await expect(saveAndDeliverSale(db, { firmId: F.B3.id, customerId: farmer.id, lines: [{ itemId: oil.id, qty: "2", ratePaise: 1_450_00 }], payments: [{ mode: "CASH", amountPaise: 10_000_00 }] }, opts)).rejects.toThrow(/Only ₹3,422 is due on this bill/);
    const r = await saveAndDeliverSale(db, { firmId: F.B3.id, customerId: farmer.id, lines: [{ itemId: oil.id, qty: "2", ratePaise: 1_450_00 }], payments: [{ mode: "CASH", amountPaise: 3_422_00 }] }, opts);
    expect(r).toMatchObject({ totalPaise: 3_422_00, warranties: 0 });
  });

  it("reprinting keeps the original number and date and changes stock, warranty and counts by 0", async () => {
    const data = await import("@/lib/sales-data");
    const { InvoicePdf } = await import("@/lib/pdf/invoice-pdf");
    const { renderToBuffer } = await import("@react-pdf/renderer");
    const [sale] = await db.select().from(s.sales).where(eq(s.sales.deliveryNo, "DEL-042"));
    current = dealerUser("Salesperson", [F.B2.id], VIRAJ_MODULES);
    const snap = async () => JSON.stringify(await db.execute(sql`select (select count(*) from inv_movements) m, (select sum(qty_on_hand) from inv_stock) q, (select count(*) from warranties) w, (select count(*) from sales) s, (select count(*) from serial_units where status = 'SOLD') u`));
    const before = await snap();
    const v1 = (await data.getInvoiceView(sale.id))!;
    const pdf = await renderToBuffer(InvoicePdf({ v: v1 }));
    expect(pdf.byteLength).toBeGreaterThan(5000);
    const v2 = (await data.getInvoiceView(sale.id))!;
    expect([v2.invoiceNo, v2.invoiceDate]).toEqual(["B2/2025-26/0001", "2026-01-10"]);
    expect(v2.seller).toMatchObject({ legalName: "Viraj Agro Products, Branch 2", gstin: F.B2.gstin });
    expect(v2.buyer).toMatchObject({ name: "Customer A", mobile: "9876500001", village: "Nimgaon" });
    expect(v2.lines[0]).toMatchObject({ serials: ["RT-101"], hsn: "8432" });
    expect(v2.lines[0].warranty.map((w) => `${w.part} ${w.months}`)).toEqual(["Gearbox 24", "Frame 12", "Blades 6"]);
    expect(await snap()).toBe(before);
    // Main Branch staff can't open Branch 2's invoice.
    current = dealerUser("Salesperson", [F.MB.id], VIRAJ_MODULES);
    expect(await data.getInvoiceView(sale.id)).toBeNull();
  });

  it("changing a product's warranty template never changes saved warranties", async () => {
    const [sale] = await db.select().from(s.sales).where(eq(s.sales.deliveryNo, "DEL-042"));
    const before = (await db.select().from(s.warranties).where(eq(s.warranties.saleId, sale.id)))[0].parts;
    await db.update(s.invItems).set({ warrantyTemplate: [{ part: "Gearbox", months: 36, covers: "Everything", excludes: "" }] }).where(eq(s.invItems.id, rt5.id));
    expect((await db.select().from(s.warranties).where(eq(s.warranties.saleId, sale.id)))[0].parts).toEqual(before);
  });

  it("sales staff get customers, products, available serials and selling prices: never costs", async () => {
    const data = await import("@/lib/sales-data");
    current = dealerUser("Salesperson", [F.B2.id], VIRAJ_MODULES);
    firmCookie = F.B2.id;
    const f = await data.getSaleFormData();
    const r = f.items.find((i) => i.name === "Rotavator 6 ft" || i.name === "Rotavator 5 ft")!;
    expect(r).toHaveProperty("sellingPricePaise");
    expect(JSON.stringify(f)).not.toMatch(/avgCost|cost|lastPurchaseRate|Kisan|supplier/i);
  });
});

describe.skipIf(skip)("Viraj Agro: warranty lookup, expenses and the Firm dashboard", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  beforeAll(async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await freshVirajData(db);
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    firmCookie = undefined;
  });

  it("Warranty desk: Customer A's mobile shows RT-101 with each part's status", async () => {
    const { searchWarranty } = await import("@/lib/dealer-data");
    current = dealerUser("Warranty desk", "all", VIRAJ_MODULES);
    const { results } = await searchWarranty("98765 00001");
    const r = results.find((x) => x.serialNo === "RT-101")!;
    expect(r).toMatchObject({ customer: "Customer A", village: "Nimgaon", firm: "Branch 2", invoiceNo: "B2/2025-26/0001", deliveryDate: "2026-01-10", saleId: null });
    const gear = r.parts.find((p) => p.part === "Gearbox")!.status;
    const blades = r.parts.find((p) => p.part === "Blades")!.status;
    expect(gear.text).toBe("Active (until 10 Jan 2028)");
    expect(blades.state).toBe("EXPIRED");
    expect(blades.text).toBe("Expired (on 10 Jul 2026)");
    expect((await searchWarranty("RT-101")).results.map((x) => x.serialNo)).toEqual(["RT-101"]);
  });

  it("expenses: added per firm; Accounts approve, or reject with a reason; decided ones can't change", async () => {
    const { addExpense, decideExpense } = await import("@/db/expense-writer");
    const e = await addExpense(db, { firmId: F.B3.id, expenseDate: TODAY, category: "Fuel", amountPaise: 650_00, requestKey: "test-expense-key-0001" }, opts);
    expect(e.expenseNo).toMatch(/^B3\/EXP\/2026-27\/\d{4}$/);
    expect((await addExpense(db, { firmId: F.B3.id, expenseDate: TODAY, category: "Fuel", amountPaise: 650_00, requestKey: "test-expense-key-0001" }, opts)).repeat).toBe(true);
    await expect(addExpense(db, { firmId: F.B3.id, expenseDate: TODAY, category: "Other", amountPaise: 100_00 }, opts)).rejects.toThrow(/note for “Other”/);
    await expect(decideExpense(db, e.id, { approve: false, reason: "" })).rejects.toThrow(/reason/);
    await decideExpense(db, e.id, { approve: true, byName: "Sneha Kulkarni" });
    await expect(decideExpense(db, e.id, { approve: false, reason: "Changed my mind" })).rejects.toThrow(/already approved/);
  });

  it("Firm dashboard: retail and interfirm separately, interfirm balances, and no stock value without stock costs", async () => {
    const { getDashboard } = await import("@/lib/dealer-data");
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    firmCookie = "all";
    const all = await getDashboard({ from: "2026-01-01", to: TODAY });
    expect(all.group).toBe(true);
    expect(all.cards.retailPaise).toBeGreaterThan(0);
    expect(all.cards.interfirmPaise).toBeGreaterThan(0);
    expect(all.owed.some((o) => o.creditor === "Main Branch" && o.debtor === "Branch 2")).toBe(true);
    expect(all.cards.stockValuePaise).toBeGreaterThan(0);
    current = dealerUser("Branch manager", [F.B3.id], VIRAJ_MODULES);
    firmCookie = undefined;
    const b3 = await getDashboard({ from: "2026-01-01", to: TODAY });
    expect(b3).toMatchObject({ group: false, firmName: "Branch 3" });
    expect(b3.cards.stockValuePaise).toBeNull();
    expect(b3.stockByFirm.every((x) => x.valuePaise === null)).toBe(true);
  });
});

describe.skipIf(skip)("Viraj Agro: the app name on files (PDF, labels, Excel)", () => {
  const OLD = /erp[\s-]?one/i;
  beforeAll(async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await freshVirajData(db);
  }, 180_000);

  const pdfInfo = async (buf: Uint8Array | Buffer) => {
    const { PDFDocument } = await import("pdf-lib");
    const d = await PDFDocument.load(buf, { updateMetadata: false });
    return { title: d.getTitle(), author: d.getAuthor(), creator: d.getCreator(), producer: d.getProducer() };
  };

  it("a Branch 2 invoice PDF says Viraj Agro Products in its file details, but prints Branch 2's own legal name and GSTIN", async () => {
    const F = await firmsByCode(db);
    const data = await import("@/lib/sales-data");
    const { InvoicePdf } = await import("@/lib/pdf/invoice-pdf");
    const { renderToBuffer } = await import("@react-pdf/renderer");
    const [sale] = await db.select().from(s.sales).where(eq(s.sales.deliveryNo, "DEL-042"));
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const v = (await data.getInvoiceView(sale.id))!;
    expect(v.seller).toMatchObject({ legalName: "Viraj Agro Products, Branch 2", gstin: F.B2.gstin });
    expect(JSON.stringify(v)).not.toMatch(OLD);
    const info = await pdfInfo(await renderToBuffer(InvoicePdf({ v })));
    expect(info).toMatchObject({ title: "Invoice B2/2025-26/0001", author: "Viraj Agro Products", creator: "Viraj Agro Products", producer: "Viraj Agro Products" });
    expect(JSON.stringify(info)).not.toMatch(OLD);
  });

  it("a label sheet (A4 and 50 x 25 mm) says Viraj Agro Products in its file details; the QR still opens /u/<serial>", async () => {
    const { UnitLabelsPdf } = await import("@/lib/pdf/unit-labels-pdf");
    const { renderToBuffer } = await import("@react-pdf/renderer");
    const { unitPath } = await import("@/lib/serials");
    const QRCode = (await import("qrcode")).default;
    const qr = await QRCode.toDataURL(`https://viraj-software.vercel.app${unitPath("RT-102")}`);
    for (const size of ["a4", "thermal"] as const) {
      const info = await pdfInfo(await renderToBuffer(UnitLabelsPdf({ size, labels: [{ serialNo: "RT-102", itemName: "Rotavator 5 ft", model: "VR-5", firm: "Main Branch", qrDataUrl: qr }] })));
      expect(info).toMatchObject({ author: "Viraj Agro Products", creator: "Viraj Agro Products" });
      expect(JSON.stringify(info)).not.toMatch(OLD);
    }
    expect(unitPath("rt-102")).toBe("/u/RT-102");
  });

  it("the expenses Excel download has Viraj Agro Products as creator and company, and no old name anywhere", async () => {
    const { expensesWorkbook } = await import("@/lib/expenses-excel");
    const ExcelJS = (await import("exceljs")).default;
    const rows = (await db.select().from(s.expenses).limit(20)).map((e) => ({ expenseNo: e.expenseNo, date: e.expenseDate, firm: "Main Branch", category: e.category, amountPaise: e.amountPaise, note: e.note, by: e.createdByName, status: e.status, decidedBy: e.decidedByName, rejectReason: e.rejectReason }));
    const buf = await expensesWorkbook(rows).xlsx.writeBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as ArrayBuffer);
    expect(wb.creator).toBe("Viraj Agro Products");
    expect(wb.company).toBe("Viraj Agro Products");
    const cells: string[] = [];
    wb.eachSheet((ws) => ws.eachRow((r) => r.eachCell((c) => cells.push(String(c.value ?? "")))));
    expect(cells.length).toBeGreaterThan(10);
    expect(cells.join(" ")).not.toMatch(OLD);
  });
});
