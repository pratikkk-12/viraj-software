/**
 * E-invoices (IRN) of B2B bills, by file upload on the government e-invoice site.
 *
 * - When a B2B bill of a firm with "E-invoice needed" on is saved, its e-invoice row is made in the
 *   same transaction (status Needed). Farmers without a GSTIN never need one.
 * - "Download e-invoice file" builds the upload file (lib/einvoice); the result file the site gives
 *   back is read and matched to each bill by number and date. Or the IRN is typed by hand.
 * - Adding the IRN never changes the bill itself, and every step is logged.
 * - Interfirm dispatch waits for the IRN (no override: it's the law).
 * Free of Next.js imports so scripts and tests can use it.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { ACK_REGEX, ackAt, canCancelOnSite, cleanIrn, EINV_OPEN, einvNeeded, IRN_REGEX, resultProblems, type EinvBill, type EinvDocType, type EinvResult, type EinvStatus } from "../lib/einvoice";
import { isTransportMode, OPEN_STATUSES, type EwbStatus } from "../lib/ewaybill-rules";
import { stateFromGstin } from "../lib/firms";
import { formatDate } from "../lib/format";
import type { DB, Tx } from "./client";
import { once } from "./request-key";
import { UserFacingError } from "./quote-writer";
import { customers, einvoices, ewayBills, firms, invItems, saleLines, sales, tradeNoteLines, tradeNotes, type EwbStep } from "./schema";

type Conn = DB | Tx;
export interface EinvBy {
  name?: string | null;
}
const step = (by: EinvBy | undefined, at = new Date()): EwbStep => ({ at: at.toISOString(), by: by?.name ?? null });

export const EINV_DISPATCH_BLOCKED = "Make the e-invoice before dispatch.";

/** Called by the sale and interfirm writers, in their transaction, right after the bill is saved. */
export async function openEinvOnSave(tx: Tx, sale: { id: string; firmId: string; invoiceNo: string | null; invoiceDate: string }, buyerGstin: string | null | undefined) {
  const [f] = await tx.select({ on: firms.einvoiceNeeded }).from(firms).where(eq(firms.id, sale.firmId));
  if (!sale.invoiceNo || !einvNeeded(!!f?.on, buyerGstin)) return { needed: false as const };
  await tx.insert(einvoices).values({ saleId: sale.id, firmId: sale.firmId, docType: "INV", docNo: sale.invoiceNo, docDate: sale.invoiceDate, status: "NEEDED" });
  return { needed: true as const };
}

/** Interfirm dispatch: refused while the bill needs an e-invoice and has no IRN. */
export async function einvBlocksDispatch(tx: Tx, saleId: string) {
  const [row] = await tx.select({ status: einvoices.status }).from(einvoices).where(eq(einvoices.saleId, saleId));
  return !!row && row.status !== "DONE";
}

// ---- the bills, as the file needs them ----

