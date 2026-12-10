/**
 * Parts used on service visits, the paid service bill, and claims to the maker.
 * - Parts are taken out of the firm's stock once, when the visit is marked done (stock-writer).
 *   A part without enough stock is left off (the visit still saves) for the office to sort out.
 * - Free (warranty) or Customer pays comes from the unit's warranty; the Branch manager or Owner can
 *   change it with a reason until a service bill is made.
 * - "Make service bill": a normal GST invoice in the firm's sales series for the Customer pays parts
 *   and an optional service charge. It never takes the parts out of stock again, and earns no points.
 * - "Make claim" (to the maker) for the Free parts: Draft, Sent, Settled (credit from the maker).
 * Free of Next.js imports so scripts and tests can use it.
 */
import Decimal from "decimal.js";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { linesTotal, type PaymentLine } from "../lib/payment-modes";
import { formatINRShort } from "../lib/pricing";
import { partInfo, partPays, type PartPays } from "../lib/service";
import { todayInIndia } from "../lib/tickets";
import { tradeTotals } from "../lib/trade/calc";
import { isIntraState, stateFromGstin } from "../lib/firms";
import { partStatus } from "../lib/warranty";
import { assertOpenMonth } from "./bill-due";
import { useBookingOnSale } from "./booking-amount-writer";
import type { DB, Tx } from "./client";
import { openEinvOnSave } from "./einvoice-writer";
import { nextFirmNumber } from "./firm-writer";
import { once } from "./request-key";
import { UserFacingError } from "./quote-writer";
import { overpaidMessage, postReceipt } from "./receipt-writer";
import { customers, firms, invItems, invMovements, invStock, purchases, saleLines, sales, serialUnits, serviceVisitParts, serviceVisits, warranties, warrantyClaims, type ServiceVisit } from "./schema";
import { stockOut } from "./stock-writer";
import { resolveTerms, termsColumns, type TermsChoice } from "./terms-writer";

type By = { userId?: string | null; name?: string | null };
const D = (v: Decimal.Value) => new Decimal(v);

export interface PartUse {
  itemId: string;
  qty: number;
}

/** The warranty parts Active on the unit today (for Free or Customer pays). */
async function activeWarrantyParts(tx: Tx, visit: ServiceVisit, today: string) {
  if (!visit.unitId) return [];
  const [w] = await tx.select().from(warranties).where(and(eq(warranties.unitId, visit.unitId), isNull(warranties.endedOn)));
  return (w?.parts ?? []).filter((p) => partStatus(p, today).state === "ACTIVE").map((p) => p.part);
}

/**
 * Inside Mark done's transaction: takes the parts out of the visit firm's stock and saves them.
 * Returns the parts left off for lack of stock (plain names), so the screen can say so.
 */
export async function usePartsOnVisit(tx: Tx, visit: ServiceVisit, parts: PartUse[], today: string) {
  const want = new Map<string, number>();
  for (const p of parts) if (Number.isInteger(p.qty) && p.qty > 0 && p.qty <= 99) want.set(p.itemId, (want.get(p.itemId) ?? 0) + p.qty);
  if (!want.size) return { used: [] as string[], skipped: [] as string[] };
  const items = await tx.select().from(invItems).where(inArray(invItems.id, [...want.keys()]));
  const stock = await tx.select().from(invStock).where(and(eq(invStock.firmId, visit.firmId), inArray(invStock.itemId, [...want.keys()])));
  const ok: { item: (typeof items)[number]; qty: number }[] = [];
  const skipped: string[] = [];
  for (const [itemId, qty] of want) {
    const item = items.find((i) => i.id === itemId);
    if (!item || item.hasSerials) continue;
    const have = D(stock.find((x) => x.itemId === itemId)?.qtyOnHand ?? 0);
    if (have.lt(qty)) skipped.push(`${item.name} (only ${have.toNumber()} in stock)`);
    else ok.push({ item, qty });
  }
  if (!ok.length) return { used: [], skipped };
  const [firm] = await tx.select().from(firms).where(eq(firms.id, visit.firmId));
  const doc = await stockOut(tx, firm, { docDate: today, note: `Used in service visit ${visit.visitNo}`, lines: ok.map((o) => ({ itemId: o.item.id, qty: String(o.qty) })) });
  const moves = await tx.select({ itemId: invMovements.itemId, value: invMovements.value }).from(invMovements).where(eq(invMovements.documentId, doc.id));
  const active = await activeWarrantyParts(tx, visit, today);
  await tx.insert(serviceVisitParts).values(
    ok.map((o) => {
      const info = partInfo(o.item.name);
      return {
        visitId: visit.id,
        itemId: o.item.id,
        name: o.item.name,
        qty: String(o.qty),
        pays: partPays(visit.visitType, info.warrantyPart, active),
        warrantyPart: info.warrantyPart,
        ratePaise: o.item.sellingPricePaise ?? 0,
        gstPct: o.item.gstPct ?? "18",
        costPaise: moves.filter((m) => m.itemId === o.item.id).reduce((a, m) => a + Number(m.value), 0),
      };
    }),
  );
  await tx.update(serviceVisits).set({ partsDocId: doc.id }).where(eq(serviceVisits.id, visit.id));
  return { used: ok.map((o) => `${o.qty} × ${o.item.name}`), skipped };
}

