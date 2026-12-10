/**
 * Corrections, returns and credit notes. Saved records are never edited: every correction is a new
 * record that points to the original, with a reason, who and when.
 *
 * - Cancel bill (a mistake, in an open month): units back to Available, stock back, warranty ended,
 *   points taken back, money refunded or kept as a booking amount. Interfirm: only before dispatch,
 *   and the linked purchase in the buying firm is cancelled too.
 * - Return or price cut (credit note) and Extra charge (debit note), against one bill.
 * - Interfirm credit note for units still in transit: back from the buyer's In transit to the
 *   seller's Available, both firms in one transaction.
 * - Stock correction (units Lost or Found, quantity up or down), Return to supplier, Reverse receipt,
 *   Reverse expense, salary or advance.
 * Each runs in one transaction, locks what it changes, and saves once per request key.
 * Free of Next.js imports so scripts and tests can use it.
 */
import Decimal from "decimal.js";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { formatDate } from "../lib/format";
import { linesTotal, type PaymentLine } from "../lib/payment-modes";
import { ADVANCE, SALARY } from "../lib/payroll";
import { POINTS_PAYOUT } from "../lib/incentives";
import { financialYear, formatINRShort } from "../lib/pricing";
import { todayInIndia } from "../lib/tickets";
import { tradeTotals } from "../lib/trade/calc";
import { assertOpenMonth, saleDue } from "./bill-due";
import type { DB, Tx } from "./client";
import { cancelEinvOnSite } from "./einvoice-writer";
import { nextInvSeq } from "./inv-master-writer";
import { once } from "./request-key";
import { UserFacingError } from "./quote-writer";
import { checkPaymentLines } from "./receipt-writer";
import {
  bookingEntries,
  customers,
  einvoices,
  expenses,
  firms,
  incentives,
  invAdjustReasons,
  invMovements,
  pointPayouts,
  purchaseLines,
  purchases,
  receipts,
  refunds,
  saleLines,
  sales,
  saleUnits,
  serialUnits,
  shipmentReceipts,
  supplierReturns,
  tradeNoteLines,
  tradeNotes,
  warranties,
  type Firm,
  type Sale,
} from "./schema";
import { adjustStock, removeTransitFor, reverseDocument, stockIn, stockOut } from "./stock-writer";
import { addUnitEvents, lockUnits } from "./unit-writer";

type Conn = DB | Tx;
export interface CorrBy {
  userId?: string | null;
  name?: string | null;
}
export type MoneyChoice = "REFUND" | "BOOKING";
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const D = (v: Decimal.Value) => new Decimal(v);

function cleanReason(v: string | null | undefined, what = "the reason") {
  const r = (v ?? "").trim().replace(/\s+/g, " ");
  if (r.length < 3) throw new UserFacingError(`Please write ${what}.`);
  return r.slice(0, 300);
}

/**
 * Short numbers for notes, refunds and supplier returns: "B2/CN/26-27/0001" (16 characters, the
 * e-invoice site's limit). Each firm and series restarts every financial year.
 */
export type NoteSeries = "CN" | "DB" | "RF" | "SR";
export async function nextNoteNumber(tx: Conn, firm: Pick<Firm, "code">, series: NoteSeries, date: string) {
  const fy = financialYear(new Date(`${date}T00:00:00`));
  const seq = await nextInvSeq(tx, `${firm.code}:${series}:${fy}`);
  return `${firm.code}/${series}/${fy.slice(2, 4)}-${fy.slice(-2)}/${String(seq).padStart(4, "0")}`;
}

async function lockBill(tx: Tx, saleId: string): Promise<Sale> {
  const [s] = await tx.select().from(sales).where(eq(sales.id, saleId)).for("update");
  if (!s || !s.invoiceNo) throw new UserFacingError("This bill could not be found.");
  if (s.status === "CANCELLED") throw new UserFacingError(`${s.invoiceNo} was cancelled${s.cancelReason ? `: ${s.cancelReason}` : ""}.`);
  if (s.status !== "FINAL") throw new UserFacingError("Finalise the bill first.");
  return s;
}
const firmOf = async (tx: Conn, id: string) => (await tx.select().from(firms).where(eq(firms.id, id)))[0];

/** Money paid back with payment rows (the total must match). */
async function refund(tx: Tx, v: { firm: Firm; customerId: string | null; saleId: string; noteId?: string | null; amountPaise: number; lines: PaymentLine[] | null | undefined; reason: string; date: string; by?: CorrBy }) {
  if (!v.lines?.length) throw new UserFacingError(`Please enter how the ${formatINRShort(v.amountPaise)} was paid back.`);
  const lines = await checkPaymentLines(tx, v.firm.id, v.lines);
  if (linesTotal(lines) !== v.amountPaise) throw new UserFacingError(`The refund rows add up to ${formatINRShort(linesTotal(lines))}; the refund is ${formatINRShort(v.amountPaise)}.`);
  const refundNo = await nextNoteNumber(tx, v.firm, "RF", v.date);
  const [r] = await tx
    .insert(refunds)
    .values({ firmId: v.firm.id, refundNo, refundedOn: v.date, customerId: v.customerId, saleId: v.saleId, noteId: v.noteId ?? null, totalPaise: v.amountPaise, reason: v.reason, lines, createdByName: v.by?.name ?? null })
    .returning();
  return r;
}

