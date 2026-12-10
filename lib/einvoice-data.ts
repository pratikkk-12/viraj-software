/** E-invoices for pages: the panel on a bill, "E-invoices to make", Settings > Firms and Home. */
import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { loadEinvBills } from "@/db/einvoice-writer";
import { einvoices, firms, purchases, sales, tradeNotes } from "@/db/schema";
import { can } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import { need } from "@/lib/auth/guard";
import { ackAt, canCancelOnSite, EINV_OPEN, EINV_STATUSES, einvBillProblems, reportWithin, type EinvStatus } from "@/lib/einvoice";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { inFirms } from "@/lib/inventory/firm-view";
import { todayInIndia } from "@/lib/tickets";

const stepOf = (s: { at: string; by: string | null } | null) => s ?? null;

/** The E-invoice panel of a bill page (null when the bill doesn't need one). */
export async function einvPanel(me: CurrentUser, s: { id: string; firmId: string }) {
  const [row] = await db.select().from(einvoices).where(eq(einvoices.saleId, s.id));
  if (!row) return null;
  const [f] = await db.select({ report30: firms.einvoiceReport30 }).from(firms).where(eq(firms.id, row.firmId));
  const status = row.status as EinvStatus;
  const open = EINV_OPEN.includes(status);
  const [bill] = open ? await loadEinvBills(db, [row.id]) : [];
  return {
    id: row.id,
    status,
    statusLabel: EINV_STATUSES[status],
    open,
    docNo: row.docNo,
    irn: row.irn,
    ackNo: row.ackNo,
    ackDate: row.ackDate,
    hasQr: !!row.signedQr,
    byHand: row.byHand,
    sample: row.isSample,
    cancelReason: row.cancelReason,
    cancelledIrns: row.cancelledIrns,
    withEwb: !!bill?.transport,
    steps: { fileDownloaded: stepOf(row.fileDownloaded), irnAdded: stepOf(row.irnAdded), cancelled: stepOf(row.cancelled) },
    problems: bill ? einvBillProblems(bill) : [],
    reportWithin: open ? reportWithin(row.docDate, todayInIndia(), !!f?.report30) : null,
    cancellableOnSite: status === "DONE" && !!row.ackDate && canCancelOnSite(ackAt(row.ackDate)),
    canManage: can(me, "einvoice.manage") && firmAllowed(me, row.firmId),
  };
}
export type EinvPanelData = NonNullable<Awaited<ReturnType<typeof einvPanel>>>;

/** The IRN of the interfirm sale behind a linked purchase (the buying firm's copy shows it too). */
export async function irnOfPurchase(purchaseId: string) {
  const [p] = await db.select({ saleId: purchases.sourceSaleId }).from(purchases).where(eq(purchases.id, purchaseId));
  if (!p?.saleId) return null;
  const [e] = await db.select({ irn: einvoices.irn, ackNo: einvoices.ackNo, ackDate: einvoices.ackDate, status: einvoices.status, sample: einvoices.isSample }).from(einvoices).where(eq(einvoices.saleId, p.saleId));
  return e?.status === "DONE" && e.irn ? e : null;
}

/** "E-invoices to make": every bill of the firms in view that needs one and has no IRN yet. Firms reporting within 30 days come first. */
export async function listEinvToMake() {
  await connection();
  await need("einvoice.manage");
  const ctx = await getFirmContext();
  const rows = await db
    .select({ e: einvoices, saleId: sales.id, kind: sales.kind, buyer: sales.buyer, totalPaise: sql<number>`coalesce(${tradeNotes.totalPaise}, ${sales.totalPaise})`, firm: firms.shortName, report30: firms.einvoiceReport30 })
    .from(einvoices)
    .innerJoin(firms, eq(firms.id, einvoices.firmId))
    .leftJoin(tradeNotes, eq(tradeNotes.id, einvoices.noteId))
    .leftJoin(sales, sql`${sales.id} = coalesce(${einvoices.saleId}, ${tradeNotes.saleId})`)
    .where(and(inArray(einvoices.status, EINV_OPEN), inFirms("einvoices.firm_id", ctx.inView)))
    .orderBy(asc(einvoices.docDate), asc(einvoices.docNo));
  const bills = await loadEinvBills(
    db,
    rows.map((r) => r.e.id),
  );
  const today = todayInIndia();
  const out = rows.map((r) => {
    const b = bills.find((x) => x.einvoiceId === r.e.id);
    const due = reportWithin(r.e.docDate, today, r.report30);
    return {
      id: r.e.id,
      docNo: r.e.docNo,
      docDate: r.e.docDate,
      kind: r.kind ?? "RETAIL",
      firm: r.firm,
      buyer: r.buyer?.name ?? "",
      totalPaise: Number(r.totalPaise ?? 0),
      status: r.e.status as EinvStatus,
      statusLabel: EINV_STATUSES[r.e.status as EinvStatus],
      report30: r.report30,
      due: due?.text ?? null,
      withEwb: !!b?.transport,
      problems: b ? einvBillProblems(b) : [],
      href: r.kind === "INTERFIRM" ? `/interfirm/${r.saleId}` : `/sales/${r.saleId}`,
    };
  });
  // 30-day firms first, then oldest first.
  return out.sort((a, b) => Number(b.report30) - Number(a.report30));
}
export type EinvToMake = Awaited<ReturnType<typeof listEinvToMake>>;

/** For Home: bills of the firms in view waiting for an e-invoice (null without the permission). */
export async function einvToMakeCount() {
  await connection();
  const me = await need();
  if (!can(me, "einvoice.manage")) return null;
  const ctx = await getFirmContext();
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(einvoices)
    .where(and(inArray(einvoices.status, EINV_OPEN), inFirms("einvoices.firm_id", ctx.inView)));
  return Number(n);
}