/** Saved bills as the e-invoice file needs them (sale values only, never purchase rates). */
export async function loadEinvBills(conn: Conn, einvoiceIds: string[]): Promise<(EinvBill & { einvoiceId: string; saleId: string | null; firmId: string })[]> {
  if (!einvoiceIds.length) return [];
  const rows = await conn.select().from(einvoices).where(inArray(einvoices.id, einvoiceIds));
  // Credit and debit notes: the parties come from the bill they correct, the lines from the note.
  const noteIds = rows.map((r) => r.noteId).filter((x): x is string => !!x);
  const notes = noteIds.length ? await conn.select().from(tradeNotes).where(inArray(tradeNotes.id, noteIds)) : [];
  const noteLines = noteIds.length ? await conn.select({ l: tradeNoteLines, gstUnit: invItems.gstUnit }).from(tradeNoteLines).leftJoin(invItems, eq(invItems.id, tradeNoteLines.itemId)).where(inArray(tradeNoteLines.noteId, noteIds)).orderBy(asc(tradeNoteLines.lineNo)) : [];
  const saleIds = [...new Set([...rows.map((r) => r.saleId), ...notes.map((n) => n.saleId)].filter((x): x is string => !!x))];
  const ss = saleIds.length ? await conn.select().from(sales).where(inArray(sales.id, saleIds)) : [];
  const lines = saleIds.length
    ? await conn.select({ l: saleLines, gstUnit: invItems.gstUnit }).from(saleLines).leftJoin(invItems, eq(invItems.id, saleLines.itemId)).where(inArray(saleLines.saleId, saleIds)).orderBy(asc(saleLines.lineNo))
    : [];
  const firmIds = [...new Set(ss.flatMap((s) => [s.firmId, s.buyerFirmId].filter((x): x is string => !!x)))];
  const fs = firmIds.length ? await conn.select().from(firms).where(inArray(firms.id, firmIds)) : [];
  const custIds = [...new Set(ss.map((s) => s.customerId).filter((x): x is string => !!x))];
  const cs = custIds.length ? await conn.select().from(customers).where(inArray(customers.id, custIds)) : [];
  const ewbs = saleIds.length ? await conn.select().from(ewayBills).where(inArray(ewayBills.saleId, saleIds)) : [];
  const out: (EinvBill & { einvoiceId: string; saleId: string | null; firmId: string })[] = [];
  for (const id of einvoiceIds) {
    const r = rows.find((x) => x.id === id);
    const note = r?.noteId ? notes.find((n) => n.id === r.noteId) : undefined;
    const s = r && ss.find((x) => x.id === (note ? note.saleId : r.saleId));
    if (!r || !s) continue;
    const seller = fs.find((f) => f.id === s.firmId)!;
    let buyer: EinvBill["buyer"];
    if (s.kind === "INTERFIRM") {
      const b = fs.find((f) => f.id === s.buyerFirmId)!;
      buyer = { gstin: b.gstin, legalName: b.legalName, address: b.address, place: null, pincode: b.pincode, stateCode: b.stateCode, phone: b.phone, email: b.email };
    } else {
      const c = cs.find((x) => x.id === s.customerId);
      const gstin = c?.gstin ?? s.buyer?.gstin ?? null;
      buyer = {
        gstin,
        legalName: c?.companyName ?? s.buyer?.name ?? "",
        address: [c?.addressLine1, c?.village, c?.taluka, c?.district].filter(Boolean).join(", ") || s.buyer?.address || "",
        place: c?.village || c?.city || c?.taluka || null,
        pincode: c?.pincode || null,
        stateCode: stateFromGstin(gstin) ?? c?.stateCode ?? seller.stateCode,
        phone: c?.mobile ?? null,
        email: c?.pocEmail ?? null,
      };
    }
    const e = note ? undefined : ewbs.find((x) => x.saleId === s.id);
    const ewbOpen = !!e && OPEN_STATUSES.includes(e.status as EwbStatus);
    const docLines = note
      ? noteLines.filter((x) => x.l.noteId === note.id).map(({ l, gstUnit }) => ({ ...l, gstUnit }))
      : lines.filter((x) => x.l.saleId === s.id).map(({ l, gstUnit }) => ({ ...l, gstUnit }));
    const amounts = note ?? s;
    out.push({
      einvoiceId: r.id,
      saleId: s.id,
      firmId: s.firmId,
      docType: r.docType as EinvDocType,
      docNo: r.docNo,
      docDate: r.docDate,
      buyerKind: s.kind === "INTERFIRM" ? "firm" : "customer",
      seller: { gstin: seller.gstin, legalName: seller.legalName, address: seller.address, place: null, pincode: seller.pincode, stateCode: seller.stateCode, phone: seller.phone, email: seller.email },
      buyer,
      intraState: s.intraState,
      lines: docLines.map((l) => ({ name: l.model ? `${l.description} ${l.model}` : l.description, hsn: l.hsn, gstUnit: l.gstUnit, qty: l.qty, discountPaise: l.discountPaise, taxablePaise: l.taxablePaise, gstPct: l.gstPct, cgstPaise: l.cgstPaise, sgstPaise: l.sgstPaise, igstPaise: l.igstPaise, totalPaise: l.totalPaise })),
      taxablePaise: amounts.taxablePaise,
      cgstPaise: amounts.cgstPaise,
      sgstPaise: amounts.sgstPaise,
      igstPaise: amounts.igstPaise,
      roundOffPaise: amounts.roundOffPaise,
      totalPaise: amounts.totalPaise,
      original: note ? { no: s.invoiceNo ?? "", date: s.invoiceDate } : null,
      // An e-way bill still to make goes in the same file: one upload makes both.
      transport: ewbOpen
        ? { distanceKm: e.distanceKm, mode: isTransportMode(e.transMode) ? e.transMode : "ROAD", vehicleNo: e.vehicleNo, transporterName: e.transporterName, transporterId: e.transporterId, transDocNo: e.transDocNo, transDocDate: e.transDocDate }
        : null,
    });
  }
  return out;
}

