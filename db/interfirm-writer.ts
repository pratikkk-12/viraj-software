/**
 * Interfirm sales (their #1 priority): one firm sells to another firm of the group.
 *
 * - Finalise: locks the invoice (the seller's sales series, marked Interfirm), reserves its units,
 *   and in the same transaction creates ONE linked purchase in the buyer firm: the seller as the
 *   supplier, and exactly the same products, models, quantities, rates, discounts, tax breakdown,
 *   totals and serial numbers. If that part fails, the sale keeps "Linking failed" and Retry posts
 *   only what's missing (a database rule allows one purchase per interfirm invoice).
 * - Dispatch: units and quantities move from the seller's Available to the buyer's In transit.
 * - Receive: the buyer scans or ticks what arrived; it becomes Available. The rest stays In transit.
 *   Receiving the same unit again changes nothing.
 * Every step carries a request key, so a double click, retry or timeout never posts twice.
 */
import Decimal from "decimal.js";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { isIntraState } from "../lib/firms";
import { formatDate } from "../lib/format";
import { normalizeSerial } from "../lib/serials";
import { tradeTotals } from "../lib/trade/calc";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { nextFirmNumber, resolveFirm } from "./firm-writer";
import { productsFor } from "./purchase-writer";
import { EINV_DISPATCH_BLOCKED, einvBlocksDispatch, openEinvOnSave } from "./einvoice-writer";
import { DISPATCH_BLOCKED, ewbBlocksDispatch, openEwbOnSave } from "./ewaybill-writer";
import { once } from "./request-key";
import { resolveTerms, termsColumns, type TermsChoice } from "./terms-writer";
import { assertOpenMonth } from "./bill-due";
import { UserFacingError } from "./quote-writer";
import { purchaseLines, purchases, saleLines, sales, saleUnits, serialUnits, shipmentReceipts, type Sale } from "./schema";
import { stockIn, stockOut, addTransitFor } from "./stock-writer";
import { addUnitEvents, lockUnits, unitNotAvailableReason } from "./unit-writer";

export interface InterfirmLineInput {
  itemId: string;
  /** Products with serial numbers: the units being sold (their serial numbers). */
  serials?: string[];
  /** Quantity products: how many. */
  qty?: string;
  ratePaise: number;
  discountPaise?: number;
  gstPct?: string | number | null;
}

export interface InterfirmInput {
  sellerFirmId: string;
  buyerFirmId: string;
  invoiceDate?: string;
  note?: string | null;
  lines: InterfirmLineInput[];
  /** "Finalise and dispatch". */
  dispatch?: DispatchInput | null;
  /** Terms printed on the invoice (the seller's default when not given). */
  terms?: TermsChoice | null;
  by?: { userId?: string | null; name?: string | null; teamMemberId?: string | null };
  requestKey?: string | null;
}

export interface DispatchInput {
  vehicleNo?: string | null;
  driverName?: string | null;
  deliveryNo?: string | null;
}

type By = InterfirmInput["by"];

async function lockSale(tx: Tx, saleId: string): Promise<Sale> {
  const [s] = await tx.select().from(sales).where(eq(sales.id, saleId)).for("update");
  if (!s || s.kind !== "INTERFIRM") throw new UserFacingError("This interfirm sale could not be found.");
  return s;
}

