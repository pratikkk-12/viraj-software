/**
 * Demo data for Viraj Agro Products (DEMO_COMPANY=viraj): a dealer of agricultural machinery with
 * 4 firms, each its own legal firm with its own GSTIN. Everything goes through the real writers
 * (purchases, interfirm sales, customer sales, expenses), so the demo behaves like real use.
 *
 * A fixed random seed makes every reset tell the same story. Dates are relative to today, except
 * their own worked example (RT-101 and RT-102), which keeps 10 Jan 2026.
 */
import { and, eq, lt, sql } from "drizzle-orm";
import type { DB, Tx } from "../db/client";
import { createItem, createSupplier } from "../db/inv-master-writer";
import { createSupplierPurchase } from "../db/purchase-writer";
import { dispatchInterfirmSale, finaliseInterfirmSale, receiveShipment, type InterfirmInput } from "../db/interfirm-writer";
import { cancelEwb, enterEwbNumber, markEwbFileDownloaded, markEwbNotNeeded, saveEwbDetails } from "../db/ewaybill-writer";
import { validityDays } from "../lib/ewaybill-rules";
import { createHash } from "node:crypto";
import { enterIrnByHand, markEinvFileDownloaded, saveEinvResults } from "../db/einvoice-writer";
import type { EinvResult } from "../lib/einvoice";
import { stateFromGstin } from "../lib/firms";
import { saveAndDeliverSale } from "../db/sale-writer";
import { saveBankAccount } from "../db/bank-account-writer";
import { saveTermsSet } from "../db/terms-writer";
import { receiveSalePayment } from "../db/receipt-writer";
import type { PaymentLine } from "../lib/payment-modes";
import { addExpense, decideExpense } from "../db/expense-writer";
import { giveAdvance, paySalary, saveEmployee } from "../db/payroll-writer";
import { addIncentive, payOutPoints, saveIncentiveRule, saveVisitPoints } from "../db/incentive-writer";
import { createVisit, ensureWorkChoices, recordVisitResult } from "../db/service-writer";
import { receiveCranePayment, saveCrane, saveCraneJob } from "../db/crane-writer";
import { monthsBefore, type Job } from "../lib/payroll";
import { saveCountLine, startCount } from "../db/count-writer";
import { completeCount } from "../db/stock-writer";
import { cancelBill, createNote } from "../db/correction-writer";
import { openInterfirmBills, payFirm } from "../db/interfirm-pay-writer";
import { takeBooking } from "../db/booking-amount-writer";
import { makeClaim, makeServiceBill } from "../db/service-parts-writer";
import * as s from "../db/schema";
import { virajEnquiries } from "./demo-viraj-enquiries";
import { virajSubsidyCases } from "./demo-viraj-subsidy";
import type { BlobEnv } from "../lib/files";
import { addDays, todayInIndia } from "../lib/tickets";
import { EMPTY_ITEM_FORM, EMPTY_SUPPLIER_FORM } from "../lib/validation/inventory";

export const VIRAJ_FIRMS = [
  { code: "MB", shortName: "Main Branch", legalName: "Viraj Agro Products, Main Branch", ownerName: "Sample owner", gstin: "27AAKFV1001A1Z5", address: "Sample address: Market Yard Road, Baramati 413 102, Maharashtra", pincode: "413102", phone: "+91 98220 00001", email: "mainbranch@viraj-agro.example" },
  { code: "B2", shortName: "Branch 2", legalName: "Viraj Agro Products, Branch 2", ownerName: "Sample owner", gstin: "27AAKFV2002B1Z3", address: "Sample address: Station Road, Indapur 413 106, Maharashtra", pincode: "413106", phone: "+91 98220 00002", email: "branch2@viraj-agro.example" },
  { code: "B3", shortName: "Branch 3", legalName: "Viraj Agro Products, Branch 3", ownerName: "Sample owner", gstin: "27AAKFV3003C1Z1", address: "Sample address: Bhigwan Road, Daund 413 801, Maharashtra", pincode: "413801", phone: "+91 98220 00003", email: "branch3@viraj-agro.example" },
  { code: "B4", shortName: "Branch 4", legalName: "Viraj Agro Products, Branch 4", ownerName: "Sample owner", gstin: "29AAKFV4004D1ZT", address: "Sample address: Pune-Bengaluru Highway, Belagavi 590 016, Karnataka", pincode: "590016", phone: "+91 98220 00004", email: "branch4@viraj-agro.example" },
] as const;

/** Branch 4 is out of state (a sample Karnataka GSTIN: a placeholder until the real state is confirmed). */

/** Sample GST rates and HSN codes: confirm with the CA. */
const ROTAVATOR_WARRANTY = [
  { part: "Gearbox", months: "24", covers: "Manufacturing defects in gears, shafts and bearings", excludes: "Oil not changed on time, damage from stones or overloading" },
  { part: "Frame", months: "12", covers: "Cracks and weld failures in normal use", excludes: "Accident damage, changes made outside the workshop" },
  { part: "Blades", months: "6", covers: "Breakage in normal soil", excludes: "Normal wear, stones and rocky soil" },
];
const CULTIVATOR_WARRANTY = [{ part: "Frame", months: "12", covers: "Cracks and weld failures in normal use", excludes: "Accident damage, bent tynes from stones" }];

export const VIRAJ_PRODUCTS = [
  { key: "RT5", gstUnit: "NOS", name: "Rotavator 5 ft", model: "VR-5", hsn: "8432", gst: "12", sell: "78000", buy: 60_000_00, unit: "nos", cat: "Machines", serial: true, warranty: ROTAVATOR_WARRANTY, prefix: "RT-" },
  { key: "RT6", gstUnit: "NOS", name: "Rotavator 6 ft", model: "VR-6", hsn: "8432", gst: "12", sell: "84000", buy: 65_500_00, unit: "nos", cat: "Machines", serial: true, warranty: ROTAVATOR_WARRANTY, prefix: "RS-" },
  { key: "RT7", gstUnit: "NOS", name: "Rotavator 7 ft", model: "VR-7", hsn: "8432", gst: "12", sell: "92000", buy: 72_000_00, unit: "nos", cat: "Machines", serial: true, warranty: ROTAVATOR_WARRANTY, prefix: "RX-" },
  { key: "CV9", gstUnit: "NOS", name: "Cultivator 9 tyne", model: "VC-9", hsn: "8432", gst: "12", sell: "32000", buy: 24_500_00, unit: "nos", cat: "Machines", serial: true, warranty: CULTIVATOR_WARRANTY, prefix: "CV-" },
  { key: "BLD", gstUnit: "SET", name: "Rotavator blades (set of 36)", model: "L-type", hsn: "8432", gst: "12", sell: "4800", buy: 3_600_00, unit: "set", cat: "Spare parts", serial: false, warranty: [], prefix: "" },
  { key: "OIL", gstUnit: "CAN", name: "Gearbox oil 5 L", model: "EP 90", hsn: "2710", gst: "18", sell: "1450", buy: 1_050_00, unit: "can", cat: "Oil & lubricants", serial: false, warranty: [], prefix: "" },
  { key: "BLT", gstUnit: "SET", name: "Bolt kit", model: "Blade bolts and nuts (36)", hsn: "7318", gst: "18", sell: "350", buy: 220_00, unit: "set", cat: "Spare parts", serial: false, warranty: [], prefix: "" },
  { key: "SEAL", gstUnit: "NOS", name: "Oil seal", model: "Gearbox side", hsn: "4016", gst: "18", sell: "180", buy: 110_00, unit: "nos", cat: "Spare parts", serial: false, warranty: [], prefix: "" },
  { key: "BRG", gstUnit: "NOS", name: "Gearbox bearing", model: "6308", hsn: "8482", gst: "18", sell: "950", buy: 640_00, unit: "nos", cat: "Spare parts", serial: false, warranty: [], prefix: "" },
] as const;
export type ProductKey = (typeof VIRAJ_PRODUCTS)[number]["key"];

/** A tiny fixed-seed random number generator (the same demo after every reset). */
export function seeded(seed = 20260110) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sample bank accounts (numbers are made up). The first of each firm is printed on its invoices. */
export const VIRAJ_BANKS: Record<string, { nickname: string; bankName: string; accountNo: string; ifsc: string; branch: string; upiId: string | null }[]> = {
  MB: [
    { nickname: "SBI Current", bankName: "State Bank of India", accountNo: "39201144417", ifsc: "SBIN0000418", branch: "Baramati", upiId: "virajmb@sbi" },
    { nickname: "HDFC Current", bankName: "HDFC Bank", accountNo: "50200071238862", ifsc: "HDFC0001105", branch: "Baramati", upiId: null },
  ],
  B2: [{ nickname: "BOM Current", bankName: "Bank of Maharashtra", accountNo: "60311852290", ifsc: "MAHB0000321", branch: "Indapur", upiId: "virajb2@mahb" }],
  B3: [{ nickname: "SBI Current", bankName: "State Bank of India", accountNo: "39207730053", ifsc: "SBIN0000552", branch: "Daund", upiId: "virajb3@sbi" }],
  B4: [{ nickname: "Canara Current", bankName: "Canara Bank", accountNo: "2614201007781", ifsc: "CNRB0002614", branch: "Belagavi", upiId: null }],
};