/** After "Download e-invoice file": Needed becomes File downloaded. */
export async function markEinvFileDownloaded(db: Conn, einvoiceIds: string[], opts: { by?: EinvBy } = {}) {
  if (!einvoiceIds.length) return;
  await db
    .update(einvoices)
    .set({ status: "FILE_DOWNLOADED", fileDownloaded: step(opts.by) })
    .where(and(inArray(einvoices.id, einvoiceIds), inArray(einvoices.status, EINV_OPEN)));
}

async function lockEinv(tx: Tx, id: string) {
  const [row] = await tx.select().from(einvoices).where(eq(einvoices.id, id)).for("update");
  if (!row) throw new UserFacingError("This bill doesn't need an e-invoice.");
  return row;
}
const areaOf = async (tx: Tx, saleId: string | null) => {
  if (!saleId) return "Sales";
  const [s] = await tx.select({ kind: sales.kind }).from(sales).where(eq(sales.id, saleId));
  return s?.kind === "INTERFIRM" ? "Interfirm" : "Sales";
};

/** Saves the IRN on the row (and the e-way bill number when the site made both). */
async function applyIrn(tx: Tx, row: typeof einvoices.$inferSelect, r: { irn: string; ackNo: string; ackDate: string; signedQr: string | null; ewbNo?: string | null; ewbDate?: string | null; ewbValidTill?: string | null }, by: EinvBy | undefined, byHand: boolean) {
  const [dup] = await tx.select({ id: einvoices.id, docNo: einvoices.docNo }).from(einvoices).where(eq(einvoices.irn, r.irn));
  if (dup && dup.id !== row.id) throw new UserFacingError(`This IRN is already on ${dup.docNo}. Please check it.`);
  await tx
    .update(einvoices)
    .set({ status: "DONE", irn: r.irn, ackNo: r.ackNo, ackDate: r.ackDate, signedQr: r.signedQr ?? (byHand ? null : row.signedQr), byHand: byHand && !r.signedQr, cancelReason: null, irnAdded: step(by) })
    .where(eq(einvoices.id, row.id));
  if (r.ewbNo && row.saleId) {
    const [e] = await tx.select().from(ewayBills).where(eq(ewayBills.saleId, row.saleId)).for("update");
    if (e && OPEN_STATUSES.includes(e.status as EwbStatus)) {
      const madeOn = (r.ewbDate ?? r.ackDate).slice(0, 10);
      await tx
        .update(ewayBills)
        .set({ status: "MADE", ewbNo: r.ewbNo, madeOn, validTill: r.ewbValidTill?.slice(0, 10) ?? madeOn, numberEntered: step(by) })
        .where(eq(ewayBills.id, e.id));
    }
  }
  await reportActivity(tx, { area: await areaOf(tx, row.saleId), action: "e-invoice added", summary: `E-invoice (IRN ${r.irn.slice(0, 8)}…) added to ${row.docNo}${byHand ? " (typed by hand)" : ""}`, entityType: "sale", entityId: row.saleId ?? row.id });
}

/**
 * "Upload result file": each result is matched to its bill by number and date (and the selling
 * firm's GSTIN when the file has it). Results that match no bill are refused; nothing else changes.
 * Once per request key: a double upload saves once.
 */
export async function saveEinvResults(db: DB, results: EinvResult[], opts: { by?: EinvBy; requestKey?: string | null; firmIds?: string[] } = {}) {
  if (!results.length) throw new UserFacingError("The file has no e-invoices with an IRN. If the site refused some bills, fix them and upload again.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "einv-result", async () => {
      const saved: string[] = [];
      const already: string[] = [];
      const refused: string[] = [];
      for (const r of results) {
        const label = r.docNo ? `${r.docNo}${r.docDate ? ` of ${formatDate(r.docDate)}` : ""}` : `IRN ${r.irn.slice(0, 8)}…`;
        const p = resultProblems(r);
        if (p.length) {
          refused.push(`${label}: ${p.join(", ")}`);
          continue;
        }
        const matches = await tx
          .select({ e: einvoices, gstin: firms.gstin })
          .from(einvoices)
          .innerJoin(firms, eq(firms.id, einvoices.firmId))
          .where(and(eq(einvoices.docNo, r.docNo!), eq(einvoices.docDate, r.docDate!)));
        const m = matches.filter((x) => !r.sellerGstin || x.gstin === r.sellerGstin.toUpperCase()).filter((x) => !opts.firmIds || opts.firmIds.includes(x.e.firmId));
        if (m.length !== 1) {
          refused.push(`${label}: doesn't match any bill here`);
          continue;
        }
        const row = await lockEinv(tx, m[0].e.id);
        if (row.status === "DONE") {
          if (row.irn === r.irn) already.push(row.docNo);
          else refused.push(`${label}: this bill already has another IRN`);
          continue;
        }
        await applyIrn(tx, row, r, opts.by, false);
        saved.push(row.docNo);
      }
      if (!saved.length && !already.length) throw new UserFacingError(`Nothing was saved. ${refused.join(". ")}.`);
      return { saved, already, refused };
    }),
  );
}