/** Branch manager or Owner: "Customer pays" ↔ "Free (warranty)", with a reason, before a service bill is made. */
export async function setPartPays(db: DB, partId: number, pays: PartPays, reasonText: string, opts: { by?: By } = {}) {
  const reason = reasonText.trim().replace(/\s+/g, " ").slice(0, 300);
  if (reason.length < 3) throw new UserFacingError("Please write the reason.");
  if (pays !== "FREE" && pays !== "CUSTOMER") throw new UserFacingError("Please choose Free (warranty) or Customer pays.");
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(serviceVisitParts).where(eq(serviceVisitParts.id, partId)).for("update");
    if (!p) throw new UserFacingError("This part could not be found.");
    const [v] = await tx.select().from(serviceVisits).where(eq(serviceVisits.id, p.visitId)).for("update");
    if (v.serviceBillId) throw new UserFacingError("The service bill is already made, so this can't change. Use a credit note on the bill instead.");
    const [claim] = await tx.select({ no: warrantyClaims.claimNo }).from(warrantyClaims).where(eq(warrantyClaims.visitId, v.id));
    if (claim) throw new UserFacingError(`Claim ${claim.no} is already made for this visit, so this can't change.`);
    await tx.update(serviceVisitParts).set({ pays, changeReason: reason, changedByName: opts.by?.name ?? null }).where(eq(serviceVisitParts.id, p.id));
    await reportActivity(tx, { area: "Service", action: "part changed", summary: `${v.visitNo}: ${p.name} now ${pays === "FREE" ? "Free (warranty)" : "Customer pays"} (${reason})`, entityType: "service_visit", entityId: v.id });
    return { id: p.id };
  });
}

/** The non-stock "Service charge" item (SAC 998719, 18% GST: a sample, to confirm with the CA). Made once. */
export async function serviceChargeItem(tx: Tx | DB) {
  const [it] = await tx.select().from(invItems).where(eq(invItems.code, "SERVICE-CHARGE"));
  if (it) return it;
  const [unit] = await tx.execute<{ id: string }>(sql`select id from inv_units order by name limit 1`).then((r) => r.rows);
  const [cat] = await tx.execute<{ id: string }>(sql`select id from inv_categories order by name limit 1`).then((r) => r.rows);
  const [made] = await tx.insert(invItems).values({ code: "SERVICE-CHARGE", name: "Service charge", categoryId: cat.id, unitId: unit.id, hsnCode: "998719", gstUnit: "OTH", gstPct: "18", isActive: false, hasSerials: false, sellingPricePaise: 0 }).returning();
  return made;
}

export interface ServiceBillInput {
  /** Service charge before GST (paise), optional. */
  serviceChargePaise?: number | null;
  payments?: PaymentLine[] | null;
  useBookingPaise?: number | null;
  terms?: TermsChoice | null;
}

