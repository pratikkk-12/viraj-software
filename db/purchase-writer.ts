/**
 * Supplier purchases: the purchase record (lines with GST), its Stock received record, and one
 * serial unit per unit received for products with serial numbers. All in one transaction.
 * Kept free of Next.js imports so scripts and tests can use it.
 */
import Decimal from "decimal.js";
import { eq, inArray } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { isIntraState, stateFromGstin } from "../lib/firms";
import { duplicateSerials, normalizeSerial, serialProblem } from "../lib/serials";
import { tradeTotals } from "../lib/trade/calc";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { resolveFirm } from "./firm-writer";
import { once } from "./request-key";
import { UserFacingError } from "./quote-writer";
import { invItems, invSuppliers, invUnits, purchaseLines, purchases, serialUnits, settings } from "./schema";
import { receiveStock } from "./stock-writer";
import { addUnitEvents } from "./unit-writer";

export interface PurchaseLineInput {
  itemId: string;
  qty: string;
  /** Rate per unit before GST, in paise. */
  ratePaise: number;
  discountPaise?: number;
  /** Empty: the product's GST rate (or the Settings rate). */
  gstPct?: string | number | null;
  /** Products with serial numbers: exactly one distinct serial number per unit. */
  serials?: string[];
}

export interface SupplierPurchaseInput {
  firmId?: string | null;
  supplierId: string;
  supplierInvoiceNo: string;
  supplierInvoiceDate: string;
  purchaseDate?: string;
  fileId?: string | null;
  note?: string | null;
  lines: PurchaseLineInput[];
  by?: { userId?: string | null; name?: string | null; teamMemberId?: string | null };
  requestKey?: string | null;
}

/** Product names and GST rates for lines (the product's own rate, else Settings). */
export async function productsFor(tx: Tx | DB, itemIds: string[]) {
  const rows = await tx
    .select({ i: invItems, unit: invUnits.name })
    .from(invItems)
    .innerJoin(invUnits, eq(invUnits.id, invItems.unitId))
    .where(inArray(invItems.id, [...new Set(itemIds)]));
  const [set] = await tx.select({ gst: settings.gstPct }).from(settings).where(eq(settings.id, 1));
  return { items: new Map(rows.map((r) => [r.i.id, { ...r.i, unit: r.unit }])), defaultGst: set?.gst ?? "18" };
}

/** Checks the serial numbers of one line: one per unit, no repeats, written properly. */
export function checkLineSerials(where: string, qty: string, serials: string[] | undefined): string[] {
  const n = new Decimal(qty);
  if (!n.isInteger()) throw new UserFacingError(`${where}: items with serial numbers are counted in whole units.`);
  const list = (serials ?? []).map(normalizeSerial).filter(Boolean);
  for (const s of serials ?? []) {
    const p = serialProblem(s);
    if (p && s.trim()) throw new UserFacingError(`${where}: ${p}`);
  }
  const dup = duplicateSerials(list);
  if (dup.length) throw new UserFacingError(`${where}: ${dup.join(", ")} ${dup.length === 1 ? "is" : "are"} entered twice.`);
  if (list.length !== n.toNumber()) throw new UserFacingError(`${where}: ${n.toNumber()} ${n.eq(1) ? "unit needs" : "units need"} ${n.toNumber()} serial ${n.eq(1) ? "number" : "numbers"}, one for each (${list.length} entered).`);
  return list;
}

