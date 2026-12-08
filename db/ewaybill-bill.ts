/**
 * A saved bill as the e-way bill file needs it (lib/ewaybill-file): the sale's own values (never
 * purchase rates), the selling firm, the customer or buying firm, and the transport details.
 * Free of Next.js imports so scripts and tests can use it.
 */
import { asc, eq, inArray } from "drizzle-orm";
import type { EwbBill } from "../lib/ewaybill-file";
import { isTransportMode } from "../lib/ewaybill-rules";
import { stateFromGstin } from "../lib/firms";
import type { DB, Tx } from "./client";
import { customers, ewayBills, firms, invItems, saleLines, sales } from "./schema";

/** The bills, in the order asked; a sale that isn't a final bill is left out. */
export async function loadEwbBills(conn: DB | Tx, saleIds: string[]): Promise<(EwbBill & { saleId: string; firmId: string })[]> {
  if (!saleIds.length) return [];
  const ss = await conn.select().from(sales).where(inArray(sales.id, saleIds));
  const lines = await conn
    .select({ l: saleLines, gstUnit: invItems.gstUnit })
    .from(saleLines)
    .leftJoin(invItems, eq(invItems.id, saleLines.itemId))
    .where(inArray(saleLines.saleId, saleIds))
    .orderBy(asc(saleLines.lineNo));
  const firmIds = [...new Set(ss.flatMap((s) => [s.firmId, s.buyerFirmId].filter((x): x is string => !!x)))];
  const fs = firmIds.length ? await conn.select().from(firms).where(inArray(firms.id, firmIds)) : [];
  const custIds = [...new Set(ss.map((s) => s.customerId).filter((x): x is string => !!x))];
  const cs = custIds.length ? await conn.select().from(customers).where(inArray(customers.id, custIds)) : [];
  const ewbs = await conn.select().from(ewayBills).where(inArray(ewayBills.saleId, saleIds));
  const out: (EwbBill & { saleId: string; firmId: string })[] = [];
  for (const id of saleIds) {
    const s = ss.find((x) => x.id === id);
    if (!s || s.status !== "FINAL" || !s.invoiceNo) continue;
    const seller = fs.find((f) => f.id === s.firmId)!;
    const e = ewbs.find((x) => x.saleId === id);
    let to: EwbBill["to"];
    if (s.kind === "INTERFIRM") {
      const b = fs.find((f) => f.id === s.buyerFirmId)!;
      to = { gstin: b.gstin, name: b.legalName, address: b.address, place: null, pincode: b.pincode, stateCode: b.stateCode };
    } else {
      const c = cs.find((x) => x.id === s.customerId);
      to = {
        gstin: c?.gstin ?? null,
        name: c?.companyName ?? s.buyer?.name ?? "",
        address: [c?.addressLine1, c?.taluka, c?.district].filter(Boolean).join(", ") || s.buyer?.address || "",
        place: c?.village || c?.city || null,
        pincode: c?.pincode || null,
        stateCode: stateFromGstin(c?.gstin) ?? c?.stateCode ?? seller.stateCode,
      };
    }
    out.push({
      saleId: s.id,
      firmId: s.firmId,
      invoiceNo: s.invoiceNo,
      invoiceDate: s.invoiceDate,
      buyerKind: s.kind === "INTERFIRM" ? "firm" : "customer",
      from: { gstin: seller.gstin, name: seller.legalName, address: seller.address, place: null, pincode: seller.pincode, stateCode: seller.stateCode },
      to,
      intraState: s.intraState,
      lines: lines
        .filter((x) => x.l.saleId === id)
        .map(({ l, gstUnit }) => ({ name: l.description, description: l.model, hsn: l.hsn, gstUnit, qty: l.qty, taxablePaise: l.taxablePaise, gstPct: l.gstPct })),
      taxablePaise: s.taxablePaise,
      cgstPaise: s.cgstPaise,
      sgstPaise: s.sgstPaise,
      igstPaise: s.igstPaise,
      roundOffPaise: s.roundOffPaise,
      totalPaise: s.totalPaise,
      transport: {
        distanceKm: e?.distanceKm ?? null,
        mode: isTransportMode(e?.transMode) ? e.transMode : "ROAD",
        vehicleNo: e?.vehicleNo ?? null,
        transporterName: e?.transporterName ?? null,
        transporterId: e?.transporterId ?? null,
        transDocNo: e?.transDocNo ?? null,
        transDocDate: e?.transDocDate ?? null,
      },
    });
  }
  return out;
}
