/**
 * Interfirm sales for pages: the list (sales to other firms, and incoming), one sale with its
 * linked purchase, the new-sale form, and the Receive stock screen (which shows no costs and no
 * vendor details).
 */
import "server-only";
import { accountantView } from "@/lib/cost-view";
import { termsForForm } from "@/lib/terms-data";
import { einvPanel } from "@/lib/einvoice-data";
import { correctionsOf } from "@/lib/corrections-data";
import { dueSql, paidSql } from "@/db/bill-due";
import { ewbPanel, ewbSaleArgs } from "@/lib/ewaybill-data";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { progress } from "@/db/interfirm-writer";
import { firms, invItems, invStock, invUnits, purchases, saleLines, sales, saleUnits, serialUnits, shipmentReceipts } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { need } from "@/lib/auth/guard";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { inFirms } from "@/lib/inventory/firm-view";

const firmName = async () => new Map((await db.select({ id: firms.id, n: firms.shortName }).from(firms)).map((f) => [f.id, f.n]));

/** Interfirm sales where the firms on screen sell or buy, newest first. */
export async function listInterfirm() {
  await connection();
  const me = await need(["interfirm.bill", "stock.receive", "suppliers.view"]);
  const ctx = await getFirmContext();
  const money = can(me, "interfirm.bill") || (can(me, "money.stock_costs") && !accountantView(me));
  const rows = await db.execute<{ id: string; invoice_no: string; invoice_date: string; firm_id: string; buyer_firm_id: string; total_paise: string; link_status: string | null; dispatched_at: string | null; sent: string; got: string; status: string; due: string; paid: string }>(sql`
    select s.id, s.invoice_no, s.invoice_date::text, s.firm_id, s.buyer_firm_id, s.total_paise, s.link_status, s.dispatched_at::text, s.status::text, ${dueSql("s")} as due, ${paidSql("s")} as paid,
      (select coalesce(sum(qty), 0) from sale_lines l where l.sale_id = s.id) as sent,
      (select coalesce(sum(qty), 0) from shipment_receipts r where r.sale_id = s.id) as got
    from sales s
    where s.kind = 'INTERFIRM' and s.status in ('FINAL', 'CANCELLED') and (${inFirms("s.firm_id", ctx.inView)} or ${inFirms("s.buyer_firm_id", ctx.inView)})
    order by s.invoice_date desc, s.created_at desc limit 300`);
  const names = await firmName();
  return rows.rows.map((r) => ({
    id: r.id,
    invoiceNo: r.invoice_no,
    date: r.invoice_date,
    seller: names.get(r.firm_id) ?? "",
    buyer: names.get(r.buyer_firm_id) ?? "",
    outgoing: ctx.inView.includes(r.firm_id),
    incoming: ctx.inView.includes(r.buyer_firm_id),
    totalPaise: money ? Number(r.total_paise) : null,
    linked: r.link_status === "OK",
    linkFailed: r.link_status === "FAILED",
    dispatched: !!r.dispatched_at,
    sent: Number(r.sent),
    got: Number(r.got),
    cancelled: r.status === "CANCELLED",
    pay: money ? payStatus(Number(r.due), Number(r.paid)) : null,
  }));
}
/** Paid, Part paid or Unpaid (from what is still due and what was received). */
export function payStatus(duePaise: number, paidPaise: number): "Paid" | "Part paid" | "Unpaid" {
  return duePaise <= 0 ? "Paid" : paidPaise > 0 ? "Part paid" : "Unpaid";
}
export type InterfirmRow = Awaited<ReturnType<typeof listInterfirm>>[number];

