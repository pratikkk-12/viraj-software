/**
 * Phase 1 (final features): e-invoices by file upload, against the Viraj demo data.
 * The file is checked against the official attribute list (docs/einvoice/attributes.json, made from
 * the site's EINVOICE_SCHEMA.xlsx).
 */
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/current-user";
import * as s from "@/db/schema";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, productByName } from "./viraj-helpers";
import { VIRAJ_MODULES } from "@/scripts/demo-data";
import { ackAt, canCancelOnSite, einvFile, readResultJson, SAMPLE_LABEL, type EinvResult } from "@/lib/einvoice";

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

interface Attr {
  path: string;
  type: string;
  max: number | null;
  mandatory: boolean;
}
const ATTRS: Attr[] = JSON.parse(fs.readFileSync(path.join(process.cwd(), "docs/einvoice/attributes.json"), "utf8"));
/** Sections that are always there (the rest are optional, with their own required fields). */
const ALWAYS = new Set(["Version", "TranDtls", "DocDtls", "SellerDtls", "BuyerDtls", "ItemList", "ValDtls"]);

/** Every field of the entry is in the official list with the right type and width; every required field is there. */
function schemaProblems(entry: Record<string, unknown>): string[] {
  const p: string[] = [];
  const leaves: [string, unknown][] = [];
  const walk = (v: unknown, at: string) => {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, at));
    if (v && typeof v === "object") return Object.entries(v).forEach(([k, x]) => x !== undefined && walk(x, at ? `${at}.${k}` : k));
    leaves.push([at, v]);
  };
  walk(entry, "");
  for (const [at, v] of leaves) {
    const a = ATTRS.find((x) => x.path.toLowerCase() === at.toLowerCase());
    if (!a) {
      p.push(`${at} is not in the official schema`);
      continue;
    }
    if (a.type === "number" && typeof v !== "number") p.push(`${at} should be a number`);
    if (a.type === "string" && typeof v !== "string") p.push(`${at} should be text`);
    if (a.type === "string" && a.max && String(v).length > a.max) p.push(`${at} is longer than ${a.max}`);
  }
  const present = (pathParts: string[], v: unknown): boolean => {
    if (!pathParts.length) return v !== undefined && v !== null && v !== "";
    if (Array.isArray(v)) return v.length > 0 && v.every((x) => present(pathParts, x));
    return !!v && typeof v === "object" && present(pathParts.slice(1), (v as Record<string, unknown>)[pathParts[0]]);
  };
  for (const a of ATTRS.filter((x) => x.mandatory)) {
    const parts = a.path.split(".");
    const parent = parts.slice(0, -1);
    const inUse = ALWAYS.has(parts[0]) ? (parent.length <= 1 ? true : present(parent, entry)) : present(parent, entry);
    if (parent.length > 1 && !present(parent, entry)) continue; // an optional block inside (e.g. batch details) not used
    if (inUse && !present(parts, entry)) p.push(`${a.path} is required`);
  }
  return p;
}

