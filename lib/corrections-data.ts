/**
 * Corrections for pages: what has been returned, cut, charged extra, refunded or kept on a bill, the
 * balance due after all of it, and what the signed-in person may still do (cancel, return, price
 * cut, extra charge). Shown on the original bill so every correction is visible where people look.
 */
import "server-only";
import { accountantView } from "@/lib/cost-view";
import Decimal from "decimal.js";
import QRCode from "qrcode";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { gstFiledUpTo, monthOfDate, saleDue } from "@/db/bill-due";
import { bookingEntries, einvoices, firms, invItems, refunds, saleLines, sales, saleUnits, serialUnits, shipmentReceipts, tradeNoteLines, tradeNotes, type Sale } from "@/db/schema";
import type { InvoiceView } from "@/lib/sales-data";
import { can } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import { ackAt, canCancelOnSite } from "@/lib/einvoice";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { need } from "@/lib/auth/guard";
import { monthLabel } from "@/lib/payroll";
import { todayInIndia } from "@/lib/tickets";

export const NOTE_KIND_LABEL: Record<string, string> = { RETURN: "Return", PRICE_CUT: "Price cut", EXTRA: "Extra charge" };

export async function correctionsOf(me: CurrentUser, s: Sale) {
  const interfirm = s.kind === "INTERFIRM";
  const [notes, noteLines, refs, kept, lines, units, [firm], [ei], got] = await Promise.all([
    db.select().from(tradeNotes).where(eq(tradeNotes.saleId, s.id)).orderBy(asc(tradeNotes.createdAt)),
    db.select({ noteId: tradeNoteLines.noteId, saleLineId: tradeNoteLines.saleLineId, qty: tradeNoteLines.qty, serials: tradeNoteLines.serials, taxable: tradeNoteLines.taxablePaise, description: tradeNoteLines.description }).from(tradeNoteLines).innerJoin(tradeNotes, eq(tradeNotes.id, tradeNoteLines.noteId)).where(eq(tradeNotes.saleId, s.id)),
    db.select().from(refunds).where(eq(refunds.saleId, s.id)).orderBy(asc(refunds.createdAt)),
    db.select().from(bookingEntries).where(and(eq(bookingEntries.saleId, s.id), inArray(bookingEntries.kind, ["KEPT_FROM_CANCEL", "KEPT_FROM_RETURN"]))),
    db.select().from(saleLines).where(eq(saleLines.saleId, s.id)).orderBy(asc(saleLines.lineNo)),
    db.select({ unitId: saleUnits.unitId, returned: saleUnits.returned, serialNo: serialUnits.serialNo, status: serialUnits.status, lineId: saleUnits.saleLineId }).from(saleUnits).innerJoin(serialUnits, eq(serialUnits.id, saleUnits.unitId)).where(eq(saleUnits.saleId, s.id)),
    db.select({ m: firms.gstFiledUpTo }).from(firms).where(eq(firms.id, s.firmId)),
    db.select().from(einvoices).where(eq(einvoices.saleId, s.id)),
    interfirm ? db.select({ saleLineId: shipmentReceipts.saleLineId, qty: shipmentReceipts.qty }).from(shipmentReceipts).where(eq(shipmentReceipts.saleId, s.id)) : Promise.resolve([]),
  ]);
  const duePaise = await saleDue(db, s.id);
  const received = Number((await db.execute<{ n: string }>(sql`select (coalesce((select sum(total_paise) from receipts where sale_id = ${s.id} and reversed_at is null), 0) + coalesce((select -sum(amount_paise) from booking_entries where sale_id = ${s.id} and kind = 'USED'), 0)) as n`)).rows[0].n);

  const today = todayInIndia();
  const locked = firm?.m ?? null;
  const billLocked = !!locked && monthOfDate(s.invoiceDate) <= locked;
  const todayLocked = !!locked && monthOfDate(today) <= locked;
  const cancelled = s.status === "CANCELLED";
  const mine = firmAllowed(me, s.firmId);
  const mayCorrect = mine && can(me, "corrections.manage");
  const mayReturn = mine && (can(me, "returns.create") || can(me, "corrections.manage"));

  // Cancel: open month, no notes yet, interfirm not dispatched, an IRN only within 24 hours.
  let cancelBlock: string | null = null;
  if (billLocked) cancelBlock = `GST is filed up to ${monthLabel(locked!)}, so this bill can't be cancelled. Use a return or price cut (credit note) instead.`;
  else if (notes.length) cancelBlock = "This bill already has a credit or debit note. Use another return or price cut instead.";
  else if (interfirm && s.dispatchedAt) cancelBlock = "Already dispatched. Use a return or price cut (credit note) instead.";
  else if (ei?.status === "DONE" && (!ei.ackDate || !canCancelOnSite(ackAt(ei.ackDate)))) cancelBlock = "The e-invoice is more than 24 hours old. Use a return or price cut (credit note) instead.";

  const lineRows = lines.map((l) => {
    const mineNotes = noteLines.filter((n) => n.saleLineId === l.id);
    const returnedQty = mineNotes.filter((n) => notes.find((x) => x.id === n.noteId)?.kind === "RETURN").reduce((a, n) => a.add(n.qty), new Decimal(0));
    const cutPaise = mineNotes.filter((n) => notes.find((x) => x.id === n.noteId)?.noteType === "CREDIT").reduce((a, n) => a + n.taxable, 0);
    const receivedQty = got.filter((g) => g.saleLineId === l.id).reduce((a, g) => a.add(g.qty), new Decimal(0));
    const canComeBack = new Decimal(l.qty).sub(returnedQty).sub(interfirm ? receivedQty : 0);
    const serialsBack = units.filter((u) => u.lineId === l.id && !u.returned && (interfirm ? u.status === "IN_TRANSIT" : u.status === "SOLD")).map((u) => u.serialNo);
    return {
      id: l.id,
      description: l.description,
      unit: l.unit,
      qty: Number(l.qty),
      hasSerials: l.serials.length > 0,
      returned: returnedQty.toNumber(),
      returnable: Math.max(0, canComeBack.toNumber()),
      serialsBack,
      cutLeftPaise: Math.max(0, l.taxablePaise - cutPaise),
      ratePaise: l.ratePaise,
      discountPaise: l.discountPaise,
      gstPct: l.gstPct,
    };
  });
  const open = !cancelled && !todayLocked;
  return {
    duePaise,
    receivedPaise: received,
    intraState: s.intraState,
    interfirm,
    locked: locked ? monthLabel(locked) : null,
    todayLocked,
    notes: notes.map((n) => ({
      id: n.id,
      noteNo: n.noteNo,
      noteDate: n.noteDate,
      type: n.noteType as "CREDIT" | "DEBIT",
      kind: n.kind,
      kindLabel: NOTE_KIND_LABEL[n.kind] ?? n.kind,
      reason: n.reason,
      totalPaise: n.totalPaise,
      money: n.money,
      fromTransit: n.fromTransit,
      by: n.createdByName,
      lines: noteLines.filter((l) => l.noteId === n.id).map((l) => ({ description: l.description, qty: Number(l.qty), serials: l.serials })),
    })),
    refunds: refs.map((r) => ({ id: r.id, refundNo: r.refundNo, date: r.refundedOn, totalPaise: r.totalPaise, reason: r.reason, by: r.createdByName })),
    keptPaise: kept.reduce((a, k) => a + k.amountPaise, 0),
    lines: lineRows,
    einvDone: ei?.status === "DONE",
    can: {
      cancel: open && mayCorrect && !cancelBlock,
      cancelBlock: open && mayCorrect ? cancelBlock : null,
      returnGoods: open && mayReturn && (!interfirm || !!s.dispatchedAt) && lineRows.some((l) => l.returnable > 0),
      priceCut: open && mayCorrect,
      extra: open && mayCorrect,
    },
    interfirmHint: interfirm && s.dispatchedAt ? "Goods the other firm already received go back with an interfirm sale the other way." : null,
  };
}
export type Corrections = Awaited<ReturnType<typeof correctionsOf>>;