/** Points earned on a bill (Sold by) taken back: all of them, or the returned share of each line. */
async function takeBackPoints(tx: Tx, saleId: string, reason: string, date: string, share?: Map<number, Decimal>, by?: CorrBy) {
  const rows = await tx.select().from(incentives).where(and(eq(incentives.saleId, saleId), inArray(incentives.kind, ["SALE", "TAKEN_BACK"])));
  const lines = await tx.select({ id: saleLines.id, qty: saleLines.qty }).from(saleLines).where(eq(saleLines.saleId, saleId));
  const out: (typeof incentives.$inferInsert)[] = [];
  const byLine = new Map<string, { firmId: string; employeeId: string; lineId: number | null; earned: number; back: number }>();
  for (const r of rows) {
    const k = `${r.employeeId}:${r.saleLineId ?? ""}`;
    const e = byLine.get(k) ?? { firmId: r.firmId, employeeId: r.employeeId, lineId: r.saleLineId, earned: 0, back: 0 };
    if (r.kind === "SALE") e.earned += r.points;
    else e.back += -r.points;
    byLine.set(k, e);
  }
  for (const e of byLine.values()) {
    const left = e.earned - e.back;
    if (left <= 0) continue;
    let points = left;
    if (share) {
      const q = e.lineId != null ? share.get(e.lineId) : undefined;
      const lineQty = lines.find((l) => l.id === e.lineId)?.qty;
      if (!q || !lineQty) continue;
      points = Math.min(left, D(e.earned).times(q).div(lineQty).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber());
    }
    if (points > 0) out.push({ firmId: e.firmId, employeeId: e.employeeId, kind: "TAKEN_BACK", points: -points, earnedOn: date, reason, saleId, saleLineId: e.lineId, createdByName: by?.name ?? null });
  }
  if (out.length) await tx.insert(incentives).values(out);
  return out.reduce((a, r) => a - (r.points ?? 0), 0);
}

/** Ends the saved warranty of these units (or every warranty on the bill) with a reason. */
async function endWarranties(tx: Tx, saleId: string, unitIds: string[] | null, reason: string, date: string) {
  await tx
    .update(warranties)
    .set({ endedOn: date, endReason: reason })
    .where(and(eq(warranties.saleId, saleId), sql`${warranties.endedOn} is null`, unitIds ? inArray(warranties.unitId, unitIds.length ? unitIds : ["00000000-0000-0000-0000-000000000000"]) : undefined));
}

/** The rate each item went out at on a stock record (so returned stock comes back at the same value). */
async function outCosts(tx: Tx, docId: string | null) {
  const m = new Map<string, string>();
  if (!docId) return m;
  for (const r of await tx.select({ itemId: invMovements.itemId, unitCost: invMovements.unitCost }).from(invMovements).where(eq(invMovements.documentId, docId))) m.set(r.itemId, r.unitCost ?? "0");
  return m;
}

// ---- Cancel bill ----------------------------------------------------------------------------------

export interface CancelBillInput {
  reason: string;
  /** What happens to money already received on the bill. */
  money?: MoneyChoice | null;
  refundLines?: PaymentLine[] | null;
  /** The bill has an IRN: "I cancelled it on the e-invoice site" (within 24 hours of the IRN). */
  einvCancelledOnSite?: boolean;
}