/** Each firm's jurisdiction town for the sample terms. */
const VIRAJ_JURISDICTION: Record<string, string> = { MB: "Baramati", B2: "Indapur", B3: "Daund", B4: "Belagavi" };
const SAMPLE = " (sample, owner to confirm)";

/** Sample terms (the owner still has to confirm the wording): "Standard" for every firm, plus "Subsidy sale" at Main Branch. */
export function virajTerms(code: string) {
  const place = VIRAJ_JURISDICTION[code] ?? "local";
  const standard = ["Goods once sold will not be taken back.", "Warranty as per the terms printed under each product.", "Interest at 18% a year on bills unpaid after 30 days.", `Subject to ${place} jurisdiction.`].map((l) => l + SAMPLE);
  const subsidy =
    code === "MB"
      ? ["Bill made out in the farmer's name for the subsidy claim.", "The subsidy is paid by the department to the farmer; the full bill amount is payable to us.", "Goods once sold will not be taken back.", `Subject to ${place} jurisdiction.`].map((l) => l + SAMPLE)
      : null;
  return { standard, subsidy };
}

export interface VirajContext {
  firms: Record<string, s.Firm>;
  /** Each firm's bank account ids, in VIRAJ_BANKS order. */
  banks: Record<string, string[]>;
  products: Record<ProductKey, s.InvItem>;
  suppliers: { machines: s.InvSupplier; spares: s.InvSupplier };
  today: string;
  log: (m: string) => void;
  /** Set by virajEmployees: employees by name, and each firm's salesperson for "Sold by". */
  employees?: Record<string, s.Employee>;
  soldBy?: Record<string, string>;
}

/** Firms, lists, suppliers and products. */
export async function loadVirajMasters(db: DB | Tx, log: (m: string) => void): Promise<VirajContext> {
  const today = todayInIndia();
  log("Adding the 4 firms (sample GSTINs and addresses, all editable)...");
  const firms: Record<string, s.Firm> = {};
  for (const [i, f] of VIRAJ_FIRMS.entries()) {
    const [row] = await db
      .insert(s.firms)
      .values({
        ...(i === 0 ? { id: s.DEFAULT_FIRM_ID, isPrimary: true } : {}),
        ...f,
        stateCode: stateFromGstin(f.gstin) ?? "27",
        salesPrefix: f.code,
        purchasePrefix: `${f.code}/PUR`,
        deliveryPrefix: `${f.code}/DN`,
        expensePrefix: `${f.code}/EXP`,
        sortOrder: i,
        // Demo: e-invoices on for every firm (the CA confirms the real setting from each firm's turnover).
        einvoiceNeeded: true,
      })
      .returning();
    firms[f.code] = row;
  }

  // Their own lists (the general defaults then fill only the lists that are still empty).
  await db.insert(s.invCategories).values(["Machines", "Spare parts", "Oil & lubricants"].map((name, i) => ({ name, sortOrder: i + 1 })));
  await db.insert(s.invUnits).values(["nos", "set", "can", "pcs", "litre"].map((name, i) => ({ name, sortOrder: i + 1 })));
  await db.insert(s.invPurposes).values(["Demo machine", "Workshop use", "Other"].map((name, i) => ({ name, sortOrder: i + 1 })));

  log("Adding suppliers and 9 products (sample GST rates and HSN codes: confirm with the CA)...");
  const machines = await createSupplier(db, { ...EMPTY_SUPPLIER_FORM, name: "Kisan Implements Pvt Ltd (sample supplier)", contactName: "Sales desk", phone: "9814000001", email: "sales@kisan-implements.example", gstin: "03AABCK1234F1Z2", address: "Sample address: Focal Point, Ludhiana, Punjab" });
  const spares = await createSupplier(db, { ...EMPTY_SUPPLIER_FORM, name: "Deccan Spares & Lubricants (sample supplier)", contactName: "Counter", phone: "9822000011", email: "orders@deccan-spares.example", gstin: "27AADFD5678G1Z9", address: "Sample address: Gultekdi, Pune, Maharashtra" });
  const cats = new Map((await db.select().from(s.invCategories)).map((c) => [c.name, c.id]));
  const units = new Map((await db.select().from(s.invUnits)).map((u) => [u.name, u.id]));
  const products = {} as Record<ProductKey, s.InvItem>;
  for (const p of VIRAJ_PRODUCTS) {
    products[p.key] = await createItem(db, {
      ...EMPTY_ITEM_FORM,
      name: p.name,
      categoryId: cats.get(p.cat)!,
      unitId: units.get(p.unit)!,
      reorderLevel: p.serial ? "2" : "10",
      reorderQty: p.serial ? "5" : "40",
      preferredSupplierId: p.serial || p.key === "BLD" ? machines.id : spares.id,
      hsnCode: p.hsn,
      model: p.model,
      gstPct: p.gst,
      hasSerials: p.serial,
      gstUnit: p.gstUnit,
      sellingPrice: p.sell,
      warrantyParts: [...p.warranty],
      storagePlace: p.serial ? "Yard" : "Spares rack",
    });
  }
  log("Adding the firms' bank accounts (sample numbers)...");
  const banks: Record<string, string[]> = {};
  for (const [code, list] of Object.entries(VIRAJ_BANKS)) {
    banks[code] = [];
    for (const [i, b] of list.entries()) banks[code].push((await saveBankAccount(db as DB, firms[code].id, null, { ...b, printOnInvoice: i === 0 })).id);
  }
  log("Adding sample terms for invoices...");
  for (const code of Object.keys(VIRAJ_BANKS)) {
    const { standard, subsidy } = virajTerms(code);
    for (const docType of ["TAX_INVOICE", "INTERFIRM_INVOICE"]) await saveTermsSet(db as DB, null, { firmId: firms[code].id, docType, name: "Standard", lines: standard, isDefault: true });
    if (subsidy) await saveTermsSet(db as DB, null, { firmId: firms[code].id, docType: "TAX_INVOICE", name: "Subsidy sale", lines: subsidy });
  }
  return { firms, banks, products, suppliers: { machines, spares }, today, log };
}

/** Serial numbers RT-101, RT-102, ... from a counter per product prefix. */
export function serialMaker() {
  const next: Record<string, number> = { "RT-": 103, "RS-": 201, "RX-": 301, "CV-": 401 };
  return (prefix: string, n: number) => Array.from({ length: n }, () => `${prefix}${next[prefix]++}`);
}

/** 10 farmers in different villages (sample names and mobiles). Customer A is from their own worked example. */
export const VIRAJ_FARMERS = [
  { name: "Customer A", mobile: "9876500001", village: "Nimgaon", pincode: "413130", taluka: "Indapur", district: "Pune" },
  { name: "Sanjay Patil", mobile: "9876500002", village: "Lasurne", pincode: "413104", taluka: "Indapur", district: "Pune" },
  { name: "Sanjay Patil", mobile: "9876500003", village: "Kalas", pincode: "413105", taluka: "Indapur", district: "Pune" },
  { name: "Vitthal Jagtap", mobile: "9876500004", village: "Malegaon", pincode: "413115", taluka: "Baramati", district: "Pune" },
  { name: "Suresh Kale", mobile: "9876500005", village: "Pandare", pincode: "413110", taluka: "Baramati", district: "Pune" },
  { name: "Balasaheb Shinde", mobile: "9876500006", village: "Kedgaon", pincode: "412203", taluka: "Daund", district: "Pune" },
  { name: "Dattatray Gaikwad", mobile: "9876500007", village: "Yavat", pincode: "412214", taluka: "Daund", district: "Pune" },
  { name: "Mahadev Nimbalkar", mobile: "9876500008", village: "Tardgaon", pincode: "415528", taluka: "Phaltan", district: "Satara" },
  { name: "Ashok Bhosale", mobile: "9876500009", village: "Sakharwadi", pincode: "415522", taluka: "Phaltan", district: "Satara" },
  { name: "Shree Ganesh Farms LLP", mobile: "9876500010", village: "Bhigwan", pincode: "413130", taluka: "Indapur", district: "Pune", gstin: "27AAJFS4321K1Z8", business: true },
] as const;

/** Farmers near Branch 4 (Karnataka, sample names and mobiles): Branch 4's customer sales go to them. */
export const VIRAJ_KA_FARMERS = [
  { name: "Basavaraj Patil", mobile: "9876500011", village: "Hukkeri", pincode: "591309", taluka: "Hukkeri", district: "Belagavi", state: "Karnataka", stateCode: "29" },
  { name: "Mallappa Kamble", mobile: "9876500012", village: "Gokak", pincode: "591307", taluka: "Gokak", district: "Belagavi", state: "Karnataka", stateCode: "29" },
] as const;