/** Is a firm's month locked (for forms that pick a date)? */
export async function lockedMonth(firmId: string) {
  const m = await gstFiledUpTo(db, firmId);
  return m ? { month: m, label: monthLabel(m) } : null;
}

/** A credit or debit note as a printable view (same layout as the invoice). Same access as the bill's PDF. */
export async function getNoteView(noteId: string, me: CurrentUser): Promise<InvoiceView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(noteId)) return null;
  const [n] = await db.select().from(tradeNotes).where(eq(tradeNotes.id, noteId));
  if (!n) return null;
  const [s] = await db.select().from(sales).where(eq(sales.id, n.saleId));
  if (!s) return null;
  const mayRetail = s.kind === "RETAIL" && firmAllowed(me, s.firmId) && (can(me, "sales.create") || can(me, "money.sale_prices"));
  const mayInterfirm = s.kind === "INTERFIRM" && (firmAllowed(me, s.firmId) || firmAllowed(me, s.buyerFirmId)) && (can(me, "interfirm.bill") || (can(me, "money.stock_costs") && !accountantView(me)));
  if (!mayRetail && !mayInterfirm) return null;
  const [[firm], lines, [ei]] = await Promise.all([
    db.select().from(firms).where(eq(firms.id, n.firmId)),
    db.select().from(tradeNoteLines).where(eq(tradeNoteLines.noteId, n.id)).orderBy(asc(tradeNoteLines.lineNo)),
    db.select().from(einvoices).where(eq(einvoices.noteId, n.id)),
  ]);
  return {
    title: n.noteType === "DEBIT" ? "DEBIT NOTE" : "CREDIT NOTE",
    against: { invoiceNo: s.invoiceNo ?? "", invoiceDate: s.invoiceDate, reason: n.reason },
    kind: s.kind as "RETAIL" | "INTERFIRM",
    invoiceNo: n.noteNo,
    invoiceDate: n.noteDate,
    seller: { legalName: firm.legalName, address: firm.address, gstin: firm.gstin, phone: firm.phone, email: firm.email },
    buyer: s.buyer ?? { name: "" },
    intraState: n.intraState,
    lines: lines.map((l) => ({ ...l, warranty: [] })),
    totals: { taxable: n.taxablePaise, discount: lines.reduce((a, l) => a + l.discountPaise, 0), cgst: n.cgstPaise, sgst: n.sgstPaise, igst: n.igstPaise, roundOff: n.roundOffPaise, total: n.totalPaise },
    delivery: { no: null, date: null },
    bank: null,
    terms: n.termsLines?.length ? { name: null, lines: n.termsLines } : null,
    ewayBillNo: null,
    einvoice: ei?.status === "DONE" && ei.irn ? { irn: ei.irn, ackNo: ei.ackNo, ackDate: ei.ackDate, qrDataUrl: ei.signedQr ? await QRCode.toDataURL(ei.signedQr, { errorCorrectionLevel: "L", margin: 1, width: 300 }) : null, sample: ei.isSample } : null,
  };
}