/** Cancel bill: a customer sale or an interfirm invoice that was a mistake. The bill stays, marked Cancelled. */
export async function cancelBill(db: DB, saleId: string, input: CancelBillInput, opts: { by?: CorrBy; requestKey?: string | null; today?: string; now?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  const reason = cleanReason(input.reason, "why the bill is cancelled");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "cancel-bill", async () => {
      const s = await lockBill(tx, saleId);
      const firm = await firmOf(tx, s.firmId);
      await assertOpenMonth(tx, s.firmId, s.invoiceDate, "This bill");
      await assertOpenMonth(tx, s.firmId, today, "Today");
      const [note] = await tx.select({ no: tradeNotes.noteNo }).from(tradeNotes).where(eq(tradeNotes.saleId, s.id)).limit(1);
      if (note) throw new UserFacingError(`${s.invoiceNo} already has ${note.no}. Use another return or price cut (credit note) instead.`);
      // E-invoice: an IRN can be cancelled on the site only within 24 hours.
      const [ei] = await tx.select().from(einvoices).where(eq(einvoices.saleId, s.id));
      if (ei?.status === "DONE") {
        const { canCancelOnSite, ackAt } = await import("../lib/einvoice");
        if (!ei.ackDate || !canCancelOnSite(ackAt(ei.ackDate), opts.now)) throw new UserFacingError("The e-invoice is more than 24 hours old, so the bill can't be cancelled. Use a return or price cut (credit note) instead.");
        if (!input.einvCancelledOnSite) throw new UserFacingError("This bill has an e-invoice. Cancel it on the e-invoice site first, then tick “I cancelled it on the e-invoice site”.");
      }
      if (ei && ei.status !== "CANCELLED") await cancelEinvOnSite(tx, ei.id, `Bill cancelled: ${reason}`, { by: opts.by, now: opts.now });
      const by = opts.by?.name ?? null;
      const at = new Date();
      let refunded = 0;
      let kept = 0;
      if (s.kind === "INTERFIRM") {
        if (s.dispatchedAt) throw new UserFacingError(`${s.invoiceNo} was already dispatched. Use a return or price cut (credit note) instead.`);
        const su = await tx.select().from(saleUnits).where(eq(saleUnits.saleId, s.id));
        const units = await lockUnits(tx, su.map((x) => x.unitId));
        if (units.length) {
          await tx.update(serialUnits).set({ status: "AVAILABLE", saleId: null, toFirmId: null }).where(inArray(serialUnits.id, units.map((u) => u.id)));
          await tx.update(saleUnits).set({ returned: true }).where(eq(saleUnits.saleId, s.id));
          await addUnitEvents(tx, units.map((u) => u.id), { kind: "CANCELLED", firmId: s.firmId, summary: `Interfirm sale ${s.invoiceNo} cancelled: ${reason}. Available again at ${firm.shortName}.`, refType: "interfirm", refId: s.id, refNo: s.invoiceNo, byName: by, at });
        }
        if (s.linkedPurchaseId) await tx.update(purchases).set({ cancelledAt: at, cancelReason: `Interfirm sale ${s.invoiceNo} cancelled: ${reason}` }).where(eq(purchases.id, s.linkedPurchaseId));
      } else {
        const paid = (await tx.execute<{ n: string }>(sql`select (coalesce((select sum(total_paise) from receipts where sale_id = ${s.id} and reversed_at is null), 0) + coalesce((select -sum(amount_paise) from booking_entries where sale_id = ${s.id} and kind = 'USED'), 0)) as n`)).rows[0].n;
        const received = Number(paid);
        if (received > 0) {
          if (input.money === "REFUND") {
            await refund(tx, { firm, customerId: s.customerId, saleId: s.id, amountPaise: received, lines: input.refundLines, reason: `Bill ${s.invoiceNo} cancelled: ${reason}`, date: today, by: opts.by });
            refunded = received;
          } else if (input.money === "BOOKING") {
            await tx.insert(bookingEntries).values({ firmId: s.firmId, customerId: s.customerId!, kind: "KEPT_FROM_CANCEL", amountPaise: received, entryDate: today, forWhat: `From cancelled bill ${s.invoiceNo}`, saleId: s.id, createdByName: by });
            kept = received;
          } else throw new UserFacingError(`${formatINRShort(received)} was received on this bill. Choose Refund or Keep as booking amount.`);
        }
        // Units back to Available, stock back at the value it went out at, warranty ended.
        const su = await tx.select().from(saleUnits).where(and(eq(saleUnits.saleId, s.id), eq(saleUnits.returned, false)));
        const units = await lockUnits(tx, su.map((x) => x.unitId));
        if (units.length) {
          await tx.update(serialUnits).set({ status: "AVAILABLE", saleId: null, toFirmId: null, firmId: s.firmId }).where(inArray(serialUnits.id, units.map((u) => u.id)));
          await tx.update(saleUnits).set({ returned: true }).where(eq(saleUnits.saleId, s.id));
          await addUnitEvents(tx, units.map((u) => u.id), { kind: "CANCELLED", firmId: s.firmId, summary: `Bill ${s.invoiceNo} cancelled: ${reason}. Available again at ${firm.shortName}; warranty ended.`, refType: "sale", refId: s.id, refNo: s.invoiceNo, byName: by, at });
        }
        if (s.stockDocId) await reverseDocument(tx, s.stockDocId, `Bill ${s.invoiceNo} cancelled: ${reason}`, { today });
        await endWarranties(tx, s.id, null, "Bill cancelled", today);
        await takeBackPoints(tx, s.id, `Bill ${s.invoiceNo} cancelled`, today, undefined, opts.by);
      }
      await tx.update(sales).set({ status: "CANCELLED", cancelledAt: at, cancelReason: reason, cancelledByName: by }).where(eq(sales.id, s.id));
      await reportActivity(tx, { area: s.kind === "INTERFIRM" ? "Interfirm" : "Sales", action: "cancelled", summary: `Bill ${s.invoiceNo} cancelled by ${by ?? "someone"}: ${reason}${refunded ? `. Refunded ${formatINRShort(refunded)}` : ""}${kept ? `. ${formatINRShort(kept)} kept as booking amount` : ""}`, entityType: "sale", entityId: s.id });
      return { id: s.id, invoiceNo: s.invoiceNo!, refundedPaise: refunded, keptPaise: kept };
    }),
  );
}

// ---- Return or price cut (credit note), Extra charge (debit note) ---------------------------------

export interface NoteLineInput {
  saleLineId: number;
  /** Return: how many (items without serial numbers). */
  qty?: string | null;
  /** Return: the serial numbers coming back. */
  serials?: string[] | null;
  /** Price cut or extra charge: the amount before GST, in paise. */
  amountPaise?: number | null;
}
export interface NoteInput {
  saleId: string;
  kind: "RETURN" | "PRICE_CUT" | "EXTRA";
  reason: string;
  /** yyyy-mm-dd (today when not given). */
  date?: string | null;
  lines: NoteLineInput[];
  /** When the customer has paid more than the bill now comes to. */
  money?: MoneyChoice | null;
  refundLines?: PaymentLine[] | null;
}

