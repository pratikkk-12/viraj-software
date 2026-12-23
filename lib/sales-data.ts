/**
 * Customer sales for pages: the list, one sale (with its warranty and payments), the sale form,
 * the GST invoice PDF (customer and interfirm), and retail customers. Sales staff see customers,
 * products, available serial numbers and selling prices only: never costs or suppliers.
 */
import "server-only";
import { accountantView } from "@/lib/cost-view";
import QRCode from "qrcode";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { leads, customers, employees, ewayBills, firms, invItems, invStock, invUnits, saleLines, sales, serialUnits, settings, warranties, einvoices } from "@/db/schema";
import { bankAccountOptions, invoiceBankAccount, receiptsForSale } from "@/lib/receipts-data";
import { termsForForm } from "@/lib/terms-data";
import { einvPanel } from "@/lib/einvoice-data";
import { ewbPanel, ewbSaleArgs } from "@/lib/ewaybill-data";
import { dueSql, paidSql } from "@/db/bill-due";
import { correctionsOf } from "@/lib/corrections-data";
import { formatEwbNo } from "@/lib/ewaybill-rules";
import { can } from "@/lib/auth/can";
import { need } from "@/lib/auth/guard";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { inFirms } from "@/lib/inventory/firm-view";
import { todayInIndia } from "@/lib/tickets";
import { partStatus, productStatus } from "@/lib/warranty";

/** Is this a dealer (retail customers: farmers, villages, mobiles) rather than a lab (companies)? */
export async function isDealerProfile() {
  await connection();
  await need();
  const [s] = await db.select({ set: settings.comingSoonSet }).from(settings).where(eq(settings.id, 1));
  return s?.set === "dealer";
}

/** Customer sales of the firms on screen, newest first, with what's been paid. */
export async function listSales(q = "", opts: { due?: boolean } = {}) {
  await connection();
  await need(["sales.create", "money.sale_prices"]);
  const ctx = await getFirmContext();
  const t = q.trim();
  const rows = await db.execute<{ id: string; invoice_no: string; invoice_date: string; delivery_date: string | null; buyer: { name: string; mobile?: string; village?: string }; total_paise: string; paid: string; due: string; status: string; units: string; firm: string; by: string | null }>(sql`
    select s.id, s.invoice_no, s.invoice_date::text, s.delivery_date::text, s.buyer, s.total_paise, s.status, f.short_name as firm, s.created_by_name as by,
      ${paidSql("s")} as paid, ${dueSql("s")} as due,
      (select coalesce(sum(cardinality(l.serials)), 0) from sale_lines l where l.sale_id = s.id) as units
    from sales s join firms f on f.id = s.firm_id
    where s.kind = 'RETAIL' and s.status in ('FINAL', 'CANCELLED') and ${inFirms("s.firm_id", ctx.inView)}
    ${t ? sql`and (s.invoice_no ilike ${`%${t}%`} or s.buyer->>'name' ilike ${`%${t}%`} or s.buyer->>'mobile' like ${`%${t.replace(/\D/g, "") || "~"}%`} or exists (select 1 from sale_lines l where l.sale_id = s.id and ${t.toUpperCase()} = any(l.serials)))` : sql``}
    ${opts.due ? sql`and ${dueSql("s")} > 0` : sql``}
    order by s.invoice_date desc, s.created_at desc limit 300`);
  return rows.rows.map((r) => ({ id: r.id, invoiceNo: r.invoice_no, date: r.invoice_date, deliveryDate: r.delivery_date, customer: r.buyer?.name ?? "", mobile: r.buyer?.mobile ?? null, village: r.buyer?.village ?? null, totalPaise: Number(r.total_paise), paidPaise: Number(r.paid), duePaise: Number(r.due), cancelled: r.status === "CANCELLED", units: Number(r.units), firm: r.firm, by: r.by }));
}