describe.skipIf(skip)("e-invoices", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let oil: s.InvItem;
  let farmer: s.Customer;
  let business: s.Customer;
  beforeAll(async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await freshVirajData(db, { einvoice: true });
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    oil = await productByName(db, "Gearbox oil 5 L");
    [farmer] = await db.select().from(s.customers).where(eq(s.customers.mobile, "9876500004"));
    [business] = await db.select().from(s.customers).where(eq(s.customers.mobile, "9876500010"));
    current = null;
  });

  async function sale(customer: s.Customer, rupees = 1180) {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    return saveAndDeliverSale(db, { firmId: F.MB.id, customerId: customer.id, lines: [{ itemId: oil.id, qty: "2", ratePaise: rupees * 100, gstPct: "18", discountPaise: 5000 }] }, { today: TODAY });
  }
  const einvOf = async (saleId: string) => (await db.select().from(s.einvoices).where(eq(s.einvoices.saleId, saleId)))[0];
  async function interfirm(to: "B2" | "B4" = "B2") {
    const { finaliseInterfirmSale } = await import("@/db/interfirm-writer");
    return finaliseInterfirmSale(db, { sellerFirmId: F.MB.id, buyerFirmId: F[to].id, lines: [{ itemId: oil.id, qty: "1", ratePaise: 900_00, gstPct: "18" }] }, { today: TODAY });
  }
  /** A result like the site's (docs/einvoice/SampleJson.json), for one of our bills. */
  function resultFor(row: s.Einvoice, n: number, extra: Partial<EinvResult> = {}) {
    const dt = `${row.docDate.slice(8, 10)}/${row.docDate.slice(5, 7)}/${row.docDate.slice(0, 4)}`;
    const qr = `x.${Buffer.from(JSON.stringify({ data: JSON.stringify({ SellerGstin: F.MB.gstin, DocNo: row.docNo, DocTyp: "INV", DocDt: dt, Irn: "a".repeat(63) + n }) })).toString("base64url")}.sig`;
    return JSON.stringify({ AckNo: 112010000011000 + n, AckDt: `${row.docDate} 10:00:00`, Irn: "a".repeat(63) + n, SignedInvoice: "", SignedQRCode: qr, Status: "ACT", EwbNo: null, ...extra });
  }

  it("is needed only for B2B bills of firms with the switch on, never for farmers without a GSTIN", async () => {
    const f = await sale(farmer);
    expect(await einvOf(f.id)).toBeUndefined();
    const b = await sale(business);
    expect(await einvOf(b.id)).toMatchObject({ status: "NEEDED", docType: "INV", docNo: b.invoiceNo, firmId: F.MB.id });
    const i = await interfirm();
    expect(await einvOf(i.id)).toMatchObject({ status: "NEEDED" });
    // Switch off: new bills don't need one; saved bills keep theirs.
    await db.update(s.firms).set({ einvoiceNeeded: false }).where(eq(s.firms.id, F.MB.id));
    const b2 = await sale(business);
    expect(await einvOf(b2.id)).toBeUndefined();
    expect(await einvOf(b.id)).toBeDefined();
    await db.update(s.firms).set({ einvoiceNeeded: true }).where(eq(s.firms.id, F.MB.id));
  });

  it("the file follows the official schema, its totals match the bill to the paisa, and it never holds purchase rates", async () => {
    const { loadEinvBills } = await import("@/db/einvoice-writer");
    const b = await sale(business, 1234);
    const i = await interfirm("B4");
    const rows = [await einvOf(b.id), await einvOf(i.id)];
    const bills = await loadEinvBills(db, rows.map((r) => r.id));
    const file = einvFile(bills);
    expect(file).toHaveLength(2);
    for (const e of JSON.parse(JSON.stringify(file))) expect(schemaProblems(e)).toEqual([]);
    const [retail, inter] = file;
    const sb = (await db.select().from(s.sales).where(eq(s.sales.id, b.id)))[0];
    expect(retail.ValDtls).toEqual({ AssVal: sb.taxablePaise / 100, CgstVal: sb.cgstPaise / 100, SgstVal: sb.sgstPaise / 100, IgstVal: 0, RndOffAmt: sb.roundOffPaise / 100, TotInvVal: sb.totalPaise / 100 });
    const item = retail.ItemList[0];
    expect(Math.round((item.TotAmt - item.Discount) * 100)).toBe(Math.round(item.AssAmt * 100));
    expect(Math.round(item.UnitPrice * item.Qty * 100)).toBe(Math.round(item.TotAmt * 100));
    expect(Math.round(item.TotItemVal * 100)).toBe(sb.taxablePaise + sb.cgstPaise + sb.sgstPaise);
    expect(retail.BuyerDtls).toMatchObject({ Gstin: business.gstin, Pos: "27", Stcd: "27" });
    // Main Branch (Maharashtra) to Branch 4 (Karnataka): IGST, place of supply 29.
    expect(inter.BuyerDtls).toMatchObject({ Gstin: F.B4.gstin, Pos: "29" });
    expect(inter.ValDtls.IgstVal).toBeGreaterThan(0);
    // Purchase rates (what the firm paid its supplier) never appear.
    const costs = (await db.select({ c: s.invStock.avgCost }).from(s.invStock).where(eq(s.invStock.itemId, oil.id))).map((r) => Number(r.c)).filter((c) => c > 0);
    expect(costs.length).toBeGreaterThan(0);
    const text = JSON.stringify(file);
    for (const c of costs) expect(text).not.toMatch(new RegExp(`:${String(c).replace(".", "\\.")}[,}]`));
  });

  it("an e-way bill still to make goes in the same file (transport details); the file is refused with plain messages until ready", async () => {
    const { downloadEinvFileAction } = await import("@/lib/actions/einvoice");
    const { saveEwbDetails } = await import("@/db/ewaybill-writer");
    // Above the e-way bill limit (₹1,00,000 within Maharashtra): the e-way bill is still to make.
    const b = await sale(business, 1_20_000);
    const row = await einvOf(b.id);
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    const first = await downloadEinvFileAction([row.id]);
    expect(first).toMatchObject({ ok: false, message: expect.stringContaining("Distance missing") });
    await saveEwbDetails(db, b.id, { distanceKm: 42, transMode: "ROAD", vehicleNo: "MH42T7781" });
    const r = await downloadEinvFileAction([row.id]);
    expect(r.ok).toBe(true);
    const [entry] = JSON.parse(r.ok ? r.data.json : "[]");
    expect(entry.EwbDtls).toMatchObject({ Distance: 42, TransMode: "1", VehNo: "MH42T7781" });
    expect(schemaProblems(entry)).toEqual([]);
    expect((await einvOf(b.id)).status).toBe("FILE_DOWNLOADED");
    // A buyer without a PIN code: a plain message.
    await db.update(s.customers).set({ pincode: "" }).where(eq(s.customers.id, business.id));
    const b2 = await sale(business);
    const again = await downloadEinvFileAction([(await einvOf(b2.id)).id]);
    expect(again).toMatchObject({ ok: false, message: expect.stringContaining("Buyer PIN code missing") });
    await db.update(s.customers).set({ pincode: business.pincode }).where(eq(s.customers.id, business.id));
  });

  it("the result file is matched by number and date, an unknown bill is refused, and a double upload saves once", async () => {
    const { uploadEinvResultAction } = await import("@/lib/actions/einvoice");
    const b = await sale(business);
    const row = await einvOf(b.id);
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    const unknown = await uploadEinvResultAction({ fileName: "r.json", kind: "json", content: resultFor({ ...row, docNo: "MB/2026-27/9999" }, 1) }, "einv-result-unknown-1");
    expect(unknown).toMatchObject({ ok: false, message: expect.stringContaining("doesn't match any bill") });
    expect((await einvOf(b.id)).status).toBe("NEEDED");
    const content = resultFor(row, 2);
    const r1 = await uploadEinvResultAction({ fileName: "r.json", kind: "json", content }, "einv-result-double-1");
    const r2 = await uploadEinvResultAction({ fileName: "r.json", kind: "json", content }, "einv-result-double-1");
    expect(r1).toMatchObject({ ok: true, data: { saved: [b.invoiceNo] } });
    expect(r2).toEqual(r1);
    const done = await einvOf(b.id);
    expect(done).toMatchObject({ status: "DONE", irn: "a".repeat(63) + "2", ackNo: "112010000011002", byHand: false });
    expect(done.signedQr).toBeTruthy();
    // The same file again (new key): already saved, nothing changes.
    const r3 = await uploadEinvResultAction({ fileName: "r.json", kind: "json", content }, "einv-result-double-2");
    expect(r3).toMatchObject({ ok: true, data: { saved: [], already: [b.invoiceNo] } });
    // The site's own sample file reads (its bill isn't ours, so it would be refused).
    const sample = readResultJson(fs.readFileSync(path.join(process.cwd(), "docs/einvoice/SampleJson.json"), "utf8"));
    expect(sample[0]).toMatchObject({ docNo: "CTDN23456", docDate: "2020-08-05", sellerGstin: "37BZNPM9430M1KL", ackNo: "112010000011474" });
  });

  it("interfirm dispatch waits for the e-invoice, with no override", async () => {
    const { dispatchInterfirmSale } = await import("@/db/interfirm-writer");
    const { enterIrnByHand } = await import("@/db/einvoice-writer");
    const i = await interfirm();
    await expect(dispatchInterfirmSale(db, i.id, { vehicleNo: "MH42T7781" }, { today: TODAY })).rejects.toThrow("Make the e-invoice before dispatch.");
    const row = await einvOf(i.id);
    await enterIrnByHand(db, row.id, { irn: "b".repeat(64), ackNo: "112010000099001", ackDate: TODAY });
    const e = await einvOf(i.id);
    expect(e).toMatchObject({ status: "DONE", byHand: true, signedQr: null });
    await expect(dispatchInterfirmSale(db, i.id, { vehicleNo: "MH42T7781" }, { today: TODAY })).resolves.toMatchObject({ deliveryNo: expect.any(String) });
  });

  it("the invoice shows the IRN and QR code; the demo's sample e-invoices carry the SAMPLE label; a typed IRN shows no QR", async () => {
    const { getInvoiceView } = await import("@/lib/sales-data");
    const { saveEinvResults, enterIrnByHand } = await import("@/db/einvoice-writer");
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const b = await sale(business);
    const row = await einvOf(b.id);
    await saveEinvResults(db, readResultJson(resultFor(row, 7)));
    const v = await getInvoiceView(b.id);
    expect(v?.einvoice).toMatchObject({ irn: "a".repeat(63) + "7", ackNo: "112010000011007", sample: false, qrDataUrl: expect.stringMatching(/^data:image\/png;base64,/) });
    await db.update(s.einvoices).set({ isSample: true }).where(eq(s.einvoices.id, row.id));
    expect((await getInvoiceView(b.id))?.einvoice?.sample).toBe(true);
    const { renderToBuffer } = await import("@react-pdf/renderer");
    const { InvoicePdf } = await import("@/lib/pdf/invoice-pdf");
    const pdf = await renderToBuffer(InvoicePdf({ v: (await getInvoiceView(b.id))! }));
    expect(pdf.length).toBeGreaterThan(5000);
    expect(SAMPLE_LABEL).toBe("SAMPLE, not a real e-invoice");
    const b2 = await sale(business);
    await enterIrnByHand(db, (await einvOf(b2.id)).id, { irn: "c".repeat(64), ackNo: "112010000099002", ackDate: TODAY });
    expect((await getInvoiceView(b2.id))?.einvoice).toMatchObject({ irn: "c".repeat(64), qrDataUrl: null });
  });

  it("an IRN can be cancelled on the site only within 24 hours", () => {
    const at = ackAt("2026-11-20 10:00:00");
    expect(canCancelOnSite(at, new Date("2026-11-21T04:00:00Z"))).toBe(true); // 23.5 hours
    expect(canCancelOnSite(at, new Date("2026-11-21T05:00:00Z"))).toBe(false); // 24.5 hours
  });

  it("only Owner, Accounts and Interfirm billing may download files or upload results", async () => {
    const { downloadEinvFileAction, uploadEinvResultAction } = await import("@/lib/actions/einvoice");
    for (const role of ["Salesperson", "Branch manager", "Stock receipt", "Service man"]) {
      current = dealerUser(role, "all", VIRAJ_MODULES);
      expect((await downloadEinvFileAction(["00000000-0000-4000-8000-000000000001"])).ok).toBe(false);
      expect((await uploadEinvResultAction({ fileName: "r.json", kind: "json", content: "{}" }, `einv-refused-${role}`)).ok).toBe(false);
    }
  });
});
