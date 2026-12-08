/** E-way bills for pages: the panel on a bill, "E-way bills to make", Settings > E-way bill and Home. */
import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { loadEwbBills } from "@/db/ewaybill-bill";
import { ewbLimits } from "@/db/ewaybill-writer";
import { ewayBills, firms, sales } from "@/db/schema";
import { can } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import { need } from "@/lib/auth/guard";
import { ewbBillProblems } from "@/lib/ewaybill-file";
import { EWB_STATUSES, ewbNeed, formatEwbNo, goodsValuePaise, OPEN_STATUSES, tooOldProblem, validityDays, type EwbStatus } from "@/lib/ewaybill-rules";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { stateFromGstin } from "@/lib/firms";
import { inFirms } from "@/lib/inventory/firm-view";
import { todayInIndia } from "@/lib/tickets";

/** The E-way bill panel of a bill page (customer sale or interfirm sale). */
export async function ewbPanel(me: CurrentUser, s: { id: string; firmId: string; kind: string; invoiceDate: string; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; buyerState: string | null; sellerState: string }) {
  const [row] = await db.select().from(ewayBills).where(eq(ewayBills.saleId, s.id));
  const canManage = can(me, "ewaybill.manage") && firmAllowed(me, s.firmId);
  if (!row) {
    // Not needed when the bill was saved: the reason with today's limits (a lower limit since then doesn't change the bill).
    const n = ewbNeed({ fromState: s.sellerState, toState: s.buyerState || s.sellerState, goodsValuePaise: goodsValuePaise(s), limits: await ewbLimits(db) });
    return { needed: false as const, reason: n.needed ? "Not needed when this bill was saved" : n.reason };
  }
  const status = row.status as EwbStatus;
  const open = OPEN_STATUSES.includes(status);
  const [bill] = open ? await loadEwbBills(db, [s.id]) : [];
  return {
    needed: true as const,
    status,
    statusLabel: EWB_STATUSES[status],
    reason: row.reason ?? "",
    open,
    details: { distanceKm: row.distanceKm, transMode: row.transMode, vehicleNo: row.vehicleNo, transporterName: row.transporterName, transporterId: row.transporterId, transDocNo: row.transDocNo, transDocDate: row.transDocDate },
    ewbNo: row.ewbNo ? formatEwbNo(row.ewbNo) : null,
    madeOn: row.madeOn,
    validTill: row.validTill,
    cancelReason: row.cancelReason,
    notNeededReason: row.notNeededReason,
    cancelledNos: row.cancelledNos.map((c) => ({ ...c, ewbNo: formatEwbNo(c.ewbNo) })),
    steps: { fileDownloaded: row.fileDownloaded, numberEntered: row.numberEntered, cancelled: row.cancelled, markedNotNeeded: row.markedNotNeeded },
    problems: bill ? ewbBillProblems(bill) : [],
    tooOld: tooOldProblem(s.invoiceDate, todayInIndia()),
    validityDays: row.distanceKm ? validityDays(row.distanceKm) : null,
    blocksDispatch: s.kind === "INTERFIRM" && open,
    canManage,
    canNotNeeded: can(me, "ewaybill.not_needed") && firmAllowed(me, s.firmId),
  };
}
export type EwbPanelData = Awaited<ReturnType<typeof ewbPanel>>;

/** The bill page's panel data from a sale row. */
export function ewbSaleArgs(s: { id: string; firmId: string; kind: string; invoiceDate: string; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; buyer: { gstin?: string | null; stateCode?: string | null } | null }, sellerState: string) {
  return { ...s, sellerState, buyerState: stateFromGstin(s.buyer?.gstin) ?? s.buyer?.stateCode ?? null };
}

/** "E-way bills to make": every bill of the firms in view that needs one and has no number yet. */
export async function listEwbToMake() {
  await connection();
  await need("ewaybill.manage");
  const ctx = await getFirmContext();
  const rows = await db
    .select({ e: ewayBills, invoiceNo: sales.invoiceNo, invoiceDate: sales.invoiceDate, kind: sales.kind, buyer: sales.buyer, totalPaise: sales.totalPaise, firm: firms.shortName })
    .from(ewayBills)
    .innerJoin(sales, eq(sales.id, ewayBills.saleId))
    .innerJoin(firms, eq(firms.id, ewayBills.firmId))
    .where(and(inArray(ewayBills.status, OPEN_STATUSES), inFirms("eway_bills.firm_id", ctx.inView)))
    .orderBy(asc(sales.invoiceDate), asc(sales.invoiceNo));
  const bills = await loadEwbBills(db, rows.map((r) => r.e.saleId));
  const today = todayInIndia();
  return rows.map((r) => {
    const b = bills.find((x) => x.saleId === r.e.saleId);
    const old = tooOldProblem(r.invoiceDate, today);
    return {
      saleId: r.e.saleId,
      invoiceNo: r.invoiceNo ?? "",
      invoiceDate: r.invoiceDate,
      kind: r.kind,
      firm: r.firm,
      buyer: r.buyer?.name ?? "",
      totalPaise: r.totalPaise,
      status: r.e.status as EwbStatus,
      statusLabel: EWB_STATUSES[r.e.status as EwbStatus],
      reason: r.e.reason ?? "",
      problems: [...(old ? [old] : []), ...(b ? ewbBillProblems(b) : [])],
      href: r.kind === "INTERFIRM" ? `/interfirm/${r.e.saleId}` : `/sales/${r.e.saleId}`,
    };
  });
}
export type EwbToMake = Awaited<ReturnType<typeof listEwbToMake>>;

/** For Home: how many bills of the firms in view wait for an e-way bill number (null without the permission). */
export async function ewbToMakeCount() {
  await connection();
  const me = await need();
  if (!can(me, "ewaybill.manage")) return null;
  const ctx = await getFirmContext();
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(ewayBills)
    .where(and(inArray(ewayBills.status, OPEN_STATUSES), inFirms("eway_bills.firm_id", ctx.inView)));
  return Number(n);
}

/** Settings > E-way bill. */
export async function getEwbLimitsForSettings() {
  await connection();
  await need("settings.edit");
  return ewbLimits(db);
}
