/**
 * Subsidy cases for pages: the list (with filters and the Excel download), a case page, the chips on
 * customers, bills and units, and the dashboard card. Checked on the server: subsidy.view, and only
 * cases of the firms this person may use (a Branch manager sees only their own firm's).
 */
import "server-only";
import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { customers, files, firms, invItems, receiptLines, receipts, refunds, sales, subsidyCaseEvents, subsidyCaseFiles, subsidyCaseMoney, subsidyCases } from "@/db/schema";
import { casesFor, linkableMoney } from "@/db/subsidy-writer";
import { can, canAny } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import { getCurrentUser } from "@/lib/auth/current-user";
import { need } from "@/lib/auth/guard";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { bookingBalances } from "@/lib/money-data";
import { modeLabel } from "@/lib/payment-modes";
import { daysBetween, DOC_LABEL, isDocType, isSubsidyStatus, moneyBox, OPEN_STATUSES, STATUS_LABEL, SUBSIDY_STATUSES, type SubsidyStatus } from "@/lib/subsidy";
import { todayInIndia } from "@/lib/tickets";

const UUID = /^[0-9a-f-]{36}$/i;
const VIEW = ["subsidy.view", "subsidy.manage"] as const;

/** May this person open this case (subsidy.view and the case's firm)? */
export async function mayOpenSubsidyCase(me: Pick<CurrentUser, "allFirms" | "firmIds" | "grants">, id: string) {
  if (!UUID.test(id) || !canAny(me, [...VIEW])) return null;
  const [c] = await db.select({ id: subsidyCases.id, firmId: subsidyCases.firmId, status: subsidyCases.status, saleId: subsidyCases.saleId, customerId: subsidyCases.customerId, itemId: subsidyCases.itemId, caseNo: subsidyCases.caseNo }).from(subsidyCases).where(eq(subsidyCases.id, id));
  return c && firmAllowed(me, c.firmId) ? c : null;
}

export type SubsidyFilters = { status: SubsidyStatus | ""; scheme: string; waiting: boolean; firm: string; q: string };

export async function subsidyFilters(sp: Record<string, string | string[] | undefined>): Promise<SubsidyFilters> {
  await connection();
  await need([...VIEW]);
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const status = one("status");
  return { status: isSubsidyStatus(status) ? status : "", scheme: one("scheme").slice(0, 120), waiting: one("waiting") === "1", firm: UUID.test(one("firm")) ? one("firm") : "", q: one("q").trim().slice(0, 60) };
}

/** Firms whose cases are on screen: the firm picker, limited to the firms this person may use. */
async function firmsInView(me: CurrentUser) {
  const ctx = await getFirmContext();
  return { ctx, ids: ctx.inView.filter((f) => firmAllowed(me, f)) };
}

/** The Subsidy list: cases of the firms on screen, with the filters, counts by status and "Approved but not billed". */
export async function listSubsidyCases(f: SubsidyFilters) {
  await connection();
  const me = await need([...VIEW]);
  const { ctx, ids: inView } = await firmsInView(me);
  const ids = f.firm && inView.includes(f.firm) ? [f.firm] : inView;
  const today = todayInIndia();
  const prices = can(me, "money.sale_prices");
  const rows = ids.length
    ? await db
        .select({ c: subsidyCases, farmer: customers.companyName, mobile: customers.mobile, village: customers.village, taluka: customers.taluka, machine: invItems.name, firm: firms.shortName, invoiceNo: sales.invoiceNo })
        .from(subsidyCases)
        .innerJoin(customers, eq(customers.id, subsidyCases.customerId))
        .innerJoin(invItems, eq(invItems.id, subsidyCases.itemId))
        .innerJoin(firms, eq(firms.id, subsidyCases.firmId))
        .leftJoin(sales, eq(sales.id, subsidyCases.saleId))
        .where(inArray(subsidyCases.firmId, ids))
        .orderBy(desc(subsidyCases.appliedOn), desc(subsidyCases.caseNo))
    : [];
  const all = rows.map((r) => {
    const status = r.c.status as SubsidyStatus;
    const since = r.c.statusChangedAt.toISOString().slice(0, 10);
    return {
      id: r.c.id,
      caseNo: r.c.caseNo,
      firm: r.firm,
      farmer: r.farmer,
      mobile: r.mobile,
      village: r.village,
      taluka: r.taluka,
      machine: r.machine,
      serialNo: r.c.serialNo,
      invoiceNo: r.invoiceNo,
      scheme: r.c.scheme,
      applicationNo: r.c.applicationNo,
      appliedOn: r.c.appliedOn,
      status,
      statusLabel: STATUS_LABEL[status] ?? status,
      daysInStatus: daysBetween(since, today),
      machinePricePaise: prices ? r.c.machinePricePaise : null,
      approvedPaise: prices ? r.c.approvedPaise : null,
      farmerReceivedPaise: prices ? r.c.farmerReceivedPaise : null,
      fromOldBill: r.c.fromOldBill,
      approvedNotBilled: status === "APPROVED" && !r.c.saleId,
    };
  });
  const q = f.q.toLowerCase();
  const shown = all.filter(
    (c) =>
      (!f.status || c.status === f.status) &&
      (!f.scheme || c.scheme === f.scheme) &&
      (!f.waiting || (OPEN_STATUSES.includes(c.status) && c.daysInStatus > 30)) &&
      (!q || [c.farmer, c.mobile, c.village, c.serialNo, c.caseNo, c.applicationNo, c.invoiceNo].some((x) => x?.toLowerCase().includes(q))),
  );
  const counts = Object.fromEntries(SUBSIDY_STATUSES.map((s) => [s, all.filter((c) => c.status === s).length])) as Record<SubsidyStatus, number>;
  return {
    cases: shown,
    total: all.length,
    counts,
    approvedNotBilled: all.filter((c) => c.approvedNotBilled).length,
    waiting: all.filter((c) => OPEN_STATUSES.includes(c.status) && c.daysInStatus > 30).length,
    schemes: [...new Set(all.map((c) => c.scheme))].sort(),
    firms: ctx.current ? [] : ctx.firms.filter((x) => inView.includes(x.id)).map((x) => ({ id: x.id, name: x.shortName })),
    firmName: ctx.current?.shortName ?? "All firms",
    prices,
    canManage: can(me, "subsidy.manage"),
  };
}