/** Customers are shared by all firms. Retail fields: type, mobile (the main search key), village, taluka, district. */
export async function loadVirajCustomers(db: DB | Tx, list: readonly (typeof VIRAJ_FARMERS)[number][] | readonly (typeof VIRAJ_KA_FARMERS)[number][] = VIRAJ_FARMERS) {
  const out: s.Customer[] = [];
  for (const f of list) {
    const business = "business" in f && f.business;
    const [row] = await db
      .insert(s.customers)
      .values({
        companyName: f.name,
        customerType: business ? "BUSINESS" : "FARMER",
        mobile: f.mobile,
        village: f.village,
        taluka: f.taluka,
        district: f.district,
        category: "MSME",
        addressLine1: `At post ${f.village}`,
        city: f.village,
        state: "state" in f ? f.state : "Maharashtra",
        stateCode: "stateCode" in f ? f.stateCode : "27",
        pincode: f.pincode,
        gstRegistered: business,
        gstin: "gstin" in f ? f.gstin : null,
        pan: "gstin" in f ? f.gstin.slice(2, 12) : "",
        pocName: f.name,
        pocPhone: f.mobile,
        pocEmail: "",
        status: "ACTIVE",
        creditDays: 0,
      })
      .returning();
    out.push(row);
  }
  return out;
}

/** Their worked example, step 1: Main Branch buys RT-101 and RT-102 at ₹60,000 each. */
export async function workedExamplePurchase(db: DB | Tx, x: VirajContext) {
  return createSupplierPurchase(
    db,
    {
      firmId: x.firms.MB.id,
      supplierId: x.suppliers.machines.id,
      supplierInvoiceNo: "KI/2025-26/1187",
      supplierInvoiceDate: "2026-01-02",
      purchaseDate: "2026-01-03",
      lines: [{ itemId: x.products.RT5.id, qty: "2", ratePaise: 60_000_00, serials: ["RT-101", "RT-102"] }],
      by: { name: "Sneha Kulkarni" },
    },
    { today: x.today },
  );
}

/** Opening purchases so every firm has machines and spares (about 40 units in all). */
export async function stockUpFirms(db: DB | Tx, x: VirajContext, rnd: () => number) {
  const serial = serialMaker();
  const plan: [string, ProductKey, number][] = [
    ["MB", "RT5", 6], ["MB", "RT6", 4], ["MB", "RT7", 3], ["MB", "CV9", 4],
    ["B2", "RT5", 3], ["B2", "CV9", 3],
    ["B3", "RT6", 3], ["B3", "RT5", 2], ["B3", "CV9", 2],
    ["B4", "RT7", 2], ["B4", "RT5", 2], ["B4", "CV9", 2],
  ];
  let bill = 1201;
  for (const code of ["MB", "B2", "B3", "B4"]) {
    const lines = plan.filter((p) => p[0] === code);
    const date = addDays(x.today, -175 + Math.floor(rnd() * 6));
    await createSupplierPurchase(
      db,
      {
        firmId: x.firms[code].id,
        supplierId: x.suppliers.machines.id,
        supplierInvoiceNo: `KI/${date.slice(0, 4)}/${bill++}`,
        supplierInvoiceDate: date,
        purchaseDate: date,
        lines: lines.map(([, key, n]) => {
          const p = VIRAJ_PRODUCTS.find((v) => v.key === key)!;
          return { itemId: x.products[key].id, qty: String(n), ratePaise: p.buy, serials: serial(p.prefix, n) };
        }),
        by: { name: "Sneha Kulkarni" },
      },
      { today: x.today },
    );
    await createSupplierPurchase(
      db,
      {
        firmId: x.firms[code].id,
        supplierId: x.suppliers.spares.id,
        supplierInvoiceNo: `DSL/${bill++}`,
        supplierInvoiceDate: date,
        purchaseDate: date,
        lines: (["BLD", "OIL", "BLT"] as const).map((key) => ({ itemId: x.products[key].id, qty: String(code === "MB" ? 60 : 25), ratePaise: VIRAJ_PRODUCTS.find((v) => v.key === key)!.buy })),
        by: { name: "Sneha Kulkarni" },
      },
      { today: x.today },
    );
  }
  return serial;
}

/** Sample e-way bill numbers (12 digits), the same after every reset. */
let ewbSeq = 0;
const nextEwbNo = () => `1812${String(40_000_000 + ++ewbSeq).padStart(8, "0")}`;
/** Road distance from Main Branch to each branch (sample). */
const KM_FROM_MB: Record<string, number> = { B2: 48, B3: 66, B4: 385 };

/** Sample acknowledgement numbers (15 digits), the same after every reset. */
let ackSeq = 0;
const b64url = (v: string) => Buffer.from(v).toString("base64url");
/**
 * A sample e-invoice result, shaped like the site's (docs/einvoice/SampleJson.json) but plainly not
 * real: the IRN is made the site's way (a hash of GSTIN, year, type and number) and the "signed" QR
 * code is unsigned, marked SAMPLE. Every demo e-invoice is printed with "SAMPLE, not a real e-invoice".
 */
async function sampleEinvResult(db: DB | Tx, einvoiceId: string, ackDate: string): Promise<EinvResult> {
  const [r] = await db
    .select({ e: s.einvoices, gstin: s.firms.gstin, buyer: s.sales.buyer, total: s.sales.totalPaise, hsn: sql<string>`(select hsn from sale_lines where sale_id = ${s.sales.id} order by line_no limit 1)` })
    .from(s.einvoices)
    .innerJoin(s.firms, eq(s.firms.id, s.einvoices.firmId))
    .innerJoin(s.sales, eq(s.sales.id, s.einvoices.saleId))
    .where(eq(s.einvoices.id, einvoiceId));
  const fy = r.e.docDate.slice(5, 7) >= "04" ? r.e.docDate.slice(0, 4) : String(Number(r.e.docDate.slice(0, 4)) - 1);
  const irn = createHash("sha256").update(`${r.gstin}${fy}-${String(Number(fy) + 1).slice(2)}${r.e.docType}${r.e.docNo}`).digest("hex");
  const dt = `${r.e.docDate.slice(8, 10)}/${r.e.docDate.slice(5, 7)}/${r.e.docDate.slice(0, 4)}`;
  const data = { SellerGstin: r.gstin, BuyerGstin: r.buyer?.gstin, DocNo: r.e.docNo, DocTyp: r.e.docType, DocDt: dt, TotInvVal: r.total / 100, ItemCnt: 1, MainHsnCode: r.hsn, Irn: irn };
  const signedQr = `${b64url(JSON.stringify({ alg: "none", typ: "SAMPLE" }))}.${b64url(JSON.stringify({ data: JSON.stringify(data), iss: "SAMPLE" }))}.SAMPLE-NOT-SIGNED`;
  return { irn, ackNo: `1120${String(10_000_000_000 + ++ackSeq).padStart(11, "0")}`, ackDate: `${ackDate} 11:${String(10 + (ackSeq % 45)).padStart(2, "0")}:00`, signedQr, docNo: r.e.docNo, docDate: r.e.docDate, sellerGstin: r.gstin, ewbNo: null, ewbDate: null, ewbValidTill: null };
}
/** The demo's e-invoice for a bill: file downloaded, then the (sample) result file uploaded. */
async function makeSampleEinvoice(db: DB | Tx, saleId: string, day: string) {
  const [e] = await db.select({ id: s.einvoices.id }).from(s.einvoices).where(eq(s.einvoices.saleId, saleId));
  if (!e) return;
  const by = { name: "Sneha Kulkarni" };
  await markEinvFileDownloaded(db, [e.id], { by });
  await saveEinvResults(db as DB, [await sampleEinvResult(db, e.id, day)], { by });
}

/**
 * An interfirm sale as it is done now: finalised; when an e-way bill is needed, the file is uploaded
 * on the site and its number entered; then dispatched (dispatch waits for the number).
 */
async function interfirmWithEwb(db: DB | Tx, input: InterfirmInput & { dispatch: NonNullable<InterfirmInput["dispatch"]> }, km: number, opts: { today: string; at: Date; dispatchAt: Date }) {
  const { dispatch, ...rest } = input;
  const sale = await finaliseInterfirmSale(db, rest, { today: opts.today, at: opts.at });
  if (sale.ewayBillNeeded) {
    await saveEwbDetails(db as DB, sale.id, { distanceKm: km, transMode: "ROAD", vehicleNo: dispatch.vehicleNo }, { by: input.by });
    await markEwbFileDownloaded(db, [sale.id], { by: { name: "Sneha Kulkarni" } });
    await enterEwbNumber(db as DB, sale.id, { ewbNo: nextEwbNo(), madeOn: opts.today, validTill: addDays(opts.today, validityDays(km)) }, { by: { name: "Sneha Kulkarni" }, today: opts.today });
  }
  // The e-invoice (every demo firm needs them): dispatch waits for its IRN.
  await makeSampleEinvoice(db, sale.id, opts.today);
  const d = await dispatchInterfirmSale(db, sale.id, dispatch, { by: input.by, today: opts.today, at: opts.dispatchAt });
  return { ...sale, dispatched: true, deliveryNo: d.deliveryNo };
}