/** What was returned (qty) and cut (taxable value) per bill line so far. */
async function correctedSoFar(tx: Conn, saleId: string) {
  const rows = await tx
    .select({ saleLineId: tradeNoteLines.saleLineId, kind: tradeNotes.kind, qty: tradeNoteLines.qty, taxable: tradeNoteLines.taxablePaise, serials: tradeNoteLines.serials })
    .from(tradeNoteLines)
    .innerJoin(tradeNotes, eq(tradeNotes.id, tradeNoteLines.noteId))
    .where(and(eq(tradeNotes.saleId, saleId), eq(tradeNotes.noteType, "CREDIT")));
  const m = new Map<number, { qty: Decimal; taxable: number; serials: string[] }>();
  for (const r of rows) {
    if (r.saleLineId == null) continue;
    const e = m.get(r.saleLineId) ?? { qty: D(0), taxable: 0, serials: [] };
    if (r.kind === "RETURN") {
      e.qty = e.qty.add(r.qty);
      e.serials.push(...r.serials);
    }
    e.taxable += r.taxable;
    m.set(r.saleLineId, e);
  }
  return m;
}

/** "Return or price cut" (credit note) or "Extra charge" (debit note) against one bill. */
export async function createNote(db: DB, input: NoteInput, opts: { by?: CorrBy; requestKey?: string | null; today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  const date = input.date?.trim() || today;
  if (!ISO.test(date)) throw new UserFacingError("Please choose the date.");
  if (date > today) throw new UserFacingError("The date can't be in the future.");
  const reason = cleanReason(input.reason);
  const kind = input.kind;
  if (!["RETURN", "PRICE_CUT", "EXTRA"].includes(kind)) throw new UserFacingError("Please choose what kind of correction this is.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, `note-${kind.toLowerCase()}`, async () => {
      const s = await lockBill(tx, input.saleId);
      if (date < s.invoiceDate) throw new UserFacingError("The date can't be before the bill date.");
      const firm = await firmOf(tx, s.firmId);
      await assertOpenMonth(tx, s.firmId, date, "This note");
      const interfirm = s.kind === "INTERFIRM";
      if (interfirm && kind === "RETURN" && !s.dispatchedAt) throw new UserFacingError("This interfirm sale isn't dispatched yet. Cancel the bill instead.");
      const lines = await tx.select().from(saleLines).where(eq(saleLines.saleId, s.id)).orderBy(asc(saleLines.lineNo));
      const before = await correctedSoFar(tx, s.id);
      const wanted = input.lines.filter((l) => (l.qty && D(l.qty).gt(0)) || l.serials?.length || (l.amountPaise ?? 0) > 0);
      if (!wanted.length) throw new UserFacingError(kind === "RETURN" ? "Please choose what is coming back." : "Please enter the amount on at least one line.");
      const noteLines: { line: typeof saleLines.$inferSelect; qty: string; ratePaise: number; discountPaise: number; serials: string[]; unitIds: string[] }[] = [];
      const share = new Map<number, Decimal>();
      for (const w of wanted) {
        const line = lines.find((l) => l.id === w.saleLineId);
        if (!line) throw new UserFacingError("One of the lines isn't on this bill.");
        const done = before.get(line.id) ?? { qty: D(0), taxable: 0, serials: [] };
        if (kind === "RETURN") {
          let qty: Decimal;
          let unitIds: string[] = [];
          let serials: string[] = [];
          if (line.serials.length) {
            serials = [...new Set((w.serials ?? []).map((x) => x.trim().toUpperCase()).filter(Boolean))];
            if (!serials.length) throw new UserFacingError(`${line.description}: scan or pick the serial numbers coming back.`);
            for (const sn of serials) {
              if (!line.serials.includes(sn)) throw new UserFacingError(`${sn} isn't on this bill.`);
              if (done.serials.includes(sn)) throw new UserFacingError(`${sn} was already returned.`);
            }
            const us = await tx.select().from(serialUnits).where(and(eq(serialUnits.itemId, line.itemId), inArray(serialUnits.serialNo, serials)));
            const locked = await lockUnits(tx, us.map((u) => u.id));
            for (const u of locked) {
              const ok = interfirm ? u.status === "IN_TRANSIT" && u.saleId === s.id : u.status === "SOLD" && u.saleId === s.id;
              if (!ok) throw new UserFacingError(interfirm ? `${u.serialNo} has already reached ${s.buyer?.name ?? "the buying firm"}. Send it back with an interfirm sale the other way.` : `${u.serialNo} is no longer on this bill.`);
            }
            unitIds = locked.map((u) => u.id);
            qty = D(serials.length);
          } else {
            qty = D(w.qty ?? 0);
            if (!qty.isFinite() || qty.lte(0)) throw new UserFacingError(`${line.description}: please enter how many are coming back.`);
          }
          const left = D(line.qty).sub(done.qty);
          if (qty.gt(left)) throw new UserFacingError(`${line.description}: only ${left.toString()} can come back (${D(line.qty).toString()} sold, ${done.qty.toString()} already returned).`);
          if (interfirm && !line.serials.length) {
            const [{ got }] = (await tx.execute<{ got: string }>(sql`select coalesce(sum(qty), 0) as got from shipment_receipts where sale_id = ${s.id} and item_id = ${line.itemId}`)).rows;
            const inTransit = D(line.qty).sub(done.qty).sub(got);
            if (qty.gt(inTransit)) throw new UserFacingError(`${line.description}: only ${inTransit.toString()} is still in transit. Goods already received go back with an interfirm sale the other way.`);
          }
          const discountPaise = D(line.discountPaise).times(qty).div(line.qty).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
          noteLines.push({ line, qty: qty.toFixed(3), ratePaise: line.ratePaise, discountPaise, serials, unitIds });
          share.set(line.id, qty);
        } else {
          const amount = w.amountPaise ?? 0;
          if (!Number.isInteger(amount) || amount <= 0) throw new UserFacingError(`${line.description}: please enter the amount before GST.`);
          if (kind === "PRICE_CUT" && amount > line.taxablePaise - done.taxable) throw new UserFacingError(`${line.description}: the price cut can be at most ${formatINRShort(line.taxablePaise - done.taxable)} before GST.`);
          noteLines.push({ line, qty: "1", ratePaise: amount, discountPaise: 0, serials: [], unitIds: [] });
        }
      }
      const totals = tradeTotals(
        noteLines.map((n) => ({ qty: n.qty, ratePaise: n.ratePaise, discountPaise: n.discountPaise, gstPct: n.line.gstPct })),
        s.intraState,
      );
      const noteType = kind === "EXTRA" ? "DEBIT" : "CREDIT";
      const noteNo = await nextNoteNumber(tx, firm, noteType === "DEBIT" ? "DB" : "CN", date);
      const by = opts.by?.name ?? null;
      const at = opts.at ?? new Date();

      // Money: only what the customer paid beyond what the bill now comes to.
      let money: "NONE" | MoneyChoice = "NONE";
      let excess = 0;
      if (noteType === "CREDIT" && !interfirm) {
        const due = await saleDue(tx, s.id);
        excess = Math.max(0, totals.totalPaise - Math.max(0, due));
        if (excess > 0) {
          if (input.money !== "REFUND" && input.money !== "BOOKING") throw new UserFacingError(`The customer has paid ${formatINRShort(excess)} more than the bill now comes to. Choose Refund or Keep as booking amount.`);
          money = input.money;
        }
      }
      // Goods back into the seller's stock at the value they went out at.
      let stockDocId: string | null = null;
      if (kind === "RETURN") {
        const costs = await outCosts(tx, interfirm ? s.dispatchDocId : s.stockDocId);
        const back = noteLines.map((n) => ({ itemId: n.line.itemId, qty: n.qty, rate: costs.get(n.line.itemId) ?? "0" }));
        const doc = await stockIn(tx, firm, { docDate: date, note: `${noteNo}: returned on ${s.invoiceNo}: ${reason}`, fromTransit: false, lines: back });
        stockDocId = doc.id;
        if (interfirm) await removeTransitFor(tx, s.buyerFirmId!, back.map((b) => ({ itemId: b.itemId, qty: b.qty })));
      }
      const [note] = await tx
        .insert(tradeNotes)
        .values({
          firmId: s.firmId,
          noteType,
          kind,
          noteNo,
          noteDate: date,
          saleId: s.id,
          customerId: s.customerId,
          buyerFirmId: s.buyerFirmId,
          reason,
          intraState: s.intraState,
          taxablePaise: totals.taxablePaise,
          cgstPaise: totals.cgstPaise,
          sgstPaise: totals.sgstPaise,
          igstPaise: totals.igstPaise,
          roundOffPaise: totals.roundOffPaise,
          totalPaise: totals.totalPaise,
          money,
          stockDocId,
          fromTransit: interfirm && kind === "RETURN",
          termsLines: s.termsLines,
          createdByName: by,
          createdAt: at,
        })
        .returning();
      await tx.insert(tradeNoteLines).values(
        noteLines.map((n, i) => {
          const t = totals.lines[i];
          return { noteId: note.id, saleLineId: n.line.id, lineNo: i + 1, itemId: n.line.itemId, description: n.line.description, model: n.line.model, hsn: n.line.hsn, qty: t.qty, unit: kind === "RETURN" ? n.line.unit : "", ratePaise: t.ratePaise, discountPaise: t.discountPaise, taxablePaise: t.taxablePaise, gstPct: t.gstPct, cgstPaise: t.cgstPaise, sgstPaise: t.sgstPaise, igstPaise: t.igstPaise, totalPaise: t.totalPaise, serials: n.serials };
        }),
      );
      // Units back to Available in the seller's firm; their warranty ends.
      const unitIds = noteLines.flatMap((n) => n.unitIds);
      if (unitIds.length) {
        await tx.update(serialUnits).set({ status: "AVAILABLE", saleId: null, toFirmId: null, firmId: s.firmId }).where(inArray(serialUnits.id, unitIds));
        await tx.update(saleUnits).set({ returned: true }).where(and(eq(saleUnits.saleId, s.id), inArray(saleUnits.unitId, unitIds)));
        await addUnitEvents(tx, unitIds, {
          kind: "RETURNED",
          firmId: s.firmId,
          summary: interfirm ? `Sent back before it reached ${s.buyer?.name ?? "the buying firm"} (${noteNo}): Available again at ${firm.shortName}` : `Returned on ${formatDate(date)} (${noteNo}): Available again at ${firm.shortName}; warranty ended`,
          refType: interfirm ? "interfirm" : "sale",
          refId: s.id,
          refNo: noteNo,
          byName: by,
          at,
        });
        if (!interfirm) await endWarranties(tx, s.id, unitIds, `Returned on ${formatDate(date)}`, date);
      }
      if (kind === "RETURN" && !interfirm) {
        // Items without serial numbers: the line's warranty ends when all of it is back.
        for (const n of noteLines.filter((x) => !x.serials.length)) {
          const done = (before.get(n.line.id)?.qty ?? D(0)).add(n.qty);
          if (done.gte(n.line.qty)) await tx.update(warranties).set({ endedOn: date, endReason: `Returned on ${formatDate(date)}` }).where(and(eq(warranties.saleLineId, n.line.id), sql`${warranties.endedOn} is null`));
        }
        await takeBackPoints(tx, s.id, `Returned on ${noteNo}`, date, share, opts.by);
      }
      if (money === "REFUND") {
        const r = await refund(tx, { firm, customerId: s.customerId, saleId: s.id, noteId: note.id, amountPaise: excess, lines: input.refundLines, reason: `${noteNo}: ${reason}`, date, by: opts.by });
        await tx.update(tradeNotes).set({ refundId: r.id }).where(eq(tradeNotes.id, note.id));
      } else if (money === "BOOKING") {
        await tx.insert(bookingEntries).values({ firmId: s.firmId, customerId: s.customerId!, kind: "KEPT_FROM_RETURN", amountPaise: excess, entryDate: date, forWhat: `From ${noteNo} on ${s.invoiceNo}`, saleId: s.id, noteId: note.id, createdByName: by });
      }
      // E-invoice: needed when the original bill needed one.
      const [ei] = await tx.select({ id: einvoices.id }).from(einvoices).where(eq(einvoices.saleId, s.id));
      if (ei) await tx.insert(einvoices).values({ noteId: note.id, firmId: s.firmId, docType: noteType === "DEBIT" ? "DBN" : "CRN", docNo: noteNo, docDate: date, status: "NEEDED" });
      const what = kind === "RETURN" ? "Return" : kind === "PRICE_CUT" ? "Price cut" : "Extra charge";
      await reportActivity(tx, { area: interfirm ? "Interfirm" : "Sales", action: kind === "EXTRA" ? "debit note" : "credit note", summary: `${what} ${noteNo} on ${s.invoiceNo}: ${formatINRShort(totals.totalPaise)} by ${by ?? "someone"} (${reason})`, entityType: "sale", entityId: s.id });
      return { id: note.id, noteNo, totalPaise: totals.totalPaise, money, excessPaise: excess, einvoiceNeeded: !!ei };
    }),
  );
}