export interface IrnByHandInput {
  irn: string;
  ackNo: string;
  /** yyyy-mm-dd */
  ackDate: string;
}

/** No result file: the IRN, acknowledgement number and date typed by hand (the PDF has no e-invoice QR until the file comes). */
export async function enterIrnByHand(db: DB, einvoiceId: string, v: IrnByHandInput, opts: { by?: EinvBy; requestKey?: string | null; today?: string } = {}) {
  const irn = cleanIrn(v.irn ?? "");
  if (!IRN_REGEX.test(irn)) throw new UserFacingError("The IRN has 64 characters (letters a to f and numbers). Please copy it again.");
  const ackNo = (v.ackNo ?? "").replace(/\D/g, "");
  if (!ACK_REGEX.test(ackNo)) throw new UserFacingError("Please enter the acknowledgement number (digits).");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.ackDate ?? "")) throw new UserFacingError("Please choose the acknowledgement date.");
  if (opts.today && v.ackDate > opts.today) throw new UserFacingError("The acknowledgement date can't be in the future.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "einv-by-hand", async () => {
      const row = await lockEinv(tx, einvoiceId);
      if (row.status === "DONE") throw new UserFacingError(`${row.docNo} already has an e-invoice.`);
      if (v.ackDate < row.docDate) throw new UserFacingError("The acknowledgement date can't be before the bill date.");
      await applyIrn(tx, row, { irn, ackNo, ackDate: `${v.ackDate} 00:00:00`, signedQr: null }, opts.by, true);
      return { irn };
    }),
  );
}

/** Adds the result file's QR code to an IRN typed by hand (same IRN only). */
export async function addEinvQr(tx: Tx, einvoiceId: string, signedQr: string) {
  await tx.update(einvoices).set({ signedQr, byHand: false }).where(eq(einvoices.id, einvoiceId));
}

/**
 * "Cancelled on the site": only within 24 hours of the IRN, and only together with Cancel bill
 * (the bill's own writer calls this in its transaction). After 24 hours the fix is a credit note.
 */
export async function cancelEinvOnSite(tx: Tx, einvoiceId: string, reason: string, opts: { by?: EinvBy; now?: Date } = {}) {
  const row = await lockEinv(tx, einvoiceId);
  if (row.status !== "DONE" || !row.irn) {
    // No IRN yet: nothing to cancel on the site; the row just stops being needed.
    await tx.update(einvoices).set({ status: "CANCELLED", cancelReason: reason, cancelled: step(opts.by) }).where(eq(einvoices.id, row.id));
    return;
  }
  if (!row.ackDate || !canCancelOnSite(ackAt(row.ackDate), opts.now)) throw new UserFacingError("The e-invoice is more than 24 hours old, so it can't be cancelled. Use a return or price cut (credit note) instead.");
  const s = step(opts.by, opts.now);
  await tx
    .update(einvoices)
    .set({ status: "CANCELLED", cancelReason: reason, cancelled: s, cancelledIrns: [...row.cancelledIrns, { irn: row.irn, ackNo: row.ackNo, cancelledAt: s.at, reason, by: s.by }] })
    .where(eq(einvoices.id, row.id));
}

/** The e-invoice of a bill, if it has one. */
export async function einvOfSale(conn: Conn, saleId: string) {
  const [row] = await conn.select().from(einvoices).where(eq(einvoices.saleId, saleId));
  return row ?? null;
}
export const einvStatus = (row: { status: string } | null) => (row?.status ?? null) as EinvStatus | null;
