/**
 * Serial units for pages: the unit page (/u/<serial>) with its timeline, and purchases. Purchase
 * rates, supplier names and supplier invoices are removed here, on the server, for people who may
 * not see them: they never reach the browser.
 */
import "server-only";
import { accountantView, costMarkup, markUpPaise } from "@/lib/cost-view";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { customers, firms, invItems, invSuppliers, purchaseLines, purchases, sales, serialUnits, serviceVisitAttempts, serviceVisits, unitEvents, warranties } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { need } from "@/lib/auth/guard";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { inFirms } from "@/lib/inventory/firm-view";
import { normalizeSerial } from "@/lib/serials";
import { isOutcome } from "@/lib/service";

/** Who may open a unit page (any role that works with units). */
export const UNIT_VIEWERS = ["inventory.view", "warranty.view", "sales.create", "stock.receive", "interfirm.bill"] as const;

export function restrictedView(me: Parameters<typeof can>[0]) {
  return { supplier: can(me, "suppliers.view"), cost: can(me, "money.stock_costs") };
}

/**
 * Removes what this person may not see from a timeline entry's restricted details. In the
 * Accountant's login (pct), the purchase rate is at the Owner's % and interfirm rates are left out.
 */
export function cleanRestricted(r: Record<string, string | number | null> | null, v: { supplier: boolean; cost: boolean }, accountant?: { pct: number | null; kind: string }) {
  if (!r) return null;
  const out: Record<string, string | number | null> = {};
  for (const [k, x] of Object.entries(r)) {
    if ((k === "supplier" || k === "supplierInvoice" || k === "purchaseNo") && !v.supplier) continue;
    if ((k === "ratePaise" || k === "costPaise" || k === "valuePaise") && !v.cost) continue;
    if (accountant && (k === "ratePaise" || k === "costPaise" || k === "valuePaise")) {
      if (accountant.kind.startsWith("INTERFIRM") || accountant.pct == null) continue;
      out[k] = typeof x === "number" ? markUpPaise(x, accountant.pct) : null;
      continue;
    }
    out[k] = x;
  }
  return Object.keys(out).length ? out : null;
}

export type UnitStatusLabel = { tone: "green" | "amber" | "blue" | "slate"; text: string };