// ---- Stock correction, return to supplier ---------------------------------------------------------

export const STOCK_REASONS = ["Damaged", "Lost", "Found", "Count difference"] as const;
export type StockReason = (typeof STOCK_REASONS)[number];

async function reasonId(tx: Tx, name: StockReason) {
  const map: Record<StockReason, string> = { Damaged: "Damaged", Lost: "Lost", Found: "Found extra", "Count difference": "Count difference" };
  const want = map[name];
  const [r] = await tx.select().from(invAdjustReasons).where(eq(invAdjustReasons.name, want));
  if (r) return r.id;
  const [n] = await tx.insert(invAdjustReasons).values({ name: want }).returning();
  return n.id;
}

export interface StockCorrectionInput {
  firmId: string;
  itemId: string;
  reason: StockReason;
  note?: string | null;
  /** Items without serial numbers: up or down. */
  direction?: "ADD" | "REMOVE";
  qty?: string | null;
  /** Serial units: marked Lost (Available → Lost) or Found (Lost → Available). */
  serials?: string[] | null;
}

/** Stock correction (Owner, Accounts): through the stock writer, with a reason. */
export async function correctStock(db: DB, v: StockCorrectionInput, opts: { by?: CorrBy; requestKey?: string | null; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  if (!STOCK_REASONS.includes(v.reason)) throw new UserFacingError("Please choose the reason.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "stock-correction", async () => {
      await assertOpenMonth(tx, v.firmId, today, "Today");
      const firm = await firmOf(tx, v.firmId);
      const rid = await reasonId(tx, v.reason);
      const note = `Stock correction (${v.reason})${v.note?.trim() ? `: ${v.note.trim().slice(0, 200)}` : ""}`;
      const serials = [...new Set((v.serials ?? []).map((x) => x.trim().toUpperCase()).filter(Boolean))];
      if (serials.length) {
        const found = v.reason === "Found";
        const us = await tx.select().from(serialUnits).where(and(eq(serialUnits.itemId, v.itemId), inArray(serialUnits.serialNo, serials)));
        const locked = await lockUnits(tx, us.map((u) => u.id));
        for (const sn of serials) {
          const u = locked.find((x) => x.serialNo === sn);
          if (!u) throw new UserFacingError(`${sn} is not a serial number of this product.`);
          if (u.firmId !== v.firmId) throw new UserFacingError(`${sn} is recorded at another firm.`);
          if (found ? u.status !== "LOST" : u.status !== "AVAILABLE") throw new UserFacingError(found ? `${sn} isn't marked Lost.` : `${sn} isn't Available (it is ${u.status.toLowerCase().replace("_", " ")}).`);
        }
        const doc = await adjustStock(tx, { firmId: v.firmId, doneBy: null, note, docDate: today, lines: [{ itemId: v.itemId, direction: found ? "ADD" : "REMOVE", qty: String(serials.length), reasonId: rid }] }, { today });
        await tx.update(serialUnits).set({ status: found ? "AVAILABLE" : "LOST" }).where(inArray(serialUnits.id, locked.map((u) => u.id)));
        await addUnitEvents(tx, locked.map((u) => u.id), { kind: found ? "FOUND" : "LOST", firmId: v.firmId, summary: `${found ? "Found" : `Marked ${v.reason === "Damaged" ? "damaged (out of stock)" : "lost"}`} at ${firm.shortName}: ${note}`, refType: "stock", refId: doc.id, refNo: doc.docNo, byName: opts.by?.name ?? null });
        await reportActivity(tx, { area: "Stock", action: "corrected", summary: `${note}: ${serials.join(", ")} (${firm.shortName})`, entityType: "inv_document", entityId: doc.id });
        return { id: doc.id, docNo: doc.docNo };
      }
      const q = D(v.qty ?? 0);
      if (!q.isFinite() || q.lte(0)) throw new UserFacingError("Please enter the quantity.");
      const doc = await adjustStock(tx, { firmId: v.firmId, doneBy: null, note, docDate: today, lines: [{ itemId: v.itemId, direction: v.direction === "ADD" ? "ADD" : "REMOVE", qty: q.toString(), reasonId: rid }] }, { today });
      await reportActivity(tx, { area: "Stock", action: "corrected", summary: `${note}: ${v.direction === "ADD" ? "+" : "−"}${q.toString()} (${firm.shortName})`, entityType: "inv_document", entityId: doc.id });
      return { id: doc.id, docNo: doc.docNo };
    }),
  );
}