/** A case page: everything about the case, its money box, documents, notes and history. */
export async function getSubsidyCase(id: string) {
  await connection();
  const me = await need([...VIEW]);
  const ok = await mayOpenSubsidyCase(me, id);
  if (!ok) return null;
  const [r] = await db
    .select({ c: subsidyCases, cust: customers, machine: invItems.name, firm: firms.shortName, firmCode: firms.code, sale: sales })
    .from(subsidyCases)
    .innerJoin(customers, eq(customers.id, subsidyCases.customerId))
    .innerJoin(invItems, eq(invItems.id, subsidyCases.itemId))
    .innerJoin(firms, eq(firms.id, subsidyCases.firmId))
    .leftJoin(sales, eq(sales.id, subsidyCases.saleId))
    .where(eq(subsidyCases.id, id));
  if (!r) return null;
  const c = r.c;
  const prices = can(me, "money.sale_prices");
  const links = await db.select().from(subsidyCaseMoney).where(eq(subsidyCaseMoney.caseId, id)).orderBy(asc(subsidyCaseMoney.linkedAt));
  const rIds = links.flatMap((l) => (l.receiptId ? [l.receiptId] : []));
  const fIds = links.flatMap((l) => (l.refundId ? [l.refundId] : []));
  const [rs, rl, fs] = await Promise.all([
    rIds.length ? db.select().from(receipts).where(inArray(receipts.id, rIds)) : [],
    rIds.length ? db.select().from(receiptLines).where(inArray(receiptLines.receiptId, rIds)).orderBy(asc(receiptLines.lineNo)) : [],
    fIds.length ? db.select().from(refunds).where(inArray(refunds.id, fIds)) : [],
  ]);
  const money = links.map((l) => {
    if (l.receiptId) {
      const x = rs.find((y) => y.id === l.receiptId)!;
      return {
        linkId: l.id,
        kind: x.isBooking ? ("BOOKING" as const) : ("RECEIPT" as const),
        no: x.receiptNo,
        date: x.receivedOn,
        amountPaise: x.totalPaise,
        reversed: !!x.reversedAt,
        lines: rl.filter((y) => y.receiptId === x.id).map((y) => ({ mode: modeLabel(y.mode), amountPaise: y.amountPaise, reference: y.reference })),
        href: x.saleId ? `/sales/${x.saleId}` : `/customers/${c.customerId}`,
      };
    }
    const x = fs.find((y) => y.id === l.refundId)!;
    return {
      linkId: l.id,
      kind: "REFUND" as const,
      no: x.refundNo,
      date: x.refundedOn,
      amountPaise: x.totalPaise,
      reversed: false,
      lines: x.lines.map((y) => ({ mode: modeLabel(y.mode), amountPaise: y.amountPaise, reference: y.reference ?? null })),
      href: x.saleId ? `/sales/${x.saleId}` : `/customers/${c.customerId}`,
    };
  });
  const billed = r.sale && r.sale.status === "FINAL" && !r.sale.cancelledAt ? r.sale.totalPaise : 0;
  const received = money.filter((m) => m.kind !== "REFUND" && !m.reversed).reduce((a, m) => a + m.amountPaise, 0);
  const refunded = money.filter((m) => m.kind === "REFUND").reduce((a, m) => a + m.amountPaise, 0);
  const docs = await db
    .select({ id: subsidyCaseFiles.id, docType: subsidyCaseFiles.docType, by: subsidyCaseFiles.addedByName, at: subsidyCaseFiles.addedAt, fileId: files.id, fileName: files.fileName, size: files.size, mime: files.mime })
    .from(subsidyCaseFiles)
    .innerJoin(files, eq(files.id, subsidyCaseFiles.fileId))
    .where(eq(subsidyCaseFiles.caseId, id))
    .orderBy(asc(subsidyCaseFiles.addedAt));
  const events = await db.select().from(subsidyCaseEvents).where(eq(subsidyCaseEvents.caseId, id)).orderBy(desc(subsidyCaseEvents.at), desc(subsidyCaseEvents.id));
  const ctx = await getFirmContext();
  const canManage = can(me, "subsidy.manage");
  const status = c.status as SubsidyStatus;
  const bookings = can(me, "customers.view") || can(me, "bookings.manage") || can(me, "sales.create") ? await bookingBalances(c.customerId) : null;
  const firmBooking = bookings?.firms.find((x) => x.firmId === c.firmId) ?? null;
  return {
    id: c.id,
    caseNo: c.caseNo,
    firmId: c.firmId,
    firm: r.firm,
    status,
    statusLabel: STATUS_LABEL[status] ?? status,
    daysInStatus: daysBetween(c.statusChangedAt.toISOString().slice(0, 10), todayInIndia()),
    customer: { id: r.cust.id, name: r.cust.companyName, mobile: r.cust.mobile, village: r.cust.village, taluka: r.cust.taluka, district: r.cust.district },
    itemId: c.itemId,
    machine: r.machine,
    serialNo: c.serialNo,
    scheme: c.scheme,
    applicationNo: c.applicationNo,
    appliedOn: c.appliedOn,
    dates: { approvedOn: c.approvedOn, billedOn: c.billedOn, docsSubmittedOn: c.docsSubmittedOn, receivedOn: c.receivedOn, closedOn: c.closedOn, rejectedOn: c.rejectedOn },
    rejectReason: c.rejectReason,
    fromOldBill: c.fromOldBill,
    bill: r.sale ? { id: r.sale.id, invoiceNo: r.sale.invoiceNo, date: r.sale.invoiceDate, totalPaise: prices ? r.sale.totalPaise : null, cancelled: !!r.sale.cancelledAt || r.sale.status !== "FINAL" } : null,
    amounts: prices ? { machinePricePaise: c.machinePricePaise, approvedPaise: c.approvedPaise, farmerReceivedPaise: c.farmerReceivedPaise } : null,
    box: prices ? moneyBox(billed, received, refunded) : null,
    money: prices ? money : [],
    docs: docs.map((d) => ({ ...d, label: isDocType(d.docType) ? DOC_LABEL[d.docType] : d.docType })),
    notes: events.filter((e) => e.kind === "NOTE").map((e) => ({ id: e.id, text: e.message, by: e.byName, at: e.at })),
    history: events.filter((e) => e.kind !== "NOTE").map((e) => ({ id: e.id, kind: e.kind, text: e.message, by: e.byName, at: e.at })),
    canManage,
    prices,
    /** "Make the sale": Approved, no bill yet, and this person makes sales. */
    canMakeSale: status === "APPROVED" && !c.saleId && can(me, "sales.create"),
    /** The firm picker shows another firm: Make the sale needs the case's firm. */
    otherFirm: ctx.current?.id !== c.firmId,
    booking: firmBooking && bookings ? { firms: [firmBooking], canTake: bookings.canTake, canRefund: bookings.canRefund } : null,
  };
}