/** One interfirm sale (seller or buyer firm only), with its linked purchase. */
export async function getInterfirmSale(id: string) {
  await connection();
  const me = await need(["interfirm.bill", "suppliers.view"]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [s] = await db.select().from(sales).where(and(eq(sales.id, id), eq(sales.kind, "INTERFIRM")));
  if (!s || !(firmAllowed(me, s.firmId) || firmAllowed(me, s.buyerFirmId))) return null;
  const [lines, units, [seller], [buyer], linked, receipts, prog] = await Promise.all([
    db.select().from(saleLines).where(eq(saleLines.saleId, id)).orderBy(asc(saleLines.lineNo)),
    db.select({ unitId: saleUnits.unitId, lineId: saleUnits.saleLineId, serialNo: serialUnits.serialNo, status: serialUnits.status, firmId: serialUnits.firmId }).from(saleUnits).innerJoin(serialUnits, eq(serialUnits.id, saleUnits.unitId)).where(eq(saleUnits.saleId, id)).orderBy(asc(serialUnits.serialNo)),
    db.select().from(firms).where(eq(firms.id, s.firmId)),
    db.select().from(firms).where(eq(firms.id, s.buyerFirmId!)),
    s.linkedPurchaseId ? db.select({ id: purchases.id, purchaseNo: purchases.purchaseNo, totalPaise: purchases.totalPaise, firmId: purchases.firmId }).from(purchases).where(eq(purchases.id, s.linkedPurchaseId)) : Promise.resolve([]),
    db.select().from(shipmentReceipts).where(eq(shipmentReceipts.saleId, id)),
    progress(db, id),
  ]);
  const lp = linked[0];
  const ewb = await ewbPanel(me, ewbSaleArgs(s, seller.stateCode));
  const einv = await einvPanel(me, s);
  const corrections = await correctionsOf(me, s);
  return {
    id: s.id,
    invoiceNo: s.invoiceNo,
    cancelled: s.status === "CANCELLED" ? { reason: s.cancelReason ?? "", by: s.cancelledByName } : null,
    corrections,
    pay: s.status === "CANCELLED" ? null : { status: payStatus(corrections.duePaise, corrections.receivedPaise), duePaise: Math.max(0, corrections.duePaise), paidPaise: corrections.receivedPaise },
    invoiceDate: s.invoiceDate,
    seller: { id: seller.id, shortName: seller.shortName, legalName: seller.legalName, gstin: seller.gstin, address: seller.address },
    buyer: { id: buyer.id, shortName: buyer.shortName, legalName: buyer.legalName, gstin: buyer.gstin, address: buyer.address },
    intraState: s.intraState,
    totals: { taxable: s.taxablePaise, discount: s.discountPaise, cgst: s.cgstPaise, sgst: s.sgstPaise, igst: s.igstPaise, roundOff: s.roundOffPaise, total: s.totalPaise },
    link: {
      status: s.linkStatus as "OK" | "FAILED" | null,
      error: s.linkError,
      purchase: lp ? { id: lp.id, purchaseNo: lp.purchaseNo, totalPaise: lp.totalPaise, canOpen: can(me, "suppliers.view") && firmAllowed(me, lp.firmId), matches: lp.totalPaise === s.totalPaise } : null,
    },
    dispatch: s.dispatchedAt ? { at: s.dispatchedAt.toISOString(), vehicleNo: s.vehicleNo, driverName: s.driverName, deliveryNo: s.deliveryNo } : null,
    canAct: firmAllowed(me, s.firmId) && can(me, "interfirm.bill"),
    canReceive: firmAllowed(me, s.buyerFirmId) && can(me, "stock.receive"),
    progress: prog,
    lines: lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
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
      received: receipts.filter((r) => r.saleLineId === l.id).reduce((a, r) => a + Number(r.qty), 0),
      units: units.filter((u) => u.lineId === l.id).map((u) => ({ serialNo: u.serialNo, status: u.status, received: receipts.some((r) => r.unitId === u.unitId) })),
    })),
    terms: s.termsLines?.length ? { name: s.termsName, lines: s.termsLines } : null,
    ewb,
    einv,
    note: s.note,
    createdByName: s.createdByName,
  };
}
export type InterfirmDetail = NonNullable<Awaited<ReturnType<typeof getInterfirmSale>>>;

/** The new interfirm sale form: the seller (firm on screen), the other firms, and products with what's Available. */
export async function getInterfirmFormData() {
  await connection();
  const me = await need(["interfirm.bill"]);
  const ctx = await getFirmContext();
  const seller = ctx.current;
  const all = await db.select({ id: firms.id, shortName: firms.shortName, stateCode: firms.stateCode, isActive: firms.isActive }).from(firms).orderBy(asc(firms.sortOrder));
  const items = await db
    .select({ id: invItems.id, name: invItems.name, model: invItems.model, unit: invUnits.name, hasSerials: invItems.hasSerials, gstPct: invItems.gstPct, sell: invItems.sellingPricePaise, qty: invStock.qtyOnHand })
    .from(invItems)
    .innerJoin(invUnits, eq(invUnits.id, invItems.unitId))
    .leftJoin(invStock, and(eq(invStock.itemId, invItems.id), eq(invStock.firmId, seller?.id ?? "00000000-0000-0000-0000-000000000000")))
    .where(eq(invItems.isActive, true))
    .orderBy(asc(invItems.name));
  const units = seller
    ? await db.select({ id: serialUnits.id, serialNo: serialUnits.serialNo, itemId: serialUnits.itemId }).from(serialUnits).where(and(eq(serialUnits.firmId, seller.id), eq(serialUnits.status, "AVAILABLE"))).orderBy(asc(serialUnits.serialNo))
    : [];
  return {
    terms: await termsForForm(me, seller?.id, "INTERFIRM_INVOICE"),
    seller: seller ? { id: seller.id, shortName: seller.shortName, stateCode: seller.stateCode } : null,
    buyers: all.filter((f) => f.isActive && f.id !== seller?.id),
    items: items.map((i) => ({ id: i.id, name: i.name, model: i.model, unit: i.unit, hasSerials: i.hasSerials, gstPct: i.gstPct, available: i.qty ?? "0", units: units.filter((u) => u.itemId === i.id).map((u) => u.serialNo) })),
  };
}