export interface SupplierReturnInput {
  purchaseId: string;
  reason: string;
  supplierCreditNoteNo?: string | null;
  lines: { itemId: string; qty?: string | null; serials?: string[] | null }[];
}

/** Return to supplier (Accounts): goods going back on a supplier purchase. Units leave stock. */
export async function returnToSupplier(db: DB, v: SupplierReturnInput, opts: { by?: CorrBy; requestKey?: string | null; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  const reason = cleanReason(v.reason);
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "supplier-return", async () => {
      const [p] = await tx.select().from(purchases).where(eq(purchases.id, v.purchaseId)).for("update");
      if (!p || !p.supplierId) throw new UserFacingError("This supplier purchase could not be found.");
      await assertOpenMonth(tx, p.firmId, today, "Today");
      const firm = await firmOf(tx, p.firmId);
      const pl = await tx.select().from(purchaseLines).where(eq(purchaseLines.purchaseId, p.id));
      const before = await tx.select().from(supplierReturns).where(eq(supplierReturns.purchaseId, p.id));
      const out: { itemId: string; name: string; qty: string; ratePaise: number; serials: string[]; unitIds: string[] }[] = [];
      for (const l of v.lines) {
        const line = pl.find((x) => x.itemId === l.itemId);
        if (!line) throw new UserFacingError("One of the products isn't on this purchase.");
        const already = before.flatMap((r) => r.lines).filter((x) => x.itemId === l.itemId);
        const backQty = already.reduce((a, x) => a.add(x.qty), D(0));
        let qty: Decimal;
        let serials: string[] = [];
        let unitIds: string[] = [];
        if (line.serials?.length) {
          serials = [...new Set((l.serials ?? []).map((x) => x.trim().toUpperCase()).filter(Boolean))];
          if (!serials.length) continue;
          const us = await tx.select().from(serialUnits).where(and(eq(serialUnits.itemId, l.itemId), inArray(serialUnits.serialNo, serials)));
          const locked = await lockUnits(tx, us.map((u) => u.id));
          for (const sn of serials) {
            const u = locked.find((x) => x.serialNo === sn);
            if (!u || u.purchaseId !== p.id) throw new UserFacingError(`${sn} didn't come on this purchase.`);
            if (u.status !== "AVAILABLE" || u.firmId !== p.firmId) throw new UserFacingError(`${sn} isn't Available at ${firm.shortName}, so it can't go back.`);
          }
          unitIds = locked.map((u) => u.id);
          qty = D(serials.length);
        } else {
          qty = D(l.qty ?? 0);
          if (!qty.isFinite() || qty.lte(0)) continue;
        }
        if (qty.add(backQty).gt(line.qty)) throw new UserFacingError(`${line.description ?? "A product"}: only ${D(line.qty).sub(backQty).toString()} can go back.`);
        out.push({ itemId: l.itemId, name: line.description ?? "", qty: qty.toFixed(3), ratePaise: line.ratePaise, serials, unitIds });
      }
      if (!out.length) throw new UserFacingError("Please choose what is going back.");
      const doc = await stockOut(tx, firm, { docDate: today, note: `Return to supplier on ${p.purchaseNo}: ${reason}`, lines: out.map((o) => ({ itemId: o.itemId, qty: o.qty })) });
      const returnNo = await nextNoteNumber(tx, firm, "SR", today);
      const value = out.reduce((a, o) => a + D(o.ratePaise).times(o.qty).toDecimalPlaces(0).toNumber(), 0);
      const [r] = await tx
        .insert(supplierReturns)
        .values({ firmId: p.firmId, purchaseId: p.id, returnNo, returnDate: today, reason, supplierCreditNoteNo: v.supplierCreditNoteNo?.trim() || null, lines: out.map((o) => ({ itemId: o.itemId, name: o.name, qty: o.qty, ratePaise: o.ratePaise, serials: o.serials })), valuePaise: value, stockDocId: doc.id, createdByName: opts.by?.name ?? null })
        .returning();
      const unitIds = out.flatMap((o) => o.unitIds);
      if (unitIds.length) {
        await tx.update(serialUnits).set({ status: "RETURNED" }).where(inArray(serialUnits.id, unitIds));
        await addUnitEvents(tx, unitIds, { kind: "SUPPLIER_RETURN", firmId: p.firmId, summary: `Returned to the supplier (${returnNo}): ${reason}`, refType: "purchase", refId: p.id, refNo: returnNo, byName: opts.by?.name ?? null });
      }
      await reportActivity(tx, { area: "Stock", action: "returned to supplier", summary: `${returnNo}: return to supplier on ${p.purchaseNo} (${reason})`, entityType: "purchase", entityId: p.id });
      return { id: r.id, returnNo };
    }),
  );
}