/** One customer sale (its firm only), with the warranty of every unit and the payments. */
export async function getSale(id: string) {
  await connection();
  const me = await need(["sales.create", "money.sale_prices"]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [s] = await db.select().from(sales).where(and(eq(sales.id, id), eq(sales.kind, "RETAIL")));
  if (!s || !firmAllowed(me, s.firmId)) return null;
  const today = todayInIndia();
  const canPay = can(me, "payments.receive");
  const [[firm], lines, ws, recs, banks] = await Promise.all([
    db.select().from(firms).where(eq(firms.id, s.firmId)),
    db.select().from(saleLines).where(eq(saleLines.saleId, id)).orderBy(asc(saleLines.lineNo)),
    db.select({ w: warranties, serialNo: serialUnits.serialNo }).from(warranties).leftJoin(serialUnits, eq(serialUnits.id, warranties.unitId)).where(eq(warranties.saleId, id)),
    receiptsForSale(id),
    canPay || can(me, "corrections.manage") ? bankAccountOptions(s.firmId) : Promise.resolve([]),
  ]);
  const ewb = await ewbPanel(me, ewbSaleArgs(s, firm.stateCode));
  const einv = await einvPanel(me, s);
  const paid = recs.filter((r) => !r.reversed).reduce((a, r) => a + r.totalPaise, 0);
  const corr = await correctionsOf(me, s);
  return {
    id: s.id,
    invoiceNo: s.invoiceNo!,
    cancelled: s.status === "CANCELLED" ? { at: s.cancelledAt?.toISOString() ?? null, reason: s.cancelReason ?? "", by: s.cancelledByName } : null,
    corrections: corr,
    invoiceDate: s.invoiceDate,
    firm: { id: firm.id, shortName: firm.shortName, legalName: firm.legalName, gstin: firm.gstin, address: firm.address },
    customerId: s.customerId,
    buyer: s.buyer,
    intraState: s.intraState,
    totals: { taxable: s.taxablePaise, discount: s.discountPaise, cgst: s.cgstPaise, sgst: s.sgstPaise, igst: s.igstPaise, roundOff: s.roundOffPaise, total: s.totalPaise },
    delivery: { no: s.deliveryNo, date: s.deliveryDate, by: s.deliveredBy },
    soldBy: s.soldByEmployeeId ? ((await db.select({ name: employees.name }).from(employees).where(eq(employees.id, s.soldByEmployeeId)))[0]?.name ?? null) : null,
    lines: lines.map((l) => ({
      id: l.id,
      description: l.description,
      model: l.model,
      hsn: l.hsn,
      qty: l.qty,
      unit: l.unit,
      ratePaise: l.ratePaise,
      discountPaise: l.discountPaise,
      taxablePaise: l.taxablePaise,
      gstPct: l.gstPct,
      taxPaise: l.cgstPaise + l.sgstPaise + l.igstPaise,
      totalPaise: l.totalPaise,
      serials: l.serials,
      warranty: ws
        .filter((x) => x.w.saleLineId === l.id)
        .map((x) => ({ serialNo: x.serialNo, startDate: x.w.startDate, summary: productStatus(x.w.parts, today), parts: x.w.parts.map((p) => ({ ...p, status: partStatus(p, today) })) })),
    })),
    terms: s.termsLines?.length ? { name: s.termsName, lines: s.termsLines } : null,
    ewb,
    einv,
    receipts: recs,
    paidPaise: paid,
    leftPaise: corr.duePaise,
    canPay,
    canReverseReceipts: can(me, "corrections.manage") && !corr.todayLocked,
    bankOptions: banks,
    createdByName: s.createdByName,
    createdAt: s.createdAt.toISOString(),
  };
}
export type SaleDetail = NonNullable<Awaited<ReturnType<typeof getSale>>>;

/** The sale form: the firm on screen, its products with selling prices and Available units (no costs). */
export async function getSaleFormData() {
  await connection();
  const me = await need(["sales.create"]);
  const ctx = await getFirmContext();
  const firm = ctx.current;
  const items = await db
    .select({ id: invItems.id, name: invItems.name, model: invItems.model, unit: invUnits.name, hasSerials: invItems.hasSerials, gstPct: invItems.gstPct, sell: invItems.sellingPricePaise, qty: invStock.qtyOnHand })
    .from(invItems)
    .innerJoin(invUnits, eq(invUnits.id, invItems.unitId))
    .leftJoin(invStock, and(eq(invStock.itemId, invItems.id), eq(invStock.firmId, firm?.id ?? "00000000-0000-0000-0000-000000000000")))
    .where(eq(invItems.isActive, true))
    .orderBy(asc(invItems.name));
  const units = firm ? await db.select({ serialNo: serialUnits.serialNo, itemId: serialUnits.itemId }).from(serialUnits).where(and(eq(serialUnits.firmId, firm.id), eq(serialUnits.status, "AVAILABLE"))).orderBy(asc(serialUnits.serialNo)) : [];
  // "Sold by": the firm's working employees (names only), the signed-in person's own record first choice.
  const sellers = firm ? await db.select({ id: employees.id, name: employees.name, userId: employees.userId }).from(employees).where(and(eq(employees.firmId, firm.id), eq(employees.isActive, true))).orderBy(asc(employees.name)) : [];
  return {
    sellers: sellers.map((s) => ({ id: s.id, name: s.name })),
    soldByDefault: sellers.find((s) => s.userId === me.id)?.id ?? null,
    terms: await termsForForm(me, firm?.id, "TAX_INVOICE"),
    /** Payment rows on Save and deliver: only for people who may receive payments. */
    canReceive: can(me, "payments.receive"),
    bankOptions: firm && can(me, "payments.receive") ? await bankAccountOptions(firm.id) : [],
    firm: firm ? { id: firm.id, shortName: firm.shortName, stateCode: firm.stateCode } : null,
    items: items.map((i) => ({ id: i.id, name: i.name, model: i.model, unit: i.unit, hasSerials: i.hasSerials, gstPct: i.gstPct, sellingPricePaise: i.sell, available: i.qty ?? "0", units: units.filter((u) => u.itemId === i.id).map((u) => u.serialNo) })),
  };
}

export interface InvoiceView {
  title: "TAX INVOICE" | "CREDIT NOTE" | "DEBIT NOTE";
  /** Credit and debit notes: the bill they correct and why. */
  against?: { invoiceNo: string; invoiceDate: string; reason: string } | null;
  kind: "RETAIL" | "INTERFIRM";
  invoiceNo: string;
  invoiceDate: string;
  seller: { legalName: string; address: string; gstin: string | null; phone: string | null; email: string | null };
  buyer: { name: string; mobile?: string | null; village?: string | null; address?: string | null; gstin?: string | null };
  intraState: boolean;
  lines: { lineNo: number; description: string; model: string | null; hsn: string | null; qty: string; unit: string; ratePaise: number; discountPaise: number; taxablePaise: number; gstPct: string; cgstPaise: number; sgstPaise: number; igstPaise: number; totalPaise: number; serials: string[]; warranty: { part: string; months: number; covers: string; excludes: string; endDate: string }[] }[];
  totals: { taxable: number; discount: number; cgst: number; sgst: number; igst: number; roundOff: number; total: number };
  delivery: { no: string | null; date: string | null; vehicleNo?: string | null };
  /** The terms saved on this bill (numbered list on the PDF). */
  terms: { name: string | null; lines: string[] } | null;
  /** "1812 3456 7890" once the e-way bill number is entered (printed under the delivery details). */
  ewayBillNo: string | null;
  /** The e-invoice, once it has an IRN (the QR code only from the site's result file). */
  einvoice: { irn: string; ackNo: string | null; ackDate: string | null; qrDataUrl: string | null; sample: boolean } | null;
  /** The firm's "Print on invoice" bank account (full details: printed for the customer to pay into). */
  bank: { bankName: string; accountNo: string; ifsc: string; branch: string; upiId: string | null } | null;
}

/**
 * The GST tax invoice (customer or interfirm) exactly as saved: the original number and date, every
 * time. Needs sale prices; only firms the person may use.
 */
export async function getInvoiceView(id: string): Promise<InvoiceView | null> {
  await connection();
  const me = await need(["sales.create", "interfirm.bill", "money.sale_prices"]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [s] = await db.select().from(sales).where(eq(sales.id, id));
  if (!s || s.status !== "FINAL" || !s.invoiceNo) return null;
  const mayRetail = s.kind === "RETAIL" && firmAllowed(me, s.firmId) && (can(me, "sales.create") || can(me, "money.sale_prices"));
  const mayInterfirm = s.kind === "INTERFIRM" && (firmAllowed(me, s.firmId) || firmAllowed(me, s.buyerFirmId)) && (can(me, "interfirm.bill") || (can(me, "money.stock_costs") && !accountantView(me)));
  if (!mayRetail && !mayInterfirm) return null;
  const [[firm], lines, ws, bank, [ewb]] = await Promise.all([
    db.select().from(firms).where(eq(firms.id, s.firmId)),
    db.select().from(saleLines).where(eq(saleLines.saleId, id)).orderBy(asc(saleLines.lineNo)),
    db.select().from(warranties).where(eq(warranties.saleId, id)),
    invoiceBankAccount(s.firmId),
    db.select({ ewbNo: ewayBills.ewbNo, status: ewayBills.status }).from(ewayBills).where(eq(ewayBills.saleId, id)),
  ]);
  const [ei] = await db.select().from(einvoices).where(eq(einvoices.saleId, id));
  return {
    title: "TAX INVOICE",
    kind: s.kind,
    invoiceNo: s.invoiceNo,
    invoiceDate: s.invoiceDate,
    seller: { legalName: firm.legalName, address: firm.address, gstin: firm.gstin, phone: firm.phone, email: firm.email },
    buyer: s.buyer ?? { name: "" },
    intraState: s.intraState,
    lines: lines.map((l) => ({ ...l, warranty: ws.find((w) => w.saleLineId === l.id)?.parts ?? [] })),
    totals: { taxable: s.taxablePaise, discount: s.discountPaise, cgst: s.cgstPaise, sgst: s.sgstPaise, igst: s.igstPaise, roundOff: s.roundOffPaise, total: s.totalPaise },
    delivery: { no: s.deliveryNo, date: s.deliveryDate ?? (s.dispatchedAt ? s.dispatchedAt.toISOString().slice(0, 10) : null), vehicleNo: s.vehicleNo },
    bank,
    terms: s.termsLines?.length ? { name: s.termsName, lines: s.termsLines } : null,
    ewayBillNo: ewb?.status === "MADE" && ewb.ewbNo ? formatEwbNo(ewb.ewbNo) : null,
    einvoice: ei?.status === "DONE" && ei.irn ? { irn: ei.irn, ackNo: ei.ackNo, ackDate: ei.ackDate, qrDataUrl: ei.signedQr ? await QRCode.toDataURL(ei.signedQr, { errorCorrectionLevel: "L", margin: 1, width: 300 }) : null, sample: ei.isSample } : null,
  };
}

// ---- Retail customers --------------------------------------------------------------------------

/**
 * Search by name, mobile, bill number or serial number. Shows mobile and village to tell
 * same-name people apart. Customers are shared by all firms.
 */
export async function searchRetailCustomers(q: string, limit = 50) {
  await connection();
  await need(["customers.view", "sales.create", "warranty.view"]);
  const t = q.trim();
  const digits = t.replace(/\D/g, "");
  const where = t
    ? sql`(c.company_name ilike ${`%${t}%`} or c.village ilike ${`%${t}%`} ${digits.length >= 4 ? sql`or c.mobile like ${`%${digits}%`}` : sql``}
        or exists (select 1 from sales s where s.customer_id = c.id and s.invoice_no ilike ${`%${t}%`})
        or exists (select 1 from sales s join sale_lines l on l.sale_id = s.id where s.customer_id = c.id and ${t.toUpperCase()} = any(l.serials)))`
    : sql`true`;
  const rows = await db.execute<{ id: string; name: string; mobile: string | null; village: string | null; taluka: string | null; type: string | null; gstin: string | null; buys: string }>(sql`
    select c.id, c.company_name as name, c.mobile, c.village, c.taluka, c.customer_type as type, c.gstin,
      (select count(*) from sales s where s.customer_id = c.id and s.kind = 'RETAIL') as buys
    from customers c where c.deleted_at is null and ${where}
    order by c.company_name, c.village limit ${limit}`);
  return rows.rows.map((r) => ({ id: r.id, name: r.name, mobile: r.mobile, village: r.village, taluka: r.taluka, type: r.type, gstin: r.gstin, purchases: Number(r.buys) }));
}

/** A retail customer and their purchases, only in firms the person may use (the rest are counted, not shown). */
export async function getRetailCustomer(id: string) {
  await connection();
  const me = await need(["customers.view", "sales.create", "warranty.view"]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [c] = await db.select().from(customers).where(and(eq(customers.id, id), isNull(customers.deletedAt)));
  if (!c) return null;
  const all = await db
    .select({ id: sales.id, invoiceNo: sales.invoiceNo, date: sales.invoiceDate, firmId: sales.firmId, firm: firms.shortName, total: sales.totalPaise })
    .from(sales)
    .innerJoin(firms, eq(firms.id, sales.firmId))
    .where(and(eq(sales.customerId, id), eq(sales.kind, "RETAIL")))
    .orderBy(desc(sales.invoiceDate));
  const mine = all.filter((s) => firmAllowed(me, s.firmId));
  const lines = mine.length ? await db.select({ saleId: saleLines.saleId, description: saleLines.description, serials: saleLines.serials }).from(saleLines).where(inArray(saleLines.saleId, mine.map((s) => s.id))) : [];
  const money = can(me, "money.sale_prices");
  return {
    customer: { id: c.id, name: c.companyName, type: c.customerType, mobile: c.mobile ?? c.pocPhone, village: c.village, taluka: c.taluka, district: c.district, address: c.addressLine1, gstin: c.gstin, stateCode: c.stateCode, pincode: c.pincode },
    purchases: mine.map((s) => ({ ...s, total: money ? s.total : null, canOpen: can(me, "sales.create") || can(me, "money.sale_prices"), items: lines.filter((l) => l.saleId === s.id).map((l) => ({ description: l.description, serials: l.serials })) })),
    /** Purchases in other firms this person can't see ("Cross-branch purchases require explicit access"). */
    hiddenElsewhere: all.length - mine.length,
  };
}
export type RetailCustomerDetail = NonNullable<Awaited<ReturnType<typeof getRetailCustomer>>>;

/** "Make the sale": the customer and enquiry the sale form starts with (only ones this person may see). */
export async function getSaleStart(sp: { customer?: string; enquiry?: string; product?: string; subsidy?: string }) {
  await connection();
  const me = await need(["sales.create"]);
  const uuid = /^[0-9a-f-]{36}$/i;
  const [c] = sp.customer && uuid.test(sp.customer) ? await db.select().from(customers).where(and(eq(customers.id, sp.customer), isNull(customers.deletedAt))) : [];
  let enquiry: { id: string; leadNo: string } | null = null;
  if (sp.enquiry && uuid.test(sp.enquiry)) {
    const { mayOpenEnquiry } = await import("@/lib/enquiries-data");
    if (await mayOpenEnquiry(me, sp.enquiry)) {
      const [l] = await db.select({ id: leads.id, leadNo: leads.leadNo }).from(leads).where(eq(leads.id, sp.enquiry));
      enquiry = l ?? null;
    }
  }
  // "Make the sale" from an Approved subsidy case: its farmer and machine.
  let subsidy: { id: string; caseNo: string } | null = null;
  let cust = c;
  let productId = sp.product && uuid.test(sp.product) ? sp.product : null;
  if (sp.subsidy && uuid.test(sp.subsidy)) {
    const { mayOpenSubsidyCase } = await import("@/lib/subsidy-data");
    const sc = await mayOpenSubsidyCase(me, sp.subsidy);
    if (sc && sc.status === "APPROVED" && !sc.saleId) {
      subsidy = { id: sc.id, caseNo: sc.caseNo };
      productId = sc.itemId;
      [cust] = await db.select().from(customers).where(eq(customers.id, sc.customerId));
    }
  }
  return {
    customer: cust ? { id: cust.id, name: cust.companyName, village: cust.village, mobile: cust.mobile, gstin: cust.gstin } : null,
    productId,
    enquiry,
    subsidy,
  };
}