export async function createSupplierPurchase(db: DB | Tx, input: SupplierPurchaseInput, opts: { today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  return db.transaction(async (tx) =>
    once(tx, input.requestKey, "purchase", async () => {
      const firm = await resolveFirm(tx, input.firmId);
      const [sup] = await tx.select().from(invSuppliers).where(eq(invSuppliers.id, input.supplierId));
      if (!sup) throw new UserFacingError("Please choose the supplier.");
      const billNo = input.supplierInvoiceNo?.trim();
      if (!billNo) throw new UserFacingError("Please enter the supplier's invoice number.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.supplierInvoiceDate ?? "")) throw new UserFacingError("Please enter the supplier's invoice date.");
      if (input.supplierInvoiceDate > today) throw new UserFacingError("The supplier's invoice date can't be in the future.");
      if (!input.lines.length) throw new UserFacingError("Please add at least one product.");
      const purchaseDate = input.purchaseDate ?? today;

      const { items, defaultGst } = await productsFor(tx, input.lines.map((l) => l.itemId));
      const intraState = isIntraState(firm.stateCode, stateFromGstin(sup.gstin));
      const serialsByLine: string[][] = [];
      for (const [n, l] of input.lines.entries()) {
        const it = items.get(l.itemId);
        if (!it) throw new UserFacingError(`Line ${n + 1}: that product could not be found. Please refresh the page.`);
        serialsByLine.push(it.hasSerials ? checkLineSerials(`Line ${n + 1} (${it.name})`, l.qty, l.serials) : []);
        if (!it.hasSerials && l.serials?.length) throw new UserFacingError(`Line ${n + 1} (${it.name}): this product is counted by quantity, so it has no serial numbers.`);
      }
      // Serial numbers are unique per product across the whole group.
      for (const [n, l] of input.lines.entries()) {
        const list = serialsByLine[n];
        if (!list.length) continue;
        const clash = await tx.select({ s: serialUnits.serialNo }).from(serialUnits).where(eq(serialUnits.itemId, l.itemId)).then((r) => r.map((x) => x.s).filter((s) => list.includes(s)));
        if (clash.length) throw new UserFacingError(`Line ${n + 1} (${items.get(l.itemId)!.name}): ${clash.join(", ")} ${clash.length === 1 ? "is" : "are"} already recorded. Each serial number can be used once.`);
      }
      const all = serialsByLine.flatMap((list, n) => list.map((s) => `${input.lines[n].itemId}:${s}`));
      if (new Set(all).size !== all.length) throw new UserFacingError("The same serial number is on two lines of the same product.");

      let totals;
      try {
        totals = tradeTotals(
          input.lines.map((l) => ({ qty: l.qty, ratePaise: l.ratePaise, discountPaise: l.discountPaise ?? 0, gstPct: l.gstPct ?? items.get(l.itemId)!.gstPct ?? defaultGst })),
          intraState,
        );
      } catch (e) {
        throw new UserFacingError(e instanceof Error ? e.message : "Please check the lines.");
      }

      // Stock received: at the taxable rate per unit (what the stock cost, before GST).
      const stock = await receiveStock(
        tx,
        {
          firmId: firm.id,
          supplierId: sup.id,
          supplierBillNo: billNo,
          supplierBillDate: input.supplierInvoiceDate,
          fileId: input.fileId ?? null,
          doneBy: input.by?.teamMemberId ?? null,
          note: input.note ?? null,
          docDate: purchaseDate,
          lines: totals.lines.map((t, n) => ({ itemId: input.lines[n].itemId, qty: t.qty, rate: new Decimal(t.taxablePaise).dividedBy(t.qty).dividedBy(100).toFixed(4) })),
        },
        { today },
      );

      const [p] = await tx
        .insert(purchases)
        .values({
          firmId: firm.id,
          purchaseNo: stock.docNo,
          purchaseDate,
          supplierId: sup.id,
          supplierInvoiceNo: billNo,
          supplierInvoiceDate: input.supplierInvoiceDate,
          fileId: input.fileId ?? null,
          stockDocId: stock.id,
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
        })
        .returning();
      const made: { id: string; serialNo: string; itemId: string }[] = [];
      for (const [n, t] of totals.lines.entries()) {
        const l = input.lines[n];
        const it = items.get(l.itemId)!;
        await tx.insert(purchaseLines).values({
          purchaseId: p.id,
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
          serials: serialsByLine[n],
        });
        if (!serialsByLine[n].length) continue;
        const costPaise = new Decimal(t.taxablePaise).dividedBy(t.qty).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
        const rows = await tx
          .insert(serialUnits)
          .values(serialsByLine[n].map((serialNo) => ({ itemId: it.id, serialNo, firmId: firm.id, status: "AVAILABLE" as const, purchaseId: p.id, costPaise })))
          .returning({ id: serialUnits.id, serialNo: serialUnits.serialNo, itemId: serialUnits.itemId });
        made.push(...rows);
        await addUnitEvents(
          tx,
          rows.map((r) => r.id),
          {
            kind: "PURCHASED",
            firmId: firm.id,
            summary: `Received into stock at ${firm.shortName}`,
            refType: "purchase",
            refId: p.id,
            refNo: p.purchaseNo,
            restricted: { supplier: sup.name, supplierInvoice: `${billNo} dated ${input.supplierInvoiceDate}`, ratePaise: costPaise },
            byName: input.by?.name ?? null,
          },
        );
      }
      await reportActivity(tx, { area: "Purchases", action: "purchase", summary: `Supplier purchase ${p.purchaseNo} at ${firm.shortName}${made.length ? ` (${made.length} serial numbers)` : ""}`, entityType: "purchase", entityId: p.id });
      return { id: p.id, purchaseNo: p.purchaseNo, stockDocNo: stock.docNo, units: made.map((u) => ({ id: u.id, serialNo: u.serialNo })) };
    }),
  );
}