/** Finalise (and, with `dispatch`, dispatch) a new interfirm sale. */
export async function finaliseInterfirmSale(db: DB | Tx, input: InterfirmInput, opts: { today?: string; failLinkForTest?: boolean; at?: Date; dispatchAt?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  const at = opts.at ?? new Date();
  return db.transaction(async (tx) =>
    once(tx, input.requestKey, input.dispatch ? "interfirm-finalise-dispatch" : "interfirm-finalise", async () => {
      const seller = await resolveFirm(tx, input.sellerFirmId);
      const buyer = await resolveFirm(tx, input.buyerFirmId);
      if (seller.id === buyer.id) throw new UserFacingError("Choose another firm to sell to: a firm can't sell to itself.");
      if (!input.lines.length) throw new UserFacingError("Please add at least one product.");
      const invoiceDate = input.invoiceDate ?? today;
      if (invoiceDate > today) throw new UserFacingError("The invoice date can't be in the future.");
      const { items, defaultGst } = await productsFor(tx, input.lines.map((l) => l.itemId));

      // Units: locked, and each must be Available in the selling firm.
      const wanted: { line: number; serial: string; itemId: string }[] = [];
      for (const [n, l] of input.lines.entries()) {
        const it = items.get(l.itemId);
        if (!it) throw new UserFacingError(`Line ${n + 1}: that product could not be found.`);
        if (it.hasSerials) {
          const list = [...new Set((l.serials ?? []).map(normalizeSerial).filter(Boolean))];
          if (!list.length) throw new UserFacingError(`Line ${n + 1} (${it.name}): scan or choose the units being sold.`);
          if (list.length !== (l.serials ?? []).filter(Boolean).length) throw new UserFacingError(`Line ${n + 1} (${it.name}): a serial number is on the line twice.`);
          wanted.push(...list.map((serial) => ({ line: n, serial, itemId: it.id })));
        } else {
          if (!l.qty || !(Number(l.qty) > 0)) throw new UserFacingError(`Line ${n + 1} (${it.name}): please enter the quantity.`);
        }
      }
      const unitRows = wanted.length
        ? await tx
            .select()
            .from(serialUnits)
            .where(sql`(${serialUnits.itemId}, ${serialUnits.serialNo}) in (${sql.join(wanted.map((w) => sql`(${w.itemId}::uuid, ${w.serial})`), sql`, `)})`)
        : [];
      const locked = await lockUnits(tx, unitRows.map((u) => u.id));
      const unitOf = (w: (typeof wanted)[number]) => locked.find((u) => u.itemId === w.itemId && u.serialNo === w.serial);
      for (const w of wanted) {
        const u = unitOf(w);
        if (!u) throw new UserFacingError(`${w.serial} is not a serial number of ${items.get(w.itemId)!.name}.`);
        const why = await unitNotAvailableReason(tx, u, seller.id);
        if (why) throw new UserFacingError(why);
      }

      const intraState = isIntraState(seller.stateCode, buyer.stateCode);
      let totals;
      try {
        totals = tradeTotals(
          input.lines.map((l) => {
            const it = items.get(l.itemId)!;
            const qty = it.hasSerials ? String(wanted.filter((w) => w.itemId === l.itemId && input.lines[w.line] === l).length) : l.qty!;
            return { qty, ratePaise: l.ratePaise, discountPaise: l.discountPaise ?? 0, gstPct: l.gstPct ?? it.gstPct ?? defaultGst };
          }),
          intraState,
        );
      } catch (e) {
        throw new UserFacingError(e instanceof Error ? e.message : "Please check the lines.");
      }

      await assertOpenMonth(tx, seller.id, invoiceDate, "This bill");
      const num = await nextFirmNumber(tx, seller, "SALE", invoiceDate);
      const [sale] = await tx
        .insert(sales)
        .values({
          ...termsColumns(await resolveTerms(tx, seller.id, "INTERFIRM_INVOICE", input.terms)),
          firmId: seller.id,
          kind: "INTERFIRM",
          status: "FINAL",
          invoiceNo: num.no,
          invoiceDate,
          buyerFirmId: buyer.id,
          buyer: { name: buyer.legalName, address: buyer.address, gstin: buyer.gstin, stateCode: buyer.stateCode },
          intraState,
          taxablePaise: totals.taxablePaise,
          discountPaise: totals.discountPaise,
          cgstPaise: totals.cgstPaise,
          sgstPaise: totals.sgstPaise,
          igstPaise: totals.igstPaise,
          roundOffPaise: totals.roundOffPaise,
          totalPaise: totals.totalPaise,
          note: input.note?.trim() || null,
          createdBy: input.by?.userId ?? null,
          createdByName: input.by?.name ?? null,
          finalisedAt: at,
          createdAt: at,
        })
        .returning();

      // The e-way bill, when this bill needs one (dispatch waits for its number).
      const ewb = await openEwbOnSave(tx, sale, { from: seller.stateCode, to: buyer.stateCode });
      // The e-invoice, when the selling firm needs them (dispatch waits for its IRN).
      await openEinvOnSave(tx, sale, buyer.gstin);

      for (const [n, t] of totals.lines.entries()) {
        const l = input.lines[n];
        const it = items.get(l.itemId)!;
        const lineUnits = wanted.filter((w) => w.line === n).map((w) => unitOf(w)!);
        const [row] = await tx
          .insert(saleLines)
          .values({
            saleId: sale.id,
            lineNo: n + 1,
            itemId: it.id,
            description: it.name,
            model: it.model,
            hsn: it.hsnCode,
            qty: t.qty,
            unit: it.unit,
            ratePaise: t.ratePaise,
            discountPaise: t.discountPaise,
            taxablePaise: t.taxablePaise,
            gstPct: t.gstPct,
            cgstPaise: t.cgstPaise,
            sgstPaise: t.sgstPaise,
            igstPaise: t.igstPaise,
            totalPaise: t.totalPaise,
            serials: lineUnits.map((u) => u.serialNo),
          })
          .returning();
        if (lineUnits.length) {
          await tx.insert(saleUnits).values(lineUnits.map((u) => ({ saleLineId: row.id, saleId: sale.id, unitId: u.id, kind: "INTERFIRM" as const })));
          await tx
            .update(serialUnits)
            .set({ status: "RESERVED", toFirmId: buyer.id, saleId: sale.id })
            .where(inArray(serialUnits.id, lineUnits.map((u) => u.id)));
          await addUnitEvents(
            tx,
            lineUnits.map((u) => u.id),
            { kind: "INTERFIRM_SOLD", firmId: seller.id, summary: `Interfirm sale from ${seller.shortName} to ${buyer.shortName}`, refType: "interfirm", refId: sale.id, refNo: num.no, restricted: { ratePaise: Math.round(t.taxablePaise / Number(t.qty)) }, byName: input.by?.name ?? null, at },
          );
        }
      }

      // The linked purchase, in the same transaction (a savepoint: if it fails, the sale still saves as "Linking failed").
      const link = await tryLink(tx, sale.id, input.by, { fail: opts.failLinkForTest });
      await reportActivity(tx, { area: "Interfirm", action: "finalised", summary: `Interfirm sale ${num.no}: ${seller.shortName} to ${buyer.shortName}${link.ok ? `, linked purchase ${link.purchaseNo}` : " (linking failed)"}`, entityType: "sale", entityId: sale.id });

      // "Finalise and dispatch" when an e-way bill is needed: finalised, and dispatch waits for the number.
      let dispatched: Awaited<ReturnType<typeof dispatchInTx>> | null = null;
      if (input.dispatch && !ewb.needed) dispatched = await dispatchInTx(tx, sale.id, input.dispatch, input.by, today, opts.dispatchAt ?? at);
      return { id: sale.id, invoiceNo: num.no, linked: link.ok, purchaseNo: link.ok ? link.purchaseNo : null, dispatched: !!dispatched, deliveryNo: dispatched?.deliveryNo ?? null, ewayBillNeeded: ewb.needed };
    }),
  );
}

/** Creates the buyer's purchase for an interfirm sale, unless it already exists. Posts nothing else. */
async function createLinkedPurchase(tx: Tx, saleId: string, by: By) {
  const sale = await lockSale(tx, saleId);
  const [have] = await tx.select().from(purchases).where(eq(purchases.sourceSaleId, sale.id));
  if (have) return have;
  const buyer = await resolveFirm(tx, sale.buyerFirmId);
  const num = await nextFirmNumber(tx, buyer, "PUR", sale.invoiceDate);
  const [p] = await tx
    .insert(purchases)
    .values({
      firmId: buyer.id,
      purchaseNo: num.no,
      purchaseDate: sale.invoiceDate,
      sellerFirmId: sale.firmId,
      supplierInvoiceNo: sale.invoiceNo,
      supplierInvoiceDate: sale.invoiceDate,
      sourceSaleId: sale.id,
      intraState: sale.intraState,
      taxablePaise: sale.taxablePaise,
      discountPaise: sale.discountPaise,
      cgstPaise: sale.cgstPaise,
      sgstPaise: sale.sgstPaise,
      igstPaise: sale.igstPaise,
      roundOffPaise: sale.roundOffPaise,
      totalPaise: sale.totalPaise,
      createdBy: by?.userId ?? null,
      createdByName: by?.name ?? null,
    })
    .returning();
  // Exactly the seller's lines: the buyer's purchase rate is the seller's interfirm rate.
  const lines = await tx.select().from(saleLines).where(eq(saleLines.saleId, sale.id)).orderBy(asc(saleLines.lineNo));
  if (lines.length)
    await tx.insert(purchaseLines).values(
      lines.map((l) => {
        const copy: Partial<typeof l> = { ...l };
        delete copy.id;
        delete copy.saleId;
        return { ...(copy as Omit<typeof l, "id" | "saleId">), purchaseId: p.id };
      }),
    );
  await tx.update(sales).set({ linkedPurchaseId: p.id, linkStatus: "OK", linkError: null }).where(eq(sales.id, sale.id));
  return p;
}

async function tryLink(tx: Tx, saleId: string, by: By, o: { fail?: boolean } = {}): Promise<{ ok: true; purchaseNo: string } | { ok: false; error: string }> {
  try {
    const p = await tx.transaction(async (sp) => {
      if (o.fail) throw new UserFacingError("Test: the linked purchase could not be made.");
      return createLinkedPurchase(sp, saleId, by);
    });
    return { ok: true, purchaseNo: p.purchaseNo };
  } catch (e) {
    const error = e instanceof UserFacingError ? e.message : "The buyer firm's purchase could not be made.";
    await tx.update(sales).set({ linkStatus: "FAILED", linkError: error }).where(eq(sales.id, saleId));
    return { ok: false, error };
  }
}

/** "Linking failed: retry": makes only the missing linked purchase. */
export async function retryInterfirmLink(db: DB | Tx, saleId: string, opts: { by?: By; requestKey?: string | null } = {}) {
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "interfirm-link", async () => {
      const sale = await lockSale(tx, saleId);
      if (sale.status !== "FINAL") throw new UserFacingError("Finalise the sale first.");
      const p = await createLinkedPurchase(tx, sale.id, opts.by);
      await reportActivity(tx, { area: "Interfirm", action: "linked", summary: `Interfirm sale ${sale.invoiceNo}: linked purchase ${p.purchaseNo}`, entityType: "sale", entityId: sale.id });
      return { purchaseId: p.id, purchaseNo: p.purchaseNo };
    }),
  );
}