/** One unit by serial number (there can be one per product), with its timeline and what the person may do. */
export async function getUnitPage(serialParam: string) {
  await connection();
  const me = await need([...UNIT_VIEWERS]);
  const serial = normalizeSerial(decodeURIComponent(serialParam));
  const ctx = await getFirmContext();
  const v = restrictedView(me);
  const acc = accountantView(me);
  const pct = await costMarkup(me);
  const unitCost = (p: number | null) => (!v.cost ? null : acc ? (pct == null ? p : markUpPaise(p, pct)) : p);
  const rows = await db
    .select({ u: serialUnits, itemName: invItems.name, model: invItems.model, firm: firms.shortName })
    .from(serialUnits)
    .innerJoin(invItems, eq(invItems.id, serialUnits.itemId))
    .innerJoin(firms, eq(firms.id, serialUnits.firmId))
    .where(eq(serialUnits.serialNo, serial));
  if (!rows.length) return { serial, units: [] };
  const ids = rows.map((r) => r.u.id);
  const [events, toFirms, saleRows, warrantyRows] = await Promise.all([
    db.select().from(unitEvents).where(inArray(unitEvents.unitId, ids)).orderBy(asc(unitEvents.at), asc(unitEvents.id)),
    db.select({ id: firms.id, n: firms.shortName }).from(firms),
    db
      .select({ id: sales.id, invoiceNo: sales.invoiceNo, kind: sales.kind, customer: customers.companyName, firmId: sales.firmId, deliveryDate: sales.deliveryDate })
      .from(sales)
      .leftJoin(customers, eq(customers.id, sales.customerId))
      .where(inArray(sales.id, rows.map((r) => r.u.saleId).filter((x): x is string => !!x))),
    db.select({ unitId: warranties.unitId }).from(warranties).where(inArray(warranties.unitId, ids)),
  ]);
  const firmName = new Map(toFirms.map((f) => [f.id, f.n]));
  const mine = (firmId: string | null) => !!firmId && ctx.firms.some((f) => f.id === firmId);
  // Service visit results: what happened and the work tiles for everyone who sees the history; the
  // photo, voice note and visit link only for service managers of that firm.
  const attemptIds = events.filter((e) => e.refType === "service_attempt" && e.refId).map((e) => e.refId!);
  const attempts = attemptIds.length
    ? await db
        .select({ a: serviceVisitAttempts, firmId: serviceVisits.firmId })
        .from(serviceVisitAttempts)
        .innerJoin(serviceVisits, eq(serviceVisits.id, serviceVisitAttempts.visitId))
        .where(inArray(serviceVisitAttempts.id, attemptIds))
    : [];
  const visitOf = (attemptId: string | null) => {
    const r = attemptId ? attempts.find((x) => x.a.id === attemptId) : undefined;
    if (!r || !isOutcome(r.a.outcome)) return null;
    const files = can(me, "service.manage") && firmAllowed(me, r.firmId);
    return { visitId: files ? r.a.visitId : null, outcome: r.a.outcome, workTiles: r.a.workTiles, photoFileId: files ? r.a.photoFileId : null, voiceFileId: files ? r.a.voiceFileId : null };
  };
  return {
    serial,
    units: rows.map(({ u, itemName, model, firm }) => {
      const sale = saleRows.find((s) => s.id === u.saleId);
      const status: UnitStatusLabel =
        u.status === "AVAILABLE"
          ? { tone: "green", text: "Available" }
          : u.status === "RESERVED"
            ? { tone: "amber", text: `Reserved for ${firmName.get(u.toFirmId ?? "") ?? "another firm"}` }
            : u.status === "IN_TRANSIT"
              ? { tone: "blue", text: `In transit to ${firmName.get(u.toFirmId ?? "") ?? "another firm"}` }
              : { tone: "slate", text: `Sold to ${sale?.customer ?? "a customer"}` };
      return {
        id: u.id,
        itemId: u.itemId,
        itemName,
        model,
        serialNo: u.serialNo,
        firmId: u.firmId,
        firm,
        status: u.status,
        statusLabel: status,
        toFirmId: u.toFirmId,
        /** Restricted: purchase rate. */
        costPaise: unitCost(u.costPaise),
        purchaseId: v.supplier ? u.purchaseId : null,
        sale: sale && firmAllowed(me, sale.firmId) ? { id: sale.id, invoiceNo: sale.invoiceNo, kind: sale.kind } : null,
        hasWarranty: warrantyRows.some((w) => w.unitId === u.id),
        actions: {
          receive: u.status === "IN_TRANSIT" && mine(u.toFirmId) && can(me, "stock.receive"),
          sell: u.status === "AVAILABLE" && mine(u.firmId) && can(me, "sales.create"),
          interfirm: u.status === "AVAILABLE" && mine(u.firmId) && can(me, "interfirm.bill"),
          label: mine(u.firmId) && can(me, "inventory.view"),
          warranty: can(me, "warranty.view"),
        },
        timeline: events
          .filter((e) => e.unitId === u.id)
          .map((e) => ({
            id: e.id,
            kind: e.kind,
            at: e.at.toISOString(),
            firm: e.firmId ? (firmName.get(e.firmId) ?? null) : null,
            summary: e.summary,
            // The purchase record's number and link are for people who may see purchases.
            refNo: e.refType === "purchase" && !v.supplier ? null : e.refNo,
            refType: e.refType,
            refId: e.refType === "purchase" && !v.supplier ? null : e.refId,
            restricted: cleanRestricted(e.restricted, v, acc ? { pct, kind: e.kind } : undefined),
            byName: e.byName,
            visit: e.refType === "service_attempt" ? visitOf(e.refId) : null,
          })),
      };
    }),
  };
}
export type UnitPage = Awaited<ReturnType<typeof getUnitPage>>;
export type UnitView = UnitPage["units"][number];