/** Receive stock: shipments dispatched to the firms on screen that still have something In transit. */
export async function listIncomingShipments() {
  await connection();
  await need(["stock.receive"]);
  const ctx = await getFirmContext();
  const rows = await db.execute<{ id: string; invoice_no: string; invoice_date: string; firm_id: string; buyer_firm_id: string; delivery_no: string | null; vehicle_no: string | null; dispatched_at: string; sent: string; got: string }>(sql`
    select s.id, s.invoice_no, s.invoice_date::text, s.firm_id, s.buyer_firm_id, s.delivery_no, s.vehicle_no, s.dispatched_at::text,
      (select coalesce(sum(qty), 0) from sale_lines l where l.sale_id = s.id) as sent,
      (select coalesce(sum(qty), 0) from shipment_receipts r where r.sale_id = s.id) as got
    from sales s
    where s.kind = 'INTERFIRM' and s.dispatched_at is not null and ${inFirms("s.buyer_firm_id", ctx.inView)}
    order by s.dispatched_at desc limit 200`);
  const names = await firmName();
  return rows.rows.map((r) => ({ id: r.id, invoiceNo: r.invoice_no, date: r.invoice_date, from: names.get(r.firm_id) ?? "", to: names.get(r.buyer_firm_id) ?? "", deliveryNo: r.delivery_no, vehicleNo: r.vehicle_no, sent: Number(r.sent), got: Number(r.got), complete: Number(r.got) >= Number(r.sent) }));
}

/** One shipment for the Receive stock screen: no rates, no values, no vendor details. */
export async function getShipmentForReceive(id: string) {
  await connection();
  const me = await need(["stock.receive"]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [s] = await db.select().from(sales).where(and(eq(sales.id, id), eq(sales.kind, "INTERFIRM")));
  if (!s || !s.dispatchedAt || !firmAllowed(me, s.buyerFirmId)) return null;
  const [lines, units, receipts, names] = await Promise.all([
    db.select().from(saleLines).where(eq(saleLines.saleId, id)).orderBy(asc(saleLines.lineNo)),
    db.select({ unitId: saleUnits.unitId, lineId: saleUnits.saleLineId, serialNo: serialUnits.serialNo }).from(saleUnits).innerJoin(serialUnits, eq(serialUnits.id, saleUnits.unitId)).where(eq(saleUnits.saleId, id)).orderBy(asc(serialUnits.serialNo)),
    db.select().from(shipmentReceipts).where(eq(shipmentReceipts.saleId, id)),
    firmName(),
  ]);
  return {
    id: s.id,
    invoiceNo: s.invoiceNo,
    from: names.get(s.firmId) ?? "",
    to: names.get(s.buyerFirmId!) ?? "",
    buyerFirmId: s.buyerFirmId!,
    deliveryNo: s.deliveryNo,
    vehicleNo: s.vehicleNo,
    driverName: s.driverName,
    dispatchedAt: s.dispatchedAt.toISOString(),
    lines: lines.map((l) => ({
      id: l.id,
      description: l.description,
      model: l.model,
      qty: Number(l.qty),
      unit: l.unit,
      hasSerials: l.serials.length > 0,
      received: receipts.filter((r) => r.saleLineId === l.id).reduce((a, r) => a + Number(r.qty), 0),
      units: units
        .filter((u) => u.lineId === l.id)
        .map((u) => {
          const r = receipts.find((x) => x.unitId === u.unitId);
          return { serialNo: u.serialNo, receivedAt: r?.receivedAt.toISOString() ?? null, receivedBy: r?.receivedByName ?? null };
        }),
    })),
  };
}
export type ShipmentForReceive = NonNullable<Awaited<ReturnType<typeof getShipmentForReceive>>>;

/** The shipment a unit is on, In transit to the firms on screen (for "Receive" from the unit page or a scan). */
export async function shipmentForSerial(serial: string) {
  await connection();
  await need(["stock.receive"]);
  const ctx = await getFirmContext();
  const [u] = await db
    .select({ saleId: serialUnits.saleId, toFirmId: serialUnits.toFirmId, status: serialUnits.status })
    .from(serialUnits)
    .where(and(eq(serialUnits.serialNo, serial.toUpperCase()), inArray(serialUnits.status, ["IN_TRANSIT"])));
  return u && u.toFirmId && ctx.inView.includes(u.toFirmId) ? u.saleId : null;
}