/**
 * E-way bills of customer sales, in every status: older ones made (one cancelled on the site, one
 * marked Not needed); the last 10 days still to make (one file already downloaded).
 */
export async function virajEwayBills(db: DB | Tx, x: VirajContext) {
  const open = await db
    .select({ saleId: s.ewayBills.saleId, invoiceDate: s.sales.invoiceDate, vehicle: s.sales.vehicleNo })
    .from(s.ewayBills)
    .innerJoin(s.sales, eq(s.sales.id, s.ewayBills.saleId))
    .where(and(eq(s.ewayBills.status, "NEEDED"), eq(s.sales.kind, "RETAIL")))
    .orderBy(s.sales.invoiceDate, s.sales.invoiceNo);
  const cut = addDays(x.today, -10);
  const older = open.filter((o) => o.invoiceDate < cut);
  const recent = open.filter((o) => o.invoiceDate >= cut);
  const by = { name: "Sneha Kulkarni" };
  for (const [i, o] of older.entries()) {
    const km = 12 + ((i * 7) % 40);
    await saveEwbDetails(db as DB, o.saleId, { distanceKm: km, transMode: "ROAD", vehicleNo: ["MH 42 T 7781", "MH 42 AQ 2210", "KA 22 M 4410"][i % 3] }, { by });
    if (i === 3) {
      await markEwbNotNeeded(db as DB, o.saleId, "Sample: the customer took the machine from the shop in his own tractor trolley", { by });
      continue;
    }
    await enterEwbNumber(db as DB, o.saleId, { ewbNo: nextEwbNo(), madeOn: o.invoiceDate, validTill: addDays(o.invoiceDate, 1) }, { by, today: o.invoiceDate });
    if (i === 2) await cancelEwb(db as DB, o.saleId, "Sample: wrong vehicle number on the e-way bill", { by });
  }
  if (recent[0]) {
    await saveEwbDetails(db as DB, recent[0].saleId, { distanceKm: 28, transMode: "ROAD", vehicleNo: "MH 42 T 7781" }, { by });
    await markEwbFileDownloaded(db, [recent[0].saleId], { by });
  }
  x.log(`  E-way bills: ${older.length - 1} made (1 then cancelled), 1 not needed, ${recent.length} still to make.`);
}

/**
 * E-invoices of customer B2B bills (customers with a GSTIN), in every status: older ones done from
 * the result file (one typed by hand, so its QR code is missing); the last 10 days still to make
 * (one file already downloaded). Every demo e-invoice is marked SAMPLE.
 */
export async function virajEinvoices(db: DB | Tx, x: VirajContext) {
  const open = await db
    .select({ id: s.einvoices.id, saleId: s.einvoices.saleId, docDate: s.einvoices.docDate })
    .from(s.einvoices)
    .innerJoin(s.sales, eq(s.sales.id, s.einvoices.saleId))
    .where(and(eq(s.einvoices.status, "NEEDED"), eq(s.sales.kind, "RETAIL")))
    .orderBy(s.einvoices.docDate, s.einvoices.docNo);
  const cut = addDays(x.today, -10);
  const older = open.filter((o) => o.docDate < cut);
  const recent = open.filter((o) => o.docDate >= cut);
  const by = { name: "Sneha Kulkarni" };
  for (const [i, o] of older.entries()) {
    if (i === older.length - 1 && i > 1) continue; // one older bill still waiting (Needed)
    if (i === 1) {
      const r = await sampleEinvResult(db, o.id, o.docDate);
      await enterIrnByHand(db as DB, o.id, { irn: r.irn, ackNo: r.ackNo, ackDate: o.docDate }, { by });
    } else await makeSampleEinvoice(db, o.saleId!, o.docDate);
  }
  if (recent[0]) await markEinvFileDownloaded(db, [recent[0].id], { by });
  await db.update(s.einvoices).set({ isSample: true });
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.einvoices).where(eq(s.einvoices.status, "DONE"));
  const [{ m }] = await db.select({ m: sql<number>`count(*)::int` }).from(s.einvoices).where(sql`${s.einvoices.status} <> 'DONE'`);
  x.log(`  E-invoices: ${n} done (SAMPLE IRNs; 1 typed by hand without its QR code), ${m} still to make (1 file already downloaded).`);
}

/** Their people (sample names and pay; the owner sets the real ones). Names that match a demo user are linked to that sign-in. */
export const VIRAJ_EMPLOYEES: { firm: string; name: string; job: Job; salary: number; mobile: string }[] = [
  { firm: "MB", name: "Sneha Kulkarni", job: "ACCOUNTS", salary: 24000, mobile: "9822100001" },
  { firm: "MB", name: "Rahul More", job: "SALESPERSON", salary: 18000, mobile: "9822100002" },
  { firm: "MB", name: "Kiran Deshmukh", job: "ACCOUNTS", salary: 20000, mobile: "9822100003" },
  { firm: "MB", name: "Pooja Bhosale", job: "OTHER", salary: 16000, mobile: "9822100004" },
  { firm: "MB", name: "Mahesh Kamble", job: "SERVICE_MAN", salary: 15000, mobile: "9822100005" },
  { firm: "MB", name: "Dattatray Lokhande", job: "CRANE_OPERATOR", salary: 17000, mobile: "9822100006" },
  { firm: "MB", name: "Sachin Waghmare", job: "DRIVER", salary: 14000, mobile: "9822100007" },
  { firm: "B2", name: "Priya Shinde", job: "SALESPERSON", salary: 17000, mobile: "9822100008" },
  { firm: "B2", name: "Santosh Gaikwad", job: "HELPER", salary: 12000, mobile: "9822100009" },
  { firm: "B2", name: "Amol Chavan", job: "SERVICE_MAN", salary: 15000, mobile: "9822100010" },
  { firm: "B3", name: "Ganesh Jadhav", job: "BRANCH_MANAGER", salary: 26000, mobile: "9822100011" },
  { firm: "B3", name: "Vijay Kale", job: "SERVICE_MAN", salary: 15000, mobile: "9822100012" },
  { firm: "B3", name: "Sunil Pawar", job: "SALESPERSON", salary: 16000, mobile: "9822100013" },
  { firm: "B4", name: "Basavaraj Patil", job: "SALESPERSON", salary: 17000, mobile: "9822100014" },
  { firm: "B4", name: "Mallikarjun Hiremath", job: "SERVICE_MAN", salary: 15000, mobile: "9822100015" },
];

/** Points (samples, the owner sets the real ones): 500 per rotavator, 300 per cultivator, from 7 months ago; 250 per service visit; 1 point = ₹1. */
export async function virajIncentiveRules(db: DB | Tx, x: VirajContext) {
  const from = `${monthsBefore(x.today, 7)}-01`;
  for (const k of ["RT5", "RT6", "RT7"] as const) await saveIncentiveRule(db as DB, { itemId: x.products[k].id, points: 500, isActive: true, fromDate: from });
  await saveIncentiveRule(db as DB, { itemId: x.products.CV9.id, points: 300, isActive: true, fromDate: from });
  await saveVisitPoints(db as DB, { WARRANTY_REPAIR: 250, FREE_SERVICE: 250, PAID_SERVICE: 250, INSTALLATION: 250 });
}

/** Who sells in each firm ("Sold by" on the demo's customer sales). */
const SELLERS: Record<string, string> = { MB: "Rahul More", B2: "Priya Shinde", B3: "Sunil Pawar", B4: "Basavaraj Patil" };
const SERVICE_MEN: Record<string, string> = { MB: "Mahesh Kamble", B2: "Amol Chavan", B3: "Vijay Kale", B4: "Mallikarjun Hiremath" };

/** Their people, before any sale (so sales carry "Sold by"). */
export async function virajEmployees(db: DB | Tx, x: VirajContext) {
  const emp: Record<string, s.Employee> = {};
  for (const [i, e] of VIRAJ_EMPLOYEES.entries()) {
    emp[e.name] = await saveEmployee(db as DB, null, { firmId: x.firms[e.firm].id, name: e.name, job: e.job, mobile: e.mobile, salaryPaise: e.salary * 100, joinedOn: addDays(x.today, -400 - i * 37) }, { canPay: true });
  }
  x.employees = emp;
  x.soldBy = Object.fromEntries(Object.entries(SELLERS).map(([c, n]) => [c, emp[n].id]));
  return emp;
}

/**
 * About 40 service visits over 6 months on units the firms sold, most done by their service man
 * (each done visit earns him the visit incentive); the last few are still open.
 */