/** Supplier purchases of the firms on screen, newest first. */
export async function listPurchases() {
  await connection();
  const me = await need(["suppliers.view"]);
  const ctx = await getFirmContext();
  const v = restrictedView(me);
  const rows = await db.execute<{ id: string; purchase_no: string; purchase_date: string; supplier: string | null; seller_firm: string | null; supplier_invoice_no: string | null; total_paise: string; firm: string; units: string; lines: string; source_sale_id: string | null }>(sql`
    select p.id, p.purchase_no, p.purchase_date::text, s.name as supplier, sf.short_name as seller_firm, p.supplier_invoice_no, p.total_paise, f.short_name as firm,
      (select coalesce(sum(cardinality(l.serials)), 0) from purchase_lines l where l.purchase_id = p.id) as units,
      (select count(*) from purchase_lines l where l.purchase_id = p.id) as lines, p.source_sale_id
    from purchases p join firms f on f.id = p.firm_id
    left join inv_suppliers s on s.id = p.supplier_id
    left join firms sf on sf.id = p.seller_firm_id
    where ${inFirms("p.firm_id", ctx.inView)}
    order by p.purchase_date desc, p.created_at desc limit 300`);
  return rows.rows.map((r) => ({
    id: r.id,
    purchaseNo: r.purchase_no,
    date: r.purchase_date,
    from: r.supplier ?? (r.seller_firm ? `${r.seller_firm} (interfirm)` : "—"),
    supplierInvoiceNo: r.supplier_invoice_no,
    totalPaise: v.cost ? Number(r.total_paise) : null,
    firm: r.firm,
    units: Number(r.units),
    lines: Number(r.lines),
    interfirm: !!r.source_sale_id,
  }));
}