/** Receipts and refunds that "Link payment" may tie to this case (subsidy.manage). */
export async function subsidyLinkable(id: string) {
  await connection();
  const me = await need(["subsidy.manage"]);
  if (!(await mayOpenSubsidyCase(me, id))) return { receipts: [], refunds: [] };
  return linkableMoney(db, id);
}

/**
 * The "Subsidy case" chips on a customer, a bill or a unit. Anyone who sees those pages sees the case
 * number and status; only people who may open the case get a link.
 */
export async function subsidyChips(by: { customerId?: string; saleId?: string; unitIds?: string[] }) {
  await connection();
  const me = await getCurrentUser();
  if (!me) return [];
  const rows = await casesFor(db, by);
  const open = canAny(me, [...VIEW]);
  return rows.map((r) => ({ id: r.id, unitId: r.unitId, caseNo: r.caseNo, status: r.status as SubsidyStatus, statusLabel: STATUS_LABEL[r.status as SubsidyStatus] ?? r.status, href: open && firmAllowed(me, r.firmId) ? `/subsidy/${r.id}` : null }));
}

/** The dashboard card: cases by status in the firms on screen, and Approved but not billed. */
export async function subsidyDashboard() {
  await connection();
  const me = await getCurrentUser();
  if (!me || !canAny(me, [...VIEW])) return null;
  const { ids } = await firmsInView(me);
  if (!ids.length) return null;
  const rows = await db.execute<{ status: string; n: string; not_billed: string }>(sql`
    select status, count(*) as n, count(*) filter (where status = 'APPROVED' and sale_id is null) as not_billed
    from subsidy_cases where firm_id = any(${sql.param(ids)}::uuid[]) group by status`);
  const counts = Object.fromEntries(SUBSIDY_STATUSES.map((s) => [s, Number(rows.rows.find((r) => r.status === s)?.n ?? 0)])) as Record<SubsidyStatus, number>;
  return { counts, total: Object.values(counts).reduce((a, b) => a + b, 0), approvedNotBilled: rows.rows.reduce((a, r) => a + Number(r.not_billed), 0) };
}