export async function virajServiceVisits(db: DB | Tx, x: VirajContext) {
  const rnd = seeded(20260611);
  const sold = await db
    .select({ serialNo: s.serialUnits.serialNo, firmId: s.sales.firmId, delivered: s.sales.deliveryDate })
    .from(s.serialUnits)
    .innerJoin(s.sales, eq(s.sales.id, s.serialUnits.saleId))
    .where(eq(s.serialUnits.status, "SOLD"))
    .orderBy(s.sales.deliveryDate, s.serialUnits.serialNo);
  const code = Object.fromEntries(Object.entries(x.firms).map(([c, f]) => [f.id, c]));
  const types = ["WARRANTY_REPAIR", "WARRANTY_REPAIR", "FREE_SERVICE", "PAID_SERVICE", "INSTALLATION"] as const;
  const complaints: Record<(typeof types)[number], string[]> = {
    WARRANTY_REPAIR: ["Gearbox noise", "Oil leak from side cover", "Blade shaft bearing hot", "Chain case knocking"],
    FREE_SERVICE: ["First free service (50 hours)", "Second free service"],
    PAID_SERVICE: ["Blades worn, change set", "Bearing change after warranty"],
    INSTALLATION: ["Fit to the tractor and show how to use", "Demo on the farm"],
  };
  // The work tiles (Settings > Service), by English name.
  await ensureWorkChoices(db);
  const tiles = Object.fromEntries((await db.select().from(s.serviceWorkChoices)).map((t) => [t.labelEn, t.id]));
  const work: Record<(typeof types)[number], string[][]> = {
    WARRANTY_REPAIR: [["Oil seal changed", "Gearbox oil changed"], ["Bearing changed"], ["Chain or gear repaired"]],
    FREE_SERVICE: [["Gearbox oil changed", "Bolts tightened", "Greasing done"], ["Greasing done", "Checked, no fault"]],
    PAID_SERVICE: [["Blades changed"], ["Bearing changed", "Greasing done"], ["Welding done"]],
    INSTALLATION: [["Bolts tightened", "Checked, no fault"]],
  };
  let tries = 0;
  let made = 0;
  let done = 0;
  for (let k = 0; k < 40; k++) {
    // The last 5 are planned for today and the next few days (still open).
    const open = k >= 35;
    const day = open ? addDays(x.today, k - 37) : addDays(x.today, -175 + Math.floor((k * 170) / 35));
    const madeOn = day > x.today ? x.today : day;
    const any = sold.filter((u) => u.delivered && u.delivered < madeOn);
    // Visit 36 is Vijay Kale's (Branch 3): open, after "Customer not there", for the Service man demo.
    const ok = k === 36 ? any.filter((u) => code[u.firmId] === "B3") : any;
    if (!ok.length) continue;
    const u = ok[Math.floor(rnd() * ok.length)];
    const c = code[u.firmId];
    const type = types[Math.floor(rnd() * types.length)];
    const list = complaints[type];
    const by = { name: c === "B3" ? "Ganesh Jadhav" : c === "MB" ? "Anil Pawar" : "Pooja Bhosale" };
    const v = await createVisit(db as DB, { firmId: u.firmId, serialNo: u.serialNo, visitType: type, complaint: list[Math.floor(rnd() * list.length)], employeeId: x.employees![SERVICE_MEN[c]].id, plannedDate: day }, { by, today: madeOn, at: ist(madeOn, 10) });
    made++;
    const doneDay = addDays(day, 1 + Math.floor(rnd() * 2));
    const man = { name: SERVICE_MEN[c] };
    // Some visits needed a second trip first: the farmer was out, or a part had to come.
    if ((!open && rnd() < 0.2) || k === 36) {
      const first = rnd() < 0.5 ? "NOT_THERE" : "PART_NEEDED";
      await recordVisitResult(db as DB, v.id, { outcome: k === 36 ? "NOT_THERE" : first }, { by: man, today: day, at: ist(day > x.today ? x.today : day, 12) });
      tries++;
    }
    if (!open && doneDay < x.today) {
      const pick = work[type][Math.floor(rnd() * work[type].length)];
      await recordVisitResult(db as DB, v.id, { outcome: "DONE", workChoiceIds: pick.map((n) => tiles[n]), notes: rnd() < 0.15 ? "Farmer happy" : null }, { by: man, today: doneDay, at: ist(doneDay, 16) });
      done++;
    }
  }
  x.log(`  ${made} service visits (${done} done, ${made - done} open; ${tries} tries that didn't finish one).`);
}

/**
 * Six months of salaries (paid on the 5th of the next month), each with the incentives earned by
 * the end of that month, and a few advances: Mahesh's ₹10,000 is taken back ₹2,500 a month,
 * Sachin's ₹5,000 has ₹2,000 taken back, Sunil's ₹3,000 is still to take back. This month's
 * incentives stay "Earned"; one hand-added incentive is paid with Pay now.
 */
export async function virajPayroll(db: DB | Tx, x: VirajContext) {
  const by = { name: "Anil Pawar" };
  const emp = x.employees!;
  const opts = (day: string) => ({ by, today: x.today, at: ist(day, 12) });
  const cash = (amountPaise: number): PaymentLine[] => [{ mode: "CASH", amountPaise }];
  const advance = (name: string, rupees: number, day: string, reason: string) => giveAdvance(db as DB, { employeeId: emp[name].id, amountPaise: rupees * 100, date: day, reason, payments: cash(rupees * 100) }, opts(day));
  const takeBack: Record<string, Record<string, number>> = { "Mahesh Kamble": {}, "Sachin Waghmare": {} };
  let salaries = 0;
  let withIncentives = 0;
  for (let k = 6; k >= 1; k--) {
    const month = monthsBefore(x.today, k);
    const nextFirst = `${monthsBefore(x.today, k - 1)}-01`;
    const paid = addDays(nextFirst, 4) > x.today ? x.today : addDays(nextFirst, 4);
    if (k === 4) await advance("Mahesh Kamble", 10000, addDays(nextFirst, -12), "Sample: hospital bill for his mother");
    if (k === 2) await advance("Sachin Waghmare", 5000, addDays(nextFirst, -20), "Sample: house rent deposit");
    if (k === 2) {
      // Rahul's hand-added 2,000 points, paid out on their own (Pay out points) before the salaries.
      await addIncentive(db as DB, { employeeId: emp["Rahul More"].id, points: 2000, date: addDays(nextFirst, -8), reason: "Sample: closed the 10-rotavator deal with Patil Farms" }, { by, today: x.today });
      await payOutPoints(db as DB, { employeeId: emp["Rahul More"].id, points: 2000, amountPaise: 2_000_00, date: addDays(nextFirst, -2), payments: [{ mode: "UPI", amountPaise: 2_000_00, bankAccountId: x.banks.MB[0], reference: "UPI 4410 2290 7781" }] }, opts(addDays(nextFirst, -2)));
    }
    if (k <= 3) takeBack["Mahesh Kamble"][month] = 2500;
    if (k === 1) takeBack["Sachin Waghmare"][month] = 2000;
    for (const e of VIRAJ_EMPLOYEES) {
      // Points earned before the 1st, less what was already paid out: paid out with the salary at 1 point = ₹1.
      const [{ earned }] = await db.select({ earned: sql<number>`coalesce(sum(${s.incentives.points}), 0)::int` }).from(s.incentives).where(and(eq(s.incentives.employeeId, emp[e.name].id), lt(s.incentives.earnedOn, nextFirst)));
      const [{ out }] = await db.select({ out: sql<number>`coalesce(sum(${s.pointPayouts.points}), 0)::int` }).from(s.pointPayouts).where(eq(s.pointPayouts.employeeId, emp[e.name].id));
      const pts = Math.max(0, Number(earned) - Number(out));
      const inc = pts * 100;
      if (pts) withIncentives++;
      const back = (takeBack[e.name]?.[month] ?? 0) * 100;
      const net = e.salary * 100 - back + inc;
      const bank = x.banks[e.firm][0];
      const payments: PaymentLine[] = e.job === "HELPER" || e.job === "DRIVER" ? cash(net) : [{ mode: "NEFT", amountPaise: net, bankAccountId: bank, reference: `SAL${month.replace("-", "")}${String(salaries).padStart(4, "0")}` }];
      await paySalary(db as DB, { employeeId: emp[e.name].id, month, date: paid, salaryPaise: e.salary * 100, advanceBackPaise: back, points: pts || undefined, pointsPaise: pts ? inc : undefined, payments }, opts(paid));
      salaries++;
    }
  }
  await advance("Sunil Pawar", 3000, x.today, "Sample: school fees for his daughter");
  x.log(`  ${VIRAJ_EMPLOYEES.length} employees, ${salaries} salaries over 6 months (${withIncentives} with points paid out), 3 advances (some taken back), 2,000 points paid out on their own.`);
  return emp;
}

/**
 * Main Branch's crane (sample: the owner confirms which firm owns it): about 60 jobs over 6 months,
 * charged by hours, days or a fixed amount, mostly paid (some split, some still due), with diesel
 * and repair expenses tagged to it.
 */