/** One purchase with its lines and serial numbers (only in the person's firms). */
export async function getPurchase(id: string) {
  await connection();
  const me = await need(["suppliers.view"]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [p] = await db.select().from(purchases).where(eq(purchases.id, id));
  if (!p || !firmAllowed(me, p.firmId)) return null;
  const v = restrictedView(me);
  const [lines, [firm], sup, seller, source] = await Promise.all([
    db.select().from(purchaseLines).where(eq(purchaseLines.purchaseId, id)).orderBy(asc(purchaseLines.lineNo)),
    db.select().from(firms).where(eq(firms.id, p.firmId)),
    p.supplierId ? db.select().from(invSuppliers).where(eq(invSuppliers.id, p.supplierId)) : Promise.resolve([]),
    p.sellerFirmId ? db.select().from(firms).where(eq(firms.id, p.sellerFirmId)) : Promise.resolve([]),
    p.sourceSaleId ? db.select({ id: sales.id, invoiceNo: sales.invoiceNo, firmId: sales.firmId, invoiceDate: sales.invoiceDate }).from(sales).where(eq(sales.id, p.sourceSaleId)) : Promise.resolve([]),
  ]);
  const money = <T extends number | null>(x: T) => (v.cost ? x : null);
  return {
    id: p.id,
    purchaseNo: p.purchaseNo,
    date: p.purchaseDate,
    firm: { id: firm.id, shortName: firm.shortName, legalName: firm.legalName, gstin: firm.gstin, address: firm.address },
    supplier: sup[0] ? { name: sup[0].name, gstin: sup[0].gstin, phone: sup[0].phone } : null,
    sellerFirm: seller[0] ? { id: seller[0].id, shortName: seller[0].shortName, legalName: seller[0].legalName, gstin: seller[0].gstin } : null,
    source: source[0] ? { ...source[0], canOpen: firmAllowed(me, source[0].firmId) } : null,
    supplierInvoiceNo: p.supplierInvoiceNo,
    supplierInvoiceDate: p.supplierInvoiceDate,
    fileId: p.fileId,
    stockDocId: p.stockDocId,
    intraState: p.intraState,
    totals: { taxable: money(p.taxablePaise), discount: money(p.discountPaise), cgst: money(p.cgstPaise), sgst: money(p.sgstPaise), igst: money(p.igstPaise), roundOff: money(p.roundOffPaise), total: money(p.totalPaise) },
    lines: lines.map((l) => ({
      lineNo: l.lineNo,
      itemId: l.itemId,
      description: l.description,
      model: l.model,
      hsn: l.hsn,
      qty: l.qty,
      unit: l.unit,
      serials: l.serials,
      gstPct: l.gstPct,
      ratePaise: money(l.ratePaise),
      discountPaise: money(l.discountPaise),
      taxablePaise: money(l.taxablePaise),
      taxPaise: money(l.cgstPaise + l.sgstPaise + l.igstPaise),
      totalPaise: money(l.totalPaise),
    })),
    createdByName: p.createdByName,
  };
}
export type PurchaseDetail = NonNullable<Awaited<ReturnType<typeof getPurchase>>>;

/** What the supplier purchase form chooses from: suppliers and the products. */
export async function getPurchaseFormData() {
  await connection();
  await need(["purchases.manage"]);
  const ctx = await getFirmContext();
  const [sups, items] = await Promise.all([
    db.select({ id: invSuppliers.id, name: invSuppliers.name, gstin: invSuppliers.gstin }).from(invSuppliers).where(eq(invSuppliers.isActive, true)).orderBy(asc(invSuppliers.name)),
    db.execute<{ id: string; code: string; name: string; model: string | null; unit: string; has_serials: boolean; gst_pct: string | null; last_rate: string | null }>(sql`
      select i.id, i.code, i.name, i.model, u.name as unit, i.has_serials, i.gst_pct, i.last_purchase_rate as last_rate
      from inv_items i join inv_units u on u.id = i.unit_id where i.is_active order by i.name`),
  ]);
  return {
    firm: ctx.current ? { id: ctx.current.id, shortName: ctx.current.shortName, stateCode: ctx.current.stateCode } : null,
    suppliers: sups,
    items: items.rows.map((r) => ({ id: r.id, code: r.code, name: r.name, model: r.model, unit: r.unit, hasSerials: r.has_serials, gstPct: r.gst_pct, lastRatePaise: r.last_rate ? Math.round(Number(r.last_rate) * 100) : null })),
  };
}

/** Units for a label sheet: a purchase's units, or units by id (only the person's firms). */
export async function getUnitsForLabels(opts: { purchaseId?: string | null; unitIds?: string[] }) {
  await connection();
  const me = await need(["inventory.view"]);
  const where = opts.purchaseId ? eq(serialUnits.purchaseId, opts.purchaseId) : opts.unitIds?.length ? inArray(serialUnits.id, opts.unitIds) : sql`false`;
  const rows = await db
    .select({ id: serialUnits.id, serialNo: serialUnits.serialNo, firmId: serialUnits.firmId, itemName: invItems.name, model: invItems.model, firm: firms.shortName })
    .from(serialUnits)
    .innerJoin(invItems, eq(invItems.id, serialUnits.itemId))
    .innerJoin(firms, eq(firms.id, serialUnits.firmId))
    .where(and(where))
    .orderBy(asc(invItems.name), asc(serialUnits.serialNo));
  return rows.filter((r) => firmAllowed(me, r.firmId));
}

/** Serial units of the firms on screen, newest first (Stock > Serial numbers). */
export async function listUnits(filter: { status?: string; q?: string } = {}) {
  await connection();
  const me = await need(["inventory.view"]);
  const ctx = await getFirmContext();
  const v = restrictedView(me);
  const pct = await costMarkup(me);
  const q = (filter.q ?? "").trim().toUpperCase();
  const rows = await db
    .select({ u: serialUnits, itemName: invItems.name, model: invItems.model, firm: firms.shortName })
    .from(serialUnits)
    .innerJoin(invItems, eq(invItems.id, serialUnits.itemId))
    .innerJoin(firms, eq(firms.id, serialUnits.firmId))
    .where(
      and(
        sql`(${inFirms('"serial_units"."firm_id"', ctx.inView)} or ${inFirms('"serial_units"."to_firm_id"', ctx.inView)})`,
        filter.status && ["AVAILABLE", "RESERVED", "IN_TRANSIT", "SOLD"].includes(filter.status) ? eq(serialUnits.status, filter.status as "AVAILABLE") : undefined,
        q ? sql`(${serialUnits.serialNo} like ${`%${q}%`} or upper(${invItems.name}) like ${`%${q}%`})` : undefined,
      ),
    )
    .orderBy(desc(serialUnits.updatedAt))
    .limit(500);
  return rows.map(({ u, itemName, model, firm }) => ({ id: u.id, serialNo: u.serialNo, itemName, model, firm, status: u.status, toFirmId: u.toFirmId, costPaise: v.cost ? (pct == null ? u.costPaise : markUpPaise(u.costPaise, pct)) : null }));
}