/**
 * "Start case from an old bill": customer bills of the firms on screen matching the text (bill number,
 * serial number, farmer's name or mobile), with their machine units that have no case yet.
 */
export async function billsForNewCase(q: string) {
  const me = await need(["subsidy.manage"]);
  const { ids } = await firmsInView(me);
  const text = q.trim().slice(0, 60);
  if (!ids.length || text.length < 2) return [];
  const like = `%${text.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const r = await db.execute<{ sale_id: string; invoice_no: string; invoice_date: string; firm: string; farmer: string; village: string | null; unit_id: string; serial_no: string; machine: string }>(sql`
    select s.id as sale_id, s.invoice_no, s.invoice_date, f.short_name as firm, c.company_name as farmer, c.village, u.id as unit_id, u.serial_no, i.name as machine
    from sales s
    join firms f on f.id = s.firm_id
    join customers c on c.id = s.customer_id
    join sale_units su on su.sale_id = s.id and su.kind = 'RETAIL' and not su.returned
    join serial_units u on u.id = su.unit_id
    join inv_items i on i.id = u.item_id
    where s.firm_id = any(${sql.param(ids)}::uuid[]) and s.kind = 'RETAIL' and s.status = 'FINAL' and s.cancelled_at is null
      and not exists (select 1 from subsidy_cases sc where sc.unit_id = u.id)
      and (s.invoice_no ilike ${like} or u.serial_no ilike ${like} or c.company_name ilike ${like} or c.mobile ilike ${like})
    order by s.invoice_date desc, s.invoice_no desc limit 20`);
  return r.rows.map((x) => ({ saleId: x.sale_id, invoiceNo: x.invoice_no, date: x.invoice_date, firm: x.firm, farmer: x.farmer, village: x.village, unitId: x.unit_id, serialNo: x.serial_no, machine: x.machine }));
}

/** The new-case form: machines (items with serial numbers first) and the scheme names used before. */
export async function subsidyFormData() {
  await connection();
  const me = await need(["subsidy.manage"]);
  const ctx = await getFirmContext();
  const items = await db.select({ id: invItems.id, name: invItems.name, hasSerials: invItems.hasSerials }).from(invItems).where(eq(invItems.isActive, true)).orderBy(desc(invItems.hasSerials), asc(invItems.name));
  const { ids } = await firmsInView(me);
  const schemes = ids.length ? await db.selectDistinct({ s: subsidyCases.scheme }).from(subsidyCases).where(inArray(subsidyCases.firmId, ids)) : [];
  return { firm: ctx.current ? { id: ctx.current.id, name: ctx.current.shortName } : null, items, schemes: schemes.map((s) => s.s).sort() };
}


/** A subsidy document: anyone who may open its case; before it is on a case, only the person who uploaded it. */
export async function subsidyFileAllowed(me: CurrentUser, f: { refId: string | null; uploadedBy: string | null }) {
  if (!canAny(me, [...VIEW])) return false;
  if (!f.refId) return f.uploadedBy === me.id && can(me, "subsidy.manage");
  return !!(await mayOpenSubsidyCase(me, f.refId));
}