/** Corrections: one bill cancelled by mistake (money kept as booking amount) and one rotavator returned (credit note). RT-102 stays In transit for the walkthrough. */
export async function virajCorrections(db: DB | Tx, x: VirajContext) {
  const by = { name: "Sneha Kulkarni" };
  const recent = await db
    .select({ id: s.sales.id, invoiceNo: s.sales.invoiceNo })
    .from(s.sales)
    .innerJoin(s.einvoices, eq(s.einvoices.saleId, s.sales.id))
    .where(and(eq(s.sales.kind, "RETAIL"), eq(s.sales.status, "FINAL"), eq(s.einvoices.status, "NEEDED"), eq(s.sales.firmId, x.firms.MB.id)))
    .orderBy(sql`${s.sales.invoiceDate} desc`)
    .limit(1);
  let cancelled = "";
  if (recent[0]) {
    const paid = Number((await db.execute<{ n: string }>(sql`select coalesce(sum(total_paise), 0) as n from receipts where sale_id = ${recent[0].id}`)).rows[0].n);
    await cancelBill(db as DB, recent[0].id, { reason: "Wrong customer chosen", money: paid > 0 ? "BOOKING" : null }, { by, today: x.today });
    cancelled = recent[0].invoiceNo ?? "";
  }
  // A rotavator returned on an older bill (with an e-invoice): the credit note needs its own e-invoice.
  const [ret] = await db
    .select({ saleId: s.sales.id, lineId: s.saleLines.id, serials: s.saleLines.serials, invoiceDate: s.sales.invoiceDate })
    .from(s.saleLines)
    .innerJoin(s.sales, eq(s.sales.id, s.saleLines.saleId))
    .innerJoin(s.einvoices, eq(s.einvoices.saleId, s.sales.id))
    .where(and(eq(s.sales.kind, "RETAIL"), eq(s.sales.status, "FINAL"), eq(s.einvoices.status, "DONE"), sql`cardinality(${s.saleLines.serials}) > 0`))
    .orderBy(sql`${s.sales.invoiceDate} desc`)
    .limit(1);
  let returned = "";
  if (ret) {
    const day = addDays(x.today, -3) > ret.invoiceDate ? addDays(x.today, -3) : x.today;
    const n = await createNote(db as DB, { saleId: ret.saleId, kind: "RETURN", reason: "Customer returned it: wrong size for his tractor", date: day, lines: [{ saleLineId: ret.lineId, serials: [ret.serials[0]] }], money: "BOOKING" }, { by, today: x.today });
    returned = `${n.noteNo} (${ret.serials[0]})`;
  }
  x.log(`  Corrections: bill ${cancelled || "none"} cancelled; return ${returned || "none"}; RT-102 still In transit.`);
}

/** Money between firms and from customers: Branch 2 paid ₹50,000 of what it owes Main Branch; one farmer left a booking amount at Branch 2. */
export async function virajMoney(db: DB | Tx, x: VirajContext) {
  const by = { name: "Sneha Kulkarni" };
  const bills = await openInterfirmBills(db, x.firms.B2.id, x.firms.MB.id);
  let paid = "";
  if (bills.length) {
    // Part of the oldest bill (the RT-101/RT-102 one), so it shows Part paid and RT-102 can still be sent back.
    const amount = Math.min(50_000_00, bills[0].duePaise);
    const r = await payFirm(db as DB, { payerFirmId: x.firms.B2.id, payeeFirmId: x.firms.MB.id, amountPaise: amount, mode: "RTGS", fromBankAccountId: x.banks.B2[0], toBankAccountId: x.banks.MB[0], reference: "UTR2026112001", date: addDays(x.today, -5) }, { by, today: x.today });
    paid = `${r.paymentNo} (${r.bills.map((b) => b.invoiceNo).join(", ")})`;
  }
  const [farmer] = await db.select().from(s.customers).where(sql`${s.customers.village} is not null and ${s.customers.gstin} is null`).orderBy(s.customers.companyName).limit(1);
  let booked = "";
  if (farmer) {
    const t = await takeBooking(db as DB, { firmId: x.firms.B2.id, customerId: farmer.id, forWhat: "Rotavator 7 ft, delivery after harvest", lines: [{ mode: "CASH", amountPaise: 10_000_00 }], date: addDays(x.today, -7) }, { by: { name: "Priya Shinde" }, today: x.today });
    booked = `${farmer.companyName} ₹10,000 (${t.receiptNo})`;
  }
  x.log(`  Money: Branch 2 paid Main Branch ${paid || "nothing"}; booking amount: ${booked || "none"}.`);
}

/** Parts used on visits: a warranty repair at Branch 2 (blades free, claimed to the maker as a Draft) and a paid service (oil, billed with a service charge). */
export async function virajServiceParts(db: DB | Tx, x: VirajContext) {
  const by = { name: "Ganesh Jadhav" };
  const prod = x.products;
  const recent = await db
    .select({ serialNo: s.serialUnits.serialNo, firmId: s.sales.firmId, delivered: s.sales.deliveryDate })
    .from(s.serialUnits)
    .innerJoin(s.sales, eq(s.sales.id, s.serialUnits.saleId))
    .where(and(eq(s.serialUnits.status, "SOLD"), eq(s.sales.firmId, x.firms.B3.id), sql`${s.sales.deliveryDate} >= ${addDays(x.today, -120)}`, sql`${s.serialUnits.serialNo} like 'R%'`))
    .orderBy(sql`${s.sales.deliveryDate} desc`)
    .limit(2);
  if (recent.length < 2) return x.log("  Parts used: no recent rotavators at Branch 3.");
  await ensureWorkChoices(db);
  const tiles = Object.fromEntries((await db.select().from(s.serviceWorkChoices)).map((t) => [t.labelEn, t.id]));
  const man = x.employees!["Vijay Kale"].id;
  const day = addDays(x.today, -2);
  const w = await createVisit(db as DB, { firmId: x.firms.B3.id, serialNo: recent[0].serialNo, visitType: "WARRANTY_REPAIR", complaint: "Two blades broke in normal soil", employeeId: man, plannedDate: day }, { by, today: day });
  await recordVisitResult(db as DB, w.id, { outcome: "DONE", workChoiceIds: [tiles["Blades changed"], tiles["Bolts tightened"]], parts: [{ itemId: prod.BLD.id, qty: 1 }, { itemId: prod.BLT.id, qty: 1 }] }, { by: { name: "Vijay Kale" }, today: day });
  const claim = await makeClaim(db as DB, w.id, { by: { name: "Sneha Kulkarni" }, today: x.today });
  const p = await createVisit(db as DB, { firmId: x.firms.B3.id, serialNo: recent[1].serialNo, visitType: "PAID_SERVICE", complaint: "Oil change and greasing", employeeId: man, plannedDate: day }, { by, today: day });
  await recordVisitResult(db as DB, p.id, { outcome: "DONE", workChoiceIds: [tiles["Gearbox oil changed"], tiles["Greasing done"]], parts: [{ itemId: prod.OIL.id, qty: 1 }] }, { by: { name: "Vijay Kale" }, today: day });
  const bill = await makeServiceBill(db as DB, p.id, { serviceChargePaise: 300_00 }, { by, today: x.today });
  x.log(`  Parts used: ${w.visitNo} (blades free under warranty, claim ${claim.claimNo} Draft); ${p.visitNo} (oil, service bill ${bill.invoiceNo}).`);
}