/** "Make service bill" on a done visit: Customer pays parts at their selling price, plus a service charge. */
export async function makeServiceBill(db: DB, visitId: string, v: ServiceBillInput, opts: { by?: By; requestKey?: string | null; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "service-bill", async () => {
      const [visit] = await tx.select().from(serviceVisits).where(eq(serviceVisits.id, visitId)).for("update");
      if (!visit || visit.status !== "DONE") throw new UserFacingError("Mark the visit done first.");
      if (visit.serviceBillId) throw new UserFacingError("The service bill for this visit is already made.");
      if (!visit.customerId) throw new UserFacingError("This visit has no customer.");
      const parts = (await tx.select().from(serviceVisitParts).where(eq(serviceVisitParts.visitId, visit.id))).filter((p) => p.pays === "CUSTOMER");
      const charge = Math.max(0, v.serviceChargePaise ?? 0);
      if (!Number.isInteger(charge)) throw new UserFacingError("Please enter the service charge in rupees.");
      if (!parts.length && !charge) throw new UserFacingError("Nothing to bill: no Customer pays parts and no service charge.");
      const [firm] = await tx.select().from(firms).where(eq(firms.id, visit.firmId));
      const [cust] = await tx.select().from(customers).where(eq(customers.id, visit.customerId));
      await assertOpenMonth(tx, firm.id, today, "This bill");
      const intraState = isIntraState(firm.stateCode, stateFromGstin(cust.gstin) ?? firm.stateCode);
      const sc = charge ? await serviceChargeItem(tx) : null;
      const rows = [
        ...parts.map((p) => ({ itemId: p.itemId, description: p.name, hsn: null as string | null, unit: "nos", qty: p.qty, ratePaise: p.ratePaise, gstPct: p.gstPct })),
        ...(sc ? [{ itemId: sc.id, description: "Service charge", hsn: "998719", unit: "nos", qty: "1", ratePaise: charge, gstPct: "18" }] : []),
      ];
      const items = await tx.select().from(invItems).where(inArray(invItems.id, rows.map((r) => r.itemId)));
      const totals = tradeTotals(rows.map((r) => ({ qty: r.qty, ratePaise: r.ratePaise, discountPaise: 0, gstPct: r.gstPct })), intraState);
      const booking = Math.max(0, v.useBookingPaise ?? 0);
      if (booking > totals.totalPaise) throw new UserFacingError("The booking amount used can be at most the bill total.");
      if (v.payments?.length && linesTotal(v.payments) > totals.totalPaise - booking) throw new UserFacingError(overpaidMessage(totals.totalPaise - booking));
      const num = await nextFirmNumber(tx, firm, "SALE", today);
      const [sale] = await tx
        .insert(sales)
        .values({
          ...termsColumns(await resolveTerms(tx, firm.id, "TAX_INVOICE", v.terms)),
          firmId: firm.id,
          kind: "RETAIL",
          status: "FINAL",
          invoiceNo: num.no,
          invoiceDate: today,
          customerId: cust.id,
          buyer: { name: cust.companyName, mobile: cust.mobile ?? cust.pocPhone, village: cust.village, address: [cust.addressLine1, cust.taluka, cust.district].filter(Boolean).join(", "), gstin: cust.gstin, stateCode: cust.stateCode },
          intraState,
          taxablePaise: totals.taxablePaise,
          discountPaise: totals.discountPaise,
          cgstPaise: totals.cgstPaise,
          sgstPaise: totals.sgstPaise,
          igstPaise: totals.igstPaise,
          roundOffPaise: totals.roundOffPaise,
          totalPaise: totals.totalPaise,
          note: `Service bill for visit ${visit.visitNo}`,
          deliveryDate: today,
          createdBy: opts.by?.userId ?? null,
          createdByName: opts.by?.name ?? null,
        })
        .returning();
      await tx.insert(saleLines).values(
        totals.lines.map((t, n) => {
          const it = items.find((i) => i.id === rows[n].itemId);
          return { saleId: sale.id, lineNo: n + 1, itemId: rows[n].itemId, description: rows[n].description, model: it?.model ?? null, hsn: rows[n].hsn ?? it?.hsnCode ?? null, qty: t.qty, unit: rows[n].unit, ratePaise: t.ratePaise, discountPaise: t.discountPaise, taxablePaise: t.taxablePaise, gstPct: t.gstPct, cgstPaise: t.cgstPaise, sgstPaise: t.sgstPaise, igstPaise: t.igstPaise, totalPaise: t.totalPaise, serials: [] };
        }),
      );
      await openEinvOnSave(tx, sale, cust.gstin);
      await tx.update(serviceVisits).set({ serviceBillId: sale.id }).where(eq(serviceVisits.id, visit.id));
      const used = booking ? await useBookingOnSale(tx, { firmId: firm.id, customerId: cust.id, saleId: sale.id, invoiceNo: num.no, amountPaise: booking, date: today, by: opts.by }) : 0;
      const receipt = v.payments?.length ? await postReceipt(tx, { firm, saleId: sale.id, duePaise: totals.totalPaise - used, label: num.no }, { lines: v.payments, receivedOn: today }, { by: opts.by, today }) : null;
      await reportActivity(tx, { area: "Sales", action: "service bill", summary: `Service bill ${num.no} for visit ${visit.visitNo}: ${formatINRShort(totals.totalPaise)}`, entityType: "sale", entityId: sale.id });
      return { id: sale.id, invoiceNo: num.no, totalPaise: totals.totalPaise, receiptNo: receipt?.receiptNo ?? null };
    }),
  );
}