// ---- Reverse receipt, expense, salary or advance ----------------------------------------------------

/** "Reverse receipt": a wrong receipt stops counting (enter it again correctly). The record stays. */
export async function reverseReceipt(db: DB, receiptId: string, reasonText: string, opts: { by?: CorrBy; requestKey?: string | null; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  const reason = cleanReason(reasonText);
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "reverse-receipt", async () => {
      const [r] = await tx.select().from(receipts).where(eq(receipts.id, receiptId)).for("update");
      if (!r) throw new UserFacingError("This receipt could not be found.");
      if (r.reversedAt) throw new UserFacingError(`${r.receiptNo} was already reversed.`);
      await assertOpenMonth(tx, r.firmId, r.receivedOn, "This receipt");
      await assertOpenMonth(tx, r.firmId, today, "Today");
      if (r.saleId) {
        const [s] = await tx.select({ status: sales.status }).from(sales).where(eq(sales.id, r.saleId)).for("update");
        if (s?.status === "CANCELLED") throw new UserFacingError("The bill was cancelled, and its money was already refunded or kept as booking amount.");
      }
      await tx.update(receipts).set({ reversedAt: new Date(), reverseReason: reason, reversedByName: opts.by?.name ?? null }).where(eq(receipts.id, r.id));
      await reportActivity(tx, { area: "Sales", action: "receipt reversed", summary: `Receipt ${r.receiptNo} (${formatINRShort(r.totalPaise)}) reversed by ${opts.by?.name ?? "someone"}: ${reason}`, entityType: "receipt", entityId: r.id });
      return { id: r.id, receiptNo: r.receiptNo };
    }),
  );
}