export async function virajCrane(db: DB | Tx, x: VirajContext) {
  const rnd = seeded(20260720);
  const crane = await saveCrane(db as DB, null, { firmId: x.firms.MB.id, name: "Crane 1", vehicleNo: "MH 42 T 9090" });
  const farmers = await db.select().from(s.customers).where(eq(s.customers.stateCode, "27"));
  const others = [
    { name: "Shree Ganesh Borewells", mobile: "9822300101" },
    { name: "Baramati Sugar Co-op (sample)", mobile: "9822300102" },
    { name: "Patil Construction", mobile: "9822300103" },
    { name: "Gram Panchayat Malegaon", mobile: null },
  ];
  const work = ["Lifted borewell pipes", "Unloaded rotavators from the truck", "Shifted a transformer", "Lifted a water tank onto the roof", "Pulled a tractor out of the canal", "Placed RCC pipes for the culvert"];
  const places = ["Malegaon", "Supe", "Morgaon", "Jejuri", "Indapur", "Baramati MIDC"];
  const operator = x.employees?.["Dattatray Lokhande"]?.id ?? null;
  const by = { name: "Sneha Kulkarni" };
  let jobs = 0;
  let due = 0;
  for (let k = 0; k < 60; k++) {
    const day = addDays(x.today, -178 + Math.floor((k * 176) / 60));
    const r = rnd();
    const charge = r < 0.65 ? "HOURS" : r < 0.85 ? "DAYS" : "FIXED";
    const qty = charge === "HOURS" ? String(2 + Math.floor(rnd() * 9) / 2) : charge === "DAYS" ? String(1 + Math.floor(rnd() * 2)) : null;
    const rate = charge === "HOURS" ? 1_800_00 : charge === "DAYS" ? 12_000_00 : [3_500_00, 4_000_00, 5_000_00][Math.floor(rnd() * 3)];
    const party = rnd() < 0.55 ? { customerId: farmers[Math.floor(rnd() * farmers.length)].id } : (() => { const o = others[Math.floor(rnd() * others.length)]; return { partyName: o.name, partyMobile: o.mobile }; })();
    const amount = charge === "FIXED" ? rate : Math.round(Number(qty) * rate);
    const pay = rnd();
    const cashPart = Math.round(amount * 0.4 / 100) * 100;
    const payments: PaymentLine[] | null =
      pay < 0.55
        ? [{ mode: "CASH", amountPaise: amount }]
        : pay < 0.75
          ? [{ mode: "UPI", amountPaise: amount, bankAccountId: x.banks.MB[0], reference: `UPI 77${String(k).padStart(4, "0")} 1290` }]
          : pay < 0.88
            ? [{ mode: "CASH", amountPaise: cashPart }, { mode: "UPI", amountPaise: amount - cashPart, bankAccountId: x.banks.MB[0], reference: `UPI 88${String(k).padStart(4, "0")} 4410` }]
            : null;
    const j = await saveCraneJob(db as DB, { craneId: crane.id, jobDate: day, ...party, place: places[Math.floor(rnd() * places.length)], workDone: work[Math.floor(rnd() * work.length)], chargeBy: charge, qty, ratePaise: rate, operatorId: operator, payments }, { by, today: day, at: ist(day, 17) });
    jobs++;
    // Some unpaid jobs are paid a week later; the most recent stay due.
    if (!payments && addDays(day, 7) < x.today && rnd() < 0.6) await receiveCranePayment(db as DB, j.id, { lines: [{ mode: "CASH", amountPaise: j.amountPaise }], receivedOn: addDays(day, 7) }, { by, today: addDays(day, 7), at: ist(addDays(day, 7), 12) });
    else if (!payments) due++;
  }
  // Diesel about every 10 days, and a few repairs, tagged to the crane.
  let exp = 0;
  for (let d = -175; d < -2; d += 9 + Math.floor(rnd() * 4)) {
    const day = addDays(x.today, d);
    const e = await addExpense(db, { firmId: x.firms.MB.id, expenseDate: day, category: "Fuel", amountPaise: (2_500 + Math.floor(rnd() * 15) * 100) * 100, note: "Diesel for Crane 1 (sample)", craneId: crane.id, by: { name: "Dattatray Lokhande" } }, { today: day, at: ist(day, 9) });
    await decideExpense(db, e.id, { approve: true, byName: "Sneha Kulkarni", at: ist(addDays(day, 1), 10) });
    exp++;
  }
  for (const [d, rupees, note] of [[-140, 8_500, "Hydraulic hose changed"], [-90, 3_200, "Wire rope greased and checked"], [-35, 14_000, "Boom cylinder seal kit"]] as const) {
    const day = addDays(x.today, d);
    const e = await addExpense(db, { firmId: x.firms.MB.id, expenseDate: day, category: "Repairs", amountPaise: rupees * 100, note: `${note} (sample)`, craneId: crane.id, by: { name: "Dattatray Lokhande" } }, { today: day, at: ist(day, 15) });
    await decideExpense(db, e.id, { approve: true, byName: "Sneha Kulkarni", at: ist(addDays(day, 1), 10) });
    exp++;
  }
  x.log(`  Crane 1: ${jobs} jobs (${due} still due), ${exp} expenses tagged to it.`);
}

/** India time on a day, e.g. ist("2026-01-08", 11, 30). */
export const ist = (day: string, hh = 11, mm = 0) => new Date(`${day}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:30`);

/**
 * Their worked example, steps 2 and 3: Main Branch sells RT-101 and RT-102 to Branch 2 at ₹65,000
 * each (finalised and dispatched on 5 Jan 2026); Branch 2 received RT-101 on 8 Jan. RT-102 stays
 * In transit, so the demo can scan it live.
 */
export async function workedExampleInterfirm(db: DB | Tx, x: VirajContext) {
  const sale = await interfirmWithEwb(
    db,
    {
      sellerFirmId: x.firms.MB.id,
      buyerFirmId: x.firms.B2.id,
      invoiceDate: "2026-01-05",
      lines: [{ itemId: x.products.RT5.id, serials: ["RT-101", "RT-102"], ratePaise: 65_000_00 }],
      dispatch: { vehicleNo: "MH 42 T 7781", driverName: "Ramesh Jadhav" },
      by: { name: "Kiran Deshmukh" },
    },
    KM_FROM_MB.B2,
    { today: "2026-01-05", at: ist("2026-01-05", 10, 15), dispatchAt: ist("2026-01-05", 16, 40) },
  );
  await receiveShipment(db, { saleId: sale.id, firmId: x.firms.B2.id, serials: ["RT-101"], by: { name: "Santosh Gaikwad" } }, { today: "2026-01-08", at: ist("2026-01-08", 11, 5) });
  return sale;
}

/** Their worked example, step 4: Branch 2 delivers RT-101 to Customer A on 10 Jan 2026 at ₹78,000 before tax (DEL-042). */
export async function workedExampleSale(db: DB | Tx, x: VirajContext, customerA: s.Customer) {
  return saveAndDeliverSale(
    db,
    {
      firmId: x.firms.B2.id,
      customerId: customerA.id,
      invoiceDate: "2026-01-10",
      lines: [{ itemId: x.products.RT5.id, serials: ["RT-101"], ratePaise: 78_000_00 }],
      delivery: { deliveryNo: "DEL-042", deliveryDate: "2026-01-10", deliveredBy: "Priya Shinde" },
      payments: [{ mode: "UPI", amountPaise: 87_360_00, bankAccountId: x.banks.B2[0], reference: "UPI 6011 2245 8890" }],
      by: { name: "Priya Shinde" },
      soldByEmployeeId: x.soldBy?.B2 ?? null,
    },
    { today: "2026-01-10", at: ist("2026-01-10", 12, 20) },
  );
}

/**
 * About 6 months of business, day by day (so stock always exists when it is used): customer sales
 * in every firm, Main Branch supplying the branches (interfirm, dispatched and received), restocking,
 * and expenses. Fixed random seed: the same story after every reset.
 */