// ---- Claims to the maker -------------------------------------------------------------------------

export async function makeClaim(db: DB, visitId: string, opts: { by?: By; requestKey?: string | null; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "warranty-claim", async () => {
      const [visit] = await tx.select().from(serviceVisits).where(eq(serviceVisits.id, visitId)).for("update");
      if (!visit || visit.status !== "DONE") throw new UserFacingError("Mark the visit done first.");
      const [already] = await tx.select({ no: warrantyClaims.claimNo }).from(warrantyClaims).where(eq(warrantyClaims.visitId, visit.id));
      if (already) throw new UserFacingError(`Claim ${already.no} is already made for this visit.`);
      const free = (await tx.select().from(serviceVisitParts).where(eq(serviceVisitParts.visitId, visit.id))).filter((p) => p.pays === "FREE");
      if (!free.length) throw new UserFacingError("No parts on this visit were free under warranty.");
      const [unit] = visit.unitId ? await tx.select().from(serialUnits).where(eq(serialUnits.id, visit.unitId)) : [];
      const [pur] = unit?.purchaseId ? await tx.select({ supplierId: purchases.supplierId }).from(purchases).where(eq(purchases.id, unit.purchaseId)) : [];
      const [w] = visit.unitId ? await tx.select({ start: warranties.startDate }).from(warranties).where(eq(warranties.unitId, visit.unitId)) : [];
      const [firm] = await tx.select().from(firms).where(eq(firms.id, visit.firmId));
      const num = await nextFirmNumber(tx, firm, "WC", today);
      const parts = free.map((p) => ({ itemId: p.itemId, name: p.name, qty: p.qty, costPaise: p.costPaise }));
      const [c] = await tx
        .insert(warrantyClaims)
        .values({ firmId: firm.id, claimNo: num.no, claimDate: today, visitId: visit.id, supplierId: pur?.supplierId ?? null, serialNo: visit.serialNo, itemId: visit.itemId, deliveryDate: w?.start ?? null, problem: [visit.complaint, visit.workDone].filter(Boolean).join(". Work done: "), parts, totalCostPaise: parts.reduce((a, p) => a + p.costPaise, 0), createdByName: opts.by?.name ?? null })
        .returning();
      await reportActivity(tx, { area: "Warranty", action: "claim", summary: `Claim ${num.no} to the maker for visit ${visit.visitNo} (${visit.serialNo ?? ""})`, entityType: "warranty_claim", entityId: c.id });
      return { id: c.id, claimNo: num.no };
    }),
  );
}

/** Draft → Sent → Settled (credit from the maker, with its credit note number). */
export async function moveClaim(db: DB, claimId: string, to: "SENT" | "SETTLED", v: { creditPaise?: number | null; makerCreditNoteNo?: string | null } = {}, opts: { by?: By } = {}) {
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(warrantyClaims).where(eq(warrantyClaims.id, claimId)).for("update");
    if (!c) throw new UserFacingError("This claim could not be found.");
    if (to === "SENT") {
      if (c.status !== "DRAFT") throw new UserFacingError(`${c.claimNo} was already sent.`);
      await tx.update(warrantyClaims).set({ status: "SENT", sentAt: new Date() }).where(eq(warrantyClaims.id, c.id));
    } else {
      if (c.status === "SETTLED") throw new UserFacingError(`${c.claimNo} is already settled.`);
      const credit = v.creditPaise ?? 0;
      if (!Number.isInteger(credit) || credit < 0) throw new UserFacingError("Please enter the credit from the maker.");
      await tx.update(warrantyClaims).set({ status: "SETTLED", settledAt: new Date(), creditPaise: credit, makerCreditNoteNo: v.makerCreditNoteNo?.trim().slice(0, 40) || null }).where(eq(warrantyClaims.id, c.id));
    }
    await reportActivity(tx, { area: "Warranty", action: to === "SENT" ? "claim sent" : "claim settled", summary: `${c.claimNo} ${to === "SENT" ? "sent to the maker" : `settled: credit ${formatINRShort(v.creditPaise ?? 0)}${v.makerCreditNoteNo ? ` (${v.makerCreditNoteNo})` : ""}`} by ${opts.by?.name ?? "someone"}`, entityType: "warranty_claim", entityId: c.id });
    return { id: c.id, claimNo: c.claimNo };
  });
}