async function dispatchInTx(tx: Tx, saleId: string, d: DispatchInput, by: By, today: string, at: Date = new Date()) {
  const sale = await lockSale(tx, saleId);
  if (sale.status !== "FINAL") throw new UserFacingError("Finalise the sale before dispatching it.");
  if (sale.dispatchedAt) throw new UserFacingError(`This sale was already dispatched on ${formatDate(sale.dispatchedAt.toISOString().slice(0, 10))}.`);
  if (await einvBlocksDispatch(tx, sale.id)) throw new UserFacingError(EINV_DISPATCH_BLOCKED);
  if (await ewbBlocksDispatch(tx, sale.id)) throw new UserFacingError(DISPATCH_BLOCKED);
  const seller = await resolveFirm(tx, sale.firmId);
  const buyer = await resolveFirm(tx, sale.buyerFirmId);
  const lines = await tx.select().from(saleLines).where(eq(saleLines.saleId, sale.id)).orderBy(asc(saleLines.lineNo));
  const su = await tx.select().from(saleUnits).where(eq(saleUnits.saleId, sale.id));
  const units = await lockUnits(tx, su.map((x) => x.unitId));
  for (const u of units) {
    if (u.status !== "RESERVED" || u.saleId !== sale.id) throw new UserFacingError(`${u.serialNo} is no longer reserved for this sale.`);
  }
  // Seller: out of Available. Buyer: into In transit.
  const out = await stockOut(tx, seller, { docDate: today, note: `Interfirm sale ${sale.invoiceNo} to ${buyer.shortName}`, lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty })) });
  await addTransitFor(tx, buyer.id, lines.map((l) => ({ itemId: l.itemId, qty: l.qty })));
  const deliveryNo = d.deliveryNo?.trim() || (await nextFirmNumber(tx, seller, "DN", today)).no;
  await tx.update(sales).set({ dispatchedAt: at, dispatchDocId: out.id, vehicleNo: d.vehicleNo?.trim() || null, driverName: d.driverName?.trim() || null, deliveryNo }).where(eq(sales.id, sale.id));
  if (units.length) {
    await tx.update(serialUnits).set({ status: "IN_TRANSIT" }).where(inArray(serialUnits.id, units.map((u) => u.id)));
    await addUnitEvents(
      tx,
      units.map((u) => u.id),
      { kind: "DISPATCHED", firmId: seller.id, summary: `Dispatched to ${buyer.shortName}${d.vehicleNo ? ` (vehicle ${d.vehicleNo.trim()})` : ""}`, refType: "interfirm", refId: sale.id, refNo: deliveryNo, byName: by?.name ?? null, at },
    );
  }
  await reportActivity(tx, { area: "Interfirm", action: "dispatched", summary: `Interfirm sale ${sale.invoiceNo} dispatched to ${buyer.shortName} (${deliveryNo})`, entityType: "sale", entityId: sale.id });
  return { deliveryNo, stockDocNo: out.docNo };
}