/** The Stock correction form: the firm's products, and its Available and Lost units (corrections.manage). */
export async function stockCorrectionForm(firmIdWanted?: string | null) {
  const me = await need(["corrections.manage"]);
  const ctx = await getFirmContext();
  const firm = ctx.firms.find((f) => f.id === firmIdWanted && firmAllowed(me, f.id)) ?? ctx.current ?? ctx.firms[0] ?? null;
  if (!firm) return null;
  const [items, units] = await Promise.all([
    db.select({ id: invItems.id, name: invItems.name, hasSerials: invItems.hasSerials }).from(invItems).where(eq(invItems.isActive, true)).orderBy(asc(invItems.name)),
    db.select({ serialNo: serialUnits.serialNo, itemId: serialUnits.itemId, status: serialUnits.status }).from(serialUnits).where(and(eq(serialUnits.firmId, firm.id), inArray(serialUnits.status, ["AVAILABLE", "LOST"]))).orderBy(asc(serialUnits.serialNo)),
  ]);
  return { firm: { id: firm.id, shortName: firm.shortName }, firms: ctx.firms.map((f) => ({ id: f.id, shortName: f.shortName })), items, units: units.map((u) => ({ ...u, lost: u.status === "LOST" })) };
}

/** CA exports page: the firms in scope, and "GST filed up to" for those who set it (gst_lock.manage). */
export async function caExportPage() {
  const me = await need(["ca.export"]);
  const ctx = await getFirmContext();
  const canLock = can(me, "gst_lock.manage");
  const rows = canLock ? await db.select({ id: firms.id, shortName: firms.shortName, month: firms.gstFiledUpTo }).from(firms).where(inArray(firms.id, ctx.inView.length ? ctx.inView : ["00000000-0000-0000-0000-000000000000"])) : [];
  return { firms: ctx.firms.map((f) => ({ id: f.id, shortName: f.shortName })), current: ctx.current?.id ?? "all", locks: rows, canUnlock: can(me, "gst_lock.unlock") };
}