/** "Reverse" a wrong expense, salary or advance (payroll ones need payroll.manage: the action checks). Points paid out can't be undone. */
export async function reverseExpense(db: DB, expenseId: string, reasonText: string, opts: { by?: CorrBy; requestKey?: string | null; today?: string; canPayroll?: boolean } = {}) {
  const today = opts.today ?? todayInIndia();
  const reason = cleanReason(reasonText);
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "reverse-expense", async () => {
      const [e] = await tx.select().from(expenses).where(eq(expenses.id, expenseId)).for("update");
      if (!e) throw new UserFacingError("This expense could not be found.");
      if (e.reversedAt) throw new UserFacingError(`${e.expenseNo} was already reversed.`);
      if (e.status === "REJECTED") throw new UserFacingError(`${e.expenseNo} was not approved, so it doesn't count anyway.`);
      const payroll = e.category === SALARY || e.category === ADVANCE || e.category === POINTS_PAYOUT;
      if (payroll && !opts.canPayroll) throw new UserFacingError("Only someone who pays salaries can reverse a salary or advance.");
      const [pts] = await tx.select({ id: pointPayouts.id }).from(pointPayouts).where(eq(pointPayouts.expenseId, e.id));
      if (pts || e.category === POINTS_PAYOUT) throw new UserFacingError("Points paid out can't be undone, so this can't be reversed.");
      await assertOpenMonth(tx, e.firmId, e.expenseDate, "This expense");
      await assertOpenMonth(tx, e.firmId, today, "Today");
      // Reversed records stop counting everywhere (like a rejected expense); the record and its reason stay.
      await tx.update(expenses).set({ status: "REJECTED", rejectReason: `Reversed: ${reason}`, reversedAt: new Date(), reverseReason: reason, reversedByName: opts.by?.name ?? null }).where(eq(expenses.id, e.id));
      await reportActivity(tx, { area: "Expenses", action: "reversed", summary: `${e.category} ${e.expenseNo} (${formatINRShort(e.amountPaise)}) reversed by ${opts.by?.name ?? "someone"}: ${reason}`, entityType: "expense", entityId: e.id });
      return { id: e.id, expenseNo: e.expenseNo };
    }),
  );
}

// ---- for pages ----

/** Booking balance of a customer in a firm. */
export async function bookingBalance(conn: Conn, customerId: string, firmId: string) {
  const [{ n }] = await conn.select({ n: sql<string>`coalesce(sum(${bookingEntries.amountPaise}), 0)` }).from(bookingEntries).where(and(eq(bookingEntries.customerId, customerId), eq(bookingEntries.firmId, firmId)));
  return Number(n);
}
export { customers, shipmentReceipts };