export async function dispatchInterfirmSale(db: DB | Tx, saleId: string, d: DispatchInput, opts: { by?: By; requestKey?: string | null; today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  return db.transaction(async (tx) => once(tx, opts.requestKey, "interfirm-dispatch", async () => ({ id: saleId, ...(await dispatchInTx(tx, saleId, d, opts.by, today, opts.at)) })));
}

export interface ReceiveShipmentInput {
  saleId: string;
  /** The buyer firm doing the receiving (the firm on screen). */
  firmId: string;
  /** Units that arrived (serial numbers or unit ids). */
  serials?: string[];
  /** Quantity products that arrived, by sale line id. */
  qty?: { saleLineId: number; qty: string }[];
  by?: By;
  requestKey?: string | null;
}

/**
 * Receive stock (buyer firm): the units and quantities that arrived become Available; the rest
 * stay In transit. Receiving the same unit again changes nothing.
 */
export async function receiveShipment(db: DB | Tx, input: ReceiveShipmentInput, opts: { today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  const at = opts.at ?? new Date();
  return db.transaction(async (tx) =>
    once(tx, input.requestKey, "interfirm-receive", async () => {
      const sale = await lockSale(tx, input.saleId);
      if (sale.buyerFirmId !== input.firmId) throw new UserFacingError("This shipment is for another firm.");
      if (!sale.dispatchedAt) throw new UserFacingError("This interfirm sale hasn't been dispatched yet.");
      const buyer = await resolveFirm(tx, input.firmId);
      const seller = await resolveFirm(tx, sale.firmId);
      const lines = await tx.select().from(saleLines).where(eq(saleLines.saleId, sale.id)).orderBy(asc(saleLines.lineNo));
      const su = await tx.select().from(saleUnits).where(eq(saleUnits.saleId, sale.id));
      const units = await lockUnits(tx, su.map((x) => x.unitId));
      const before = await tx.select().from(shipmentReceipts).where(eq(shipmentReceipts.saleId, sale.id));

      const want = [...new Set((input.serials ?? []).map(normalizeSerial).filter(Boolean))];
      const already: string[] = [];
      const take: typeof units = [];
      for (const s of want) {
        const u = units.find((x) => x.serialNo === s || x.id === s);
        if (!u) {
          const [other] = await tx.select().from(serialUnits).where(eq(serialUnits.serialNo, s)).limit(1);
          throw new UserFacingError(other ? `${s} is not on this shipment (${sale.invoiceNo}).` : `No unit has the serial number ${s}.`);
        }
        const r = before.find((b) => b.unitId === u.id);
        if (!r && su.find((x) => x.unitId === u.id)?.returned) throw new UserFacingError(`${u.serialNo} was sent back to ${seller.shortName} on a credit note, so it isn't coming.`);
        if (r) already.push(`${u.serialNo} already received on ${formatDate(r.receivedAt.toISOString().slice(0, 10))}`);
        else take.push(u);
      }
      const qtyIn: { line: (typeof lines)[number]; qty: Decimal }[] = [];
      for (const q of input.qty ?? []) {
        const line = lines.find((l) => l.id === q.saleLineId);
        if (!line || line.serials.length) throw new UserFacingError("One of the lines is not on this shipment.");
        const n = new Decimal(q.qty || 0);
        if (n.isZero()) continue;
        if (n.lt(0)) throw new UserFacingError(`${line.description}: the quantity can't be below zero.`);
        const got = before.filter((b) => b.saleLineId === line.id).reduce((a, b) => a.add(b.qty), new Decimal(0));
        const back = await sentBack(tx, sale.id, line.id);
        const left = new Decimal(line.qty).sub(got).sub(back);
        if (n.gt(left)) throw new UserFacingError(left.isZero() ? `${line.description}: all ${new Decimal(line.qty).toNumber()} already received.` : `${line.description}: only ${left.toNumber()} still to receive.`);
        qtyIn.push({ line, qty: n });
      }
      if (!take.length && !qtyIn.length) {
        if (already.length) return { id: sale.id, received: 0, already, message: `${already.join(". ")}. Nothing changed.`, ...(await progress(tx, sale.id)) };
        throw new UserFacingError("Scan or tick what arrived first.");
      }

      // Stock: out of In transit, into Available, at the interfirm rate (the buyer's purchase rate).
      const perItem = new Map<string, { qty: Decimal; value: Decimal }>();
      const add = (line: (typeof lines)[number], q: Decimal) => {
        const rate = new Decimal(line.taxablePaise).dividedBy(line.qty);
        const cur = perItem.get(line.itemId) ?? { qty: new Decimal(0), value: new Decimal(0) };
        perItem.set(line.itemId, { qty: cur.qty.add(q), value: cur.value.add(rate.times(q)) });
      };
      for (const u of take) add(lines.find((l) => su.some((x) => x.unitId === u.id && x.saleLineId === l.id))!, new Decimal(1));
      for (const q of qtyIn) add(q.line, q.qty);
      const doc = await stockIn(tx, buyer, {
        docDate: today,
        note: `Received from ${seller.shortName}: interfirm sale ${sale.invoiceNo}`,
        fromTransit: true,
        lines: [...perItem].map(([itemId, v]) => ({ itemId, qty: v.qty.toFixed(3), rate: v.value.dividedBy(v.qty).dividedBy(100).toFixed(4) })),
      });
      for (const u of take) {
        const lineId = su.find((x) => x.unitId === u.id)!.saleLineId;
        const line = lines.find((l) => l.id === lineId)!;
        await tx.insert(shipmentReceipts).values({ saleId: sale.id, saleLineId: lineId, unitId: u.id, qty: "1", stockDocId: doc.id, receivedByName: input.by?.name ?? null, receivedAt: at });
        await tx
          .update(serialUnits)
          .set({ status: "AVAILABLE", firmId: buyer.id, toFirmId: null, saleId: null, costPaise: new Decimal(line.taxablePaise).dividedBy(line.qty).toDecimalPlaces(0).toNumber() })
          .where(eq(serialUnits.id, u.id));
      }
      for (const q of qtyIn) await tx.insert(shipmentReceipts).values({ saleId: sale.id, saleLineId: q.line.id, unitId: null, qty: q.qty.toFixed(3), stockDocId: doc.id, receivedByName: input.by?.name ?? null, receivedAt: at });
      if (take.length) {
        await addUnitEvents(
          tx,
          take.map((u) => u.id),
          { kind: "RECEIVED", firmId: buyer.id, summary: `Received at ${buyer.shortName}`, refType: "stock", refId: doc.id, refNo: doc.docNo, byName: input.by?.name ?? null, at },
        );
      }
      const p = await progress(tx, sale.id);
      await reportActivity(tx, { area: "Interfirm", action: "received", summary: `Received ${take.length + qtyIn.length} line(s) of ${sale.invoiceNo} at ${buyer.shortName} (${p.receivedText})`, entityType: "sale", entityId: sale.id });
      return { id: sale.id, received: take.length + qtyIn.reduce((a, q) => a + q.qty.toNumber(), 0), already, stockDocNo: doc.docNo, message: `${[take.map((u) => u.serialNo).join(", "), ...qtyIn.map((q) => `${q.qty.toNumber()} ${q.line.unit} ${q.line.description}`)].filter(Boolean).join(", ")} received. ${p.receivedText}.`, ...p };
    }),
  );
}

/** "1 of 2 received" for a shipment (units and quantities together). */
/** Quantity of a line sent back to the seller (credit note) before it reached the buyer. */
async function sentBack(tx: Tx | DB, saleId: string, saleLineId: number) {
  const r = await tx.execute<{ n: string }>(sql`select coalesce(sum(l.qty), 0) as n from trade_note_lines l join trade_notes n on n.id = l.note_id where n.sale_id = ${saleId} and n.kind = 'RETURN' and l.sale_line_id = ${saleLineId}`);
  return new Decimal(r.rows[0].n);
}

export async function progress(tx: Tx | DB, saleId: string) {
  const r = await tx.execute<{ sent: string; got: string }>(sql`
    select (select coalesce(sum(qty), 0) from sale_lines where sale_id = ${saleId})
      - (select coalesce(sum(l.qty), 0) from trade_note_lines l join trade_notes n on n.id = l.note_id where n.sale_id = ${saleId} and n.kind = 'RETURN') as sent,
      (select coalesce(sum(qty), 0) from shipment_receipts where sale_id = ${saleId}) as got`);
  const sent = Number(r.rows[0].sent);
  const got = Number(r.rows[0].got);
  return { sent, got, complete: got >= sent, receivedText: `${got} of ${sent} received` };
}