export async function loadVirajVolume(db: DB | Tx, x: VirajContext, farmers: s.Customer[], rnd: () => number, serial: (prefix: string, n: number) => string[], kaFarmers: s.Customer[] = farmers) {
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)];
  const people: Record<string, string> = { MB: "Rahul More", B2: "Priya Shinde", B3: "Ganesh Jadhav", B4: "Vitthal Kadam" };
  const codes = ["MB", "B2", "B3", "B4"] as const;
  const available = async (firmId: string, itemId?: string) =>
    db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, firmId), eq(s.serialUnits.status, "AVAILABLE"), itemId ? eq(s.serialUnits.itemId, itemId) : undefined));
  const qtyIn = async (firmId: string, itemId: string) => Number((await db.select().from(s.invStock).where(and(eq(s.invStock.firmId, firmId), eq(s.invStock.itemId, itemId))))[0]?.qtyOnHand ?? 0);
  const machine = (key: string) => VIRAJ_PRODUCTS.find((p) => x.products[p.key].id === key);
  let bill = 3001;
  const counts = { retail: 0, interfirm: 0, expenses: 0 };
  for (let d = -168; d <= -1; d++) {
    const day = addDays(x.today, d);
    const at = (h: number) => ist(day, h, Math.floor(rnd() * 59));
    // Main Branch restocks machines every 4 weeks.
    if ((d + 168) % 28 === 0) {
      const lines = (["RT5", "RT6", "RT7", "CV9"] as const).map((k) => {
        const p = VIRAJ_PRODUCTS.find((v) => v.key === k)!;
        const n = k === "RT5" ? 4 : k === "CV9" ? 3 : 2;
        return { itemId: x.products[k].id, qty: String(n), ratePaise: p.buy + Math.round(rnd() * 4) * 250_00, serials: serial(p.prefix, n) };
      });
      await createSupplierPurchase(db, { firmId: x.firms.MB.id, supplierId: x.suppliers.machines.id, supplierInvoiceNo: `KI/${day.slice(0, 4)}/${bill++}`, supplierInvoiceDate: day, purchaseDate: day, lines, by: { name: "Sneha Kulkarni" } }, { today: day });
      for (const c of codes)
        await createSupplierPurchase(db, { firmId: x.firms[c].id, supplierId: x.suppliers.spares.id, supplierInvoiceNo: `DSL/${bill++}`, supplierInvoiceDate: day, purchaseDate: day, lines: (["BLD", "OIL", "BLT"] as const).map((k) => ({ itemId: x.products[k].id, qty: String(c === "MB" ? 20 : 10), ratePaise: VIRAJ_PRODUCTS.find((v) => v.key === k)!.buy })), by: { name: "Sneha Kulkarni" } }, { today: day });
    }
    // Every 9 days Main Branch sends machines to a branch; it arrives 2 days later.
    if ((d + 168) % 9 === 4) {
      const to = codes[1 + (Math.floor((d + 168) / 9) % 3)];
      const units = (await available(x.firms.MB.id)).slice(0, 2 + Math.floor(rnd() * 2));
      if (units.length) {
        const byItem = new Map<string, string[]>();
        for (const u of units) byItem.set(u.itemId, [...(byItem.get(u.itemId) ?? []), u.serialNo]);
        const sale = await interfirmWithEwb(
          db,
          {
            sellerFirmId: x.firms.MB.id,
            buyerFirmId: x.firms[to].id,
            invoiceDate: day,
            lines: [...byItem].map(([itemId, serials]) => ({ itemId, serials, ratePaise: Math.round((machine(itemId)!.buy * 1.08) / 100_00) * 100_00 })),
            dispatch: { vehicleNo: pick(["MH 42 T 7781", "MH 42 AQ 2210", "MH 12 KR 9081"]), driverName: pick(["Ramesh Jadhav", "Sunil Mane"]) },
            by: { name: "Kiran Deshmukh" },
          },
          KM_FROM_MB[to],
          { today: day, at: at(10), dispatchAt: at(15) },
        );
        counts.interfirm++;
        const arrive = addDays(day, 2);
        if (arrive < x.today)
          await receiveShipment(db, { saleId: sale.id, firmId: x.firms[to].id, serials: units.map((u) => u.serialNo), by: { name: to === "B2" ? "Santosh Gaikwad" : people[to] } }, { today: arrive, at: ist(arrive, 11, 20) });
      }
    }
    // Customer sales: each firm sells now and then (busier in Main Branch).
    for (const c of codes) {
      if (rnd() > (c === "MB" ? 0.16 : 0.1)) continue;
      const firm = x.firms[c];
      // Branch 4 (out of state) sells to farmers near it; the same random draw either way.
      const near = c === "B4" ? kaFarmers : farmers;
      const farmer = near[Math.floor(rnd() * near.length)];
      const lines: { itemId: string; serials?: string[]; qty?: string; ratePaise: number; discountPaise?: number }[] = [];
      if (rnd() < 0.6) {
        const u = pick(await available(firm.id));
        if (u) {
          const p = machine(u.itemId)!;
          lines.push({ itemId: u.itemId, serials: [u.serialNo], ratePaise: Number(p.sell) * 100, discountPaise: rnd() < 0.3 ? 1_000_00 : 0 });
        }
      }
      for (const k of ["BLD", "OIL", "BLT"] as const) {
        if (rnd() < 0.35 && (await qtyIn(firm.id, x.products[k].id)) >= 4) lines.push({ itemId: x.products[k].id, qty: String(1 + Math.floor(rnd() * 3)), ratePaise: Number(VIRAJ_PRODUCTS.find((v) => v.key === k)!.sell) * 100 });
      }
      if (!lines.length) continue;
      const r = await saveAndDeliverSale(db, { firmId: firm.id, customerId: farmer.id, invoiceDate: day, lines, delivery: { deliveryDate: day, deliveredBy: people[c] }, by: { name: people[c] }, soldByEmployeeId: x.soldBy?.[c] ?? null }, { today: day, at: at(12) });
      counts.retail++;
      const pay = rnd();
      if (pay < 0.85) {
        // Same random draws as before split payments, so the rest of the story stays the same.
        const ref = pay < 0.4 ? null : `${Math.floor(rnd() * 900000 + 100000)}`;
        const bank = x.banks[c][0];
        const half = Math.round(r.totalPaise / 2 / 100) * 100;
        const lines: PaymentLine[] =
          pay < 0.25 ? [{ mode: "CASH", amountPaise: r.totalPaise }]
          : pay < 0.4 ? [{ mode: "CASH", amountPaise: half }, { mode: "UPI", amountPaise: r.totalPaise - half, bankAccountId: bank }]
          : pay < 0.6 ? [{ mode: "UPI", amountPaise: r.totalPaise, bankAccountId: bank, reference: `UPI ${ref}` }]
          : pay < 0.7 ? [{ mode: "NEFT", amountPaise: r.totalPaise, bankAccountId: bank, reference: `UTR ${ref}` }]
          : pay < 0.75 ? [{ mode: "UPI", amountPaise: half, bankAccountId: bank, reference: `UPI ${ref}` }]
          : [{ mode: c === "MB" ? "RTGS" : "NEFT", amountPaise: half, bankAccountId: bank, reference: `UTR ${ref}` }];
        await receiveSalePayment(db, r.id, { lines, receivedOn: day }, { by: { name: people[c] }, today: day, at: at(13) });
      }
    }
    // Expenses: a few a week across the firms; the last 10 days still wait for approval.
    if (rnd() < 0.45) {
      const c = pick(codes);
      const cat = pick(["Fuel", "Fuel", "Travel", "Repairs", "Office", "Other"] as const);
      const amount = cat === "Fuel" ? 400 + Math.floor(rnd() * 12) * 100 : cat === "Repairs" ? 1500 + Math.floor(rnd() * 20) * 250 : 200 + Math.floor(rnd() * 15) * 50;
      const e = await addExpense(db, { firmId: x.firms[c].id, expenseDate: day, category: cat, amountPaise: amount * 100, note: cat === "Other" ? "Tea and snacks for the farmers' meet" : cat === "Fuel" ? "Delivery tempo" : null, by: { name: people[c] } }, { today: day, at: at(17) });
      counts.expenses++;
      if (d < -10) await decideExpense(db, e.id, { approve: !(cat === "Other" && rnd() < 0.5), reason: "Not a business expense", byName: "Sneha Kulkarni", at: ist(addDays(day, 1), 10) });
    }
  }
  x.log(`  ${counts.retail} customer sales, ${counts.interfirm} interfirm sales, ${counts.expenses} expenses over 6 months.`);
}

export async function loadVirajDemo(db: DB | Tx, opts: { log?: (m: string) => void; blobFolder?: BlobEnv } = {}) {
  const log = opts.log ?? (() => {});
  const rnd = seeded();
  ewbSeq = 0;
  const x = await loadVirajMasters(db, log);
  log("Incentive rules and employees...");
  await virajIncentiveRules(db, x);
  await virajEmployees(db, x);
  log("Their worked example: Main Branch buys RT-101 and RT-102 at ₹60,000 each...");
  await workedExamplePurchase(db, x);
  log("Their worked example: Main Branch sells both to Branch 2 at ₹65,000 (dispatched); Branch 2 has received RT-101, RT-102 is In transit...");
  await workedExampleInterfirm(db, x);
  log("Stocking up every firm...");
  const serial = await stockUpFirms(db, x, rnd);
  log("Adding 10 farmers in different villages...");
  const farmers = await loadVirajCustomers(db);
  const kaFarmers = await loadVirajCustomers(db, VIRAJ_KA_FARMERS);
  log("Their worked example: Branch 2 delivered RT-101 to Customer A on 10 Jan 2026 at ₹78,000 (DEL-042)...");
  await workedExampleSale(db, x, farmers[0]);
  log("Six months of sales, interfirm supplies, restocking and expenses...");
  await loadVirajVolume(db, x, farmers.slice(1), rnd, serial, kaFarmers);
  log("E-way bills in every status...");
  await virajEwayBills(db, x);
  log("E-invoices in every status...");
  await virajEinvoices(db, x);
  log("Service visits...");
  await virajServiceVisits(db, x);
  log("Crane jobs...");
  await virajCrane(db, x);
  log("Salaries (with incentives) and advances...");
  await virajPayroll(db, x);
  log("Corrections (a cancelled bill and a return)...");
  await virajCorrections(db, x);
  log("Interfirm payment and a booking amount...");
  await virajMoney(db, x);
  log("Parts used on service visits, a service bill and a claim to the maker...");
  await virajServiceParts(db, x);
  log("Enquiries (half from Meta ads), with follow-ups, won ones linked to their bills...");
  await virajEnquiries(db, x);
  log("Subsidy cases in every status, with booking amounts and sample documents...");
  await virajSubsidyCases(db, x, { blobFolder: opts.blobFolder ?? "local" });
  // A stock count done at Branch 3 last month (the spares shelf).
  const c = await startCount(db, { firmId: x.firms.B3.id, categoryId: (await db.select().from(s.invCategories).where(eq(s.invCategories.name, "Spare parts")))[0].id }, { today: addDays(x.today, -30) });
  for (const l of await db.select().from(s.invCountLines).where(eq(s.invCountLines.countId, c.id))) await saveCountLine(db, l.id, l.systemQty);
  await completeCount(db, c.id, { today: addDays(x.today, -30) });
  const [{ n }] = await db.select({ n: s.serialUnits.id }).from(s.serialUnits).where(eq(s.serialUnits.serialNo, "RT-101"));
  if (!n) throw new Error("RT-101 is missing after the demo load.");
  return x;
}
