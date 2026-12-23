/**
 * Subsidy cases (module "Subsidy"). Two rules never bend:
 * - A case points to the real bill and the serial on it. Nothing here makes or changes a bill: a new
 *   case is billed through Save and deliver (linkCaseToSale runs inside it), an old bill is only read.
 * - Money is only linked: receipts (booking amounts included) and refunds made in the normal screens.
 *   Linking never changes their amount, date or payment mode.
 * Every save is logged in the case's history, and the ones that add rows carry a request key.
 * Free of Next.js imports so scripts and tests can use it.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { financialYear, formatINRShort } from "../lib/pricing";
import { todayInIndia } from "../lib/tickets";
import { DOC_LABEL, isDocType, isSubsidyStatus, NEEDS_BILL, STATUS_DATE, STATUS_LABEL, subsidyNo, type SubsidyDocType, type SubsidyStatus } from "../lib/subsidy";
import type { DB, Tx } from "./client";
import { nextInvSeq } from "./inv-master-writer";
import { UserFacingError } from "./quote-writer";
import { once } from "./request-key";
import { customers, files, firms, invItems, receipts, refunds, saleLines, sales, saleUnits, serialUnits, subsidyCaseEvents, subsidyCaseFiles, subsidyCaseMoney, subsidyCases } from "./schema";

export type By = { name?: string | null };
type Opts = { by?: By; requestKey?: string | null; today?: string; at?: Date };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const clean = (v: string | null | undefined, max = 200) => {
  const t = (v ?? "").trim().replace(/\s+/g, " ");
  return t ? t.slice(0, max) : null;
};

function checkDate(v: string | null | undefined, today: string, what: string): string {
  const d = (v ?? "").trim() || today;
  if (!ISO.test(d)) throw new UserFacingError(`The ${what} doesn't look right.`);
  if (d > today) throw new UserFacingError(`The ${what} can't be in the future.`);
  return d;
}

function checkPaise(v: number | null | undefined, what: string): number | null {
  if (v == null) return null;
  if (!Number.isInteger(v) || v < 0 || v > 1e11) throw new UserFacingError(`The ${what} doesn't look right.`);
  return v;
}

async function event(tx: DB | Tx, caseId: string, kind: string, message: string, by?: By, at?: Date) {
  await tx.insert(subsidyCaseEvents).values({ caseId, kind, message: message.slice(0, 500), byName: by?.name ?? null, at: at ?? new Date() });
}

async function lockCase(tx: Tx, id: string) {
  const [c] = await tx.select().from(subsidyCases).where(eq(subsidyCases.id, id)).for("update");
  if (!c) throw new UserFacingError("This subsidy case could not be found.");
  return c;
}

/** The next case number in the firm's series for the year. */
async function nextCaseNo(tx: Tx, firm: { code: string }, date: string) {
  const fy = financialYear(new Date(`${date}T00:00:00`));
  const seq = await nextInvSeq(tx, `${firm.code}:SUB:${fy}`);
  return subsidyNo(firm.code, fy, seq);
}

/** A machine's line on a bill: its price per unit with GST. */
async function unitOnSale(tx: DB | Tx, saleId: string, unitId: string) {
  const [r] = await tx
    .select({ unitId: saleUnits.unitId, itemId: saleLines.itemId, qty: saleLines.qty, lineTotal: saleLines.totalPaise, serials: saleLines.serials })
    .from(saleUnits)
    .innerJoin(saleLines, eq(saleLines.id, saleUnits.saleLineId))
    .where(and(eq(saleUnits.saleId, saleId), eq(saleUnits.unitId, unitId), eq(saleUnits.kind, "RETAIL"), eq(saleUnits.returned, false)));
  if (!r) return null;
  const n = Math.max(1, Math.round(Number(r.qty)) || r.serials.length || 1);
  return { ...r, pricePaise: Math.round(r.lineTotal / n) };
}

async function finalRetailSale(tx: DB | Tx, saleId: string) {
  const [s] = await tx.select().from(sales).where(eq(sales.id, saleId));
  if (!s || s.kind !== "RETAIL") throw new UserFacingError("That bill could not be found.");
  if (s.status !== "FINAL" || s.cancelledAt) throw new UserFacingError(`Bill ${s.invoiceNo ?? "(no number)"} is cancelled. A case can only point to a bill that stands.`);
  if (!s.customerId) throw new UserFacingError("That bill has no customer.");
  return s;
}

async function checkNoCaseForUnit(tx: Tx, unitId: string, exceptId?: string) {
  const [other] = await tx.select({ id: subsidyCases.id, caseNo: subsidyCases.caseNo }).from(subsidyCases).where(eq(subsidyCases.unitId, unitId));
  if (other && other.id !== exceptId) throw new UserFacingError(`This machine already has subsidy case ${other.caseNo}.`);
}

export interface NewCaseInput {
  firmId: string;
  customerId: string;
  itemId: string;
  scheme: string;
  applicationNo?: string | null;
  appliedOn?: string | null;
  approvedPaise?: number | null;
  note?: string | null;
}

/** A new case, from the farmer's application (status Applied). Take the booking amount in Sales, then link it. */
export async function createSubsidyCase(db: DB | Tx, v: NewCaseInput, opts: Opts = {}) {
  const today = opts.today ?? todayInIndia();
  const at = opts.at ?? new Date();
  const scheme = clean(v.scheme, 120);
  if (!scheme || scheme.length < 3) throw new UserFacingError("Please write the scheme name.");
  const appliedOn = checkDate(v.appliedOn, today, "date applied");
  const approvedPaise = checkPaise(v.approvedPaise, "subsidy amount approved");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "subsidy-create", async () => {
      const [firm] = await tx.select().from(firms).where(eq(firms.id, v.firmId));
      if (!firm) throw new UserFacingError("Please choose the firm.");
      const [cust] = await tx.select().from(customers).where(eq(customers.id, v.customerId));
      if (!cust || cust.deletedAt) throw new UserFacingError("Please choose the farmer.");
      const [item] = await tx.select().from(invItems).where(eq(invItems.id, v.itemId));
      if (!item) throw new UserFacingError("Please choose the machine.");
      const caseNo = await nextCaseNo(tx, firm, appliedOn);
      const [row] = await tx
        .insert(subsidyCases)
        .values({ firmId: firm.id, caseNo, customerId: cust.id, itemId: item.id, scheme, applicationNo: clean(v.applicationNo, 60), appliedOn, approvedPaise, status: "APPLIED", statusChangedAt: at, createdByName: opts.by?.name ?? null, createdAt: at, updatedAt: at })
        .returning();
      await event(tx, row.id, "CREATED", `Case ${caseNo} added: ${cust.companyName}, ${item.name}, ${scheme}${row.applicationNo ? ` (application ${row.applicationNo})` : ""}, applied ${appliedOn}`, opts.by, at);
      const note = clean(v.note, 2000);
      if (note) await event(tx, row.id, "NOTE", note, opts.by, at);
      await reportActivity(tx, { area: "Subsidy", action: "case added", summary: `Subsidy case ${caseNo}: ${cust.companyName}, ${item.name}`, entityType: "subsidy_case", entityId: row.id });
      return { id: row.id, caseNo };
    }),
  );
}

export interface FromBillInput {
  saleId: string;
  unitId: string;
  scheme: string;
  applicationNo?: string | null;
  appliedOn?: string | null;
  /** Where the case stands now: Machine billed or later. */
  status?: SubsidyStatus;
  approvedOn?: string | null;
  approvedPaise?: number | null;
  note?: string | null;
}

/** "Start case from an old bill": farmer, machine, serial and bill date come from the bill. Nothing about the bill changes. */
export async function startCaseFromBill(db: DB | Tx, v: FromBillInput, opts: Opts = {}) {
  const today = opts.today ?? todayInIndia();
  const at = opts.at ?? new Date();
  const scheme = clean(v.scheme, 120);
  if (!scheme || scheme.length < 3) throw new UserFacingError("Please write the scheme name.");
  const status = v.status ?? "BILLED";
  if (!isSubsidyStatus(status) || status === "APPLIED" || status === "APPROVED") throw new UserFacingError("A case from an old bill starts at Machine billed or later.");
  const approvedPaise = checkPaise(v.approvedPaise, "subsidy amount approved");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "subsidy-from-bill", async () => {
      const sale = await finalRetailSale(tx, v.saleId);
      const line = await unitOnSale(tx, sale.id, v.unitId);
      if (!line) throw new UserFacingError("That serial number isn't on this bill.");
      await checkNoCaseForUnit(tx, v.unitId);
      const [unit] = await tx.select().from(serialUnits).where(eq(serialUnits.id, v.unitId));
      const [firm] = await tx.select().from(firms).where(eq(firms.id, sale.firmId));
      const appliedOn = checkDate(v.appliedOn || sale.invoiceDate, today, "date applied");
      const approvedOn = v.approvedOn ? checkDate(v.approvedOn, today, "approval date") : null;
      const caseNo = await nextCaseNo(tx, firm, appliedOn);
      const dateCol = STATUS_DATE[status];
      const [row] = await tx
        .insert(subsidyCases)
        .values({
          firmId: sale.firmId,
          caseNo,
          customerId: sale.customerId!,
          itemId: line.itemId,
          saleId: sale.id,
          unitId: unit.id,
          serialNo: unit.serialNo,
          scheme,
          applicationNo: clean(v.applicationNo, 60),
          appliedOn,
          approvedOn,
          billedOn: sale.invoiceDate,
          ...(dateCol && dateCol !== "billedOn" ? { [dateCol]: today } : {}),
          status,
          statusChangedAt: at,
          machinePricePaise: line.pricePaise,
          approvedPaise,
          fromOldBill: true,
          createdByName: opts.by?.name ?? null,
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      await event(tx, row.id, "CREATED", `Case ${caseNo} started from bill ${sale.invoiceNo} (${sale.invoiceDate}), serial ${unit.serialNo}: ${scheme}. Status ${STATUS_LABEL[status]}.`, opts.by, at);
      const note = clean(v.note, 2000);
      if (note) await event(tx, row.id, "NOTE", note, opts.by, at);
      await reportActivity(tx, { area: "Subsidy", action: "case from bill", summary: `Subsidy case ${caseNo} from bill ${sale.invoiceNo} (${unit.serialNo})`, entityType: "subsidy_case", entityId: row.id });
      return { id: row.id, caseNo };
    }),
  );
}

/**
 * Inside Save and deliver's transaction ("Make the sale" on an Approved case): ties the new bill and
 * its unit of the case's machine to the case and moves it to Machine billed.
 */
export async function linkCaseToSale(tx: Tx, caseId: string, saleId: string, opts: { by?: By; today?: string; at?: Date } = {}) {
  const c = await lockCase(tx, caseId);
  if (c.saleId === saleId) return { changed: false };
  if (c.saleId) throw new UserFacingError(`Subsidy case ${c.caseNo} already has its bill.`);
  if (c.status !== "APPROVED") throw new UserFacingError(`Subsidy case ${c.caseNo} is ${STATUS_LABEL[c.status as SubsidyStatus] ?? c.status}. Make the sale once it is Approved.`);
  const sale = await finalRetailSale(tx, saleId);
  if (sale.firmId !== c.firmId) throw new UserFacingError(`Subsidy case ${c.caseNo} belongs to another firm. Choose that firm at the top of the screen first.`);
  if (sale.customerId !== c.customerId) throw new UserFacingError(`This bill is for another customer than subsidy case ${c.caseNo}.`);
  const units = await tx
    .select({ unitId: saleUnits.unitId })
    .from(saleUnits)
    .innerJoin(saleLines, eq(saleLines.id, saleUnits.saleLineId))
    .where(and(eq(saleUnits.saleId, saleId), eq(saleLines.itemId, c.itemId), eq(saleUnits.returned, false)));
  const [item] = await tx.select({ name: invItems.name, hasSerials: invItems.hasSerials }).from(invItems).where(eq(invItems.id, c.itemId));
  let unitId: string | null = null;
  let serialNo: string | null = null;
  let pricePaise: number | null = null;
  if (item?.hasSerials) {
    if (units.length !== 1) throw new UserFacingError(units.length ? `Put exactly one ${item.name} on the bill for subsidy case ${c.caseNo}.` : `The bill has no ${item.name}, the machine of subsidy case ${c.caseNo}.`);
    unitId = units[0].unitId;
    await checkNoCaseForUnit(tx, unitId, c.id);
    const line = await unitOnSale(tx, saleId, unitId);
    const [u] = await tx.select({ serialNo: serialUnits.serialNo }).from(serialUnits).where(eq(serialUnits.id, unitId));
    serialNo = u.serialNo;
    pricePaise = line?.pricePaise ?? null;
  } else {
    const [l] = await tx.select().from(saleLines).where(and(eq(saleLines.saleId, saleId), eq(saleLines.itemId, c.itemId)));
    if (!l) throw new UserFacingError(`The bill has no ${item?.name ?? "machine"} for subsidy case ${c.caseNo}.`);
    pricePaise = l.totalPaise;
  }
  const at = opts.at ?? new Date();
  await tx.update(subsidyCases).set({ saleId, unitId, serialNo, machinePricePaise: pricePaise, billedOn: sale.invoiceDate, status: "BILLED", statusChangedAt: at, updatedAt: at }).where(eq(subsidyCases.id, c.id));
  await event(tx, c.id, "BILL", `Machine billed: bill ${sale.invoiceNo}${serialNo ? `, serial ${serialNo}` : ""}${pricePaise != null ? `, ${formatINRShort(pricePaise)}` : ""}`, opts.by, at);
  return { changed: true };
}

/** Move a case to a status, with that status's date (today unless given). Rejected needs a reason. */
export async function moveSubsidyCase(db: DB | Tx, id: string, v: { status: string; date?: string | null; reason?: string | null }, opts: Opts = {}) {
  const today = opts.today ?? todayInIndia();
  const at = opts.at ?? new Date();
  if (!isSubsidyStatus(v.status)) throw new UserFacingError("Please choose the status.");
  const to = v.status;
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "subsidy-move", async () => {
      const c = await lockCase(tx, id);
      if (c.status === to) return { id, changed: false };
      if (NEEDS_BILL.includes(to) && !c.saleId) throw new UserFacingError(to === "BILLED" ? "Use Make the sale (or start the case from its bill) to bill the machine." : `Bill the machine first: ${STATUS_LABEL[to]} comes after Machine billed.`);
      if ((to === "APPLIED" || to === "APPROVED") && c.saleId) throw new UserFacingError("This machine is billed, so the case can't go back before Machine billed.");
      const date = checkDate(v.date, today, "date");
      if (date < c.appliedOn) throw new UserFacingError("The date can't be before the date applied.");
      const reason = clean(v.reason, 300);
      if (to === "REJECTED" && (!reason || reason.length < 3)) throw new UserFacingError("Please write why the case was rejected.");
      const col = STATUS_DATE[to];
      await tx
        .update(subsidyCases)
        .set({ status: to, statusChangedAt: at, updatedAt: at, ...(col && col !== "billedOn" ? { [col]: date } : {}), ...(to === "REJECTED" ? { rejectReason: reason } : {}) })
        .where(eq(subsidyCases.id, id));
      await event(tx, id, "STATUS", `${STATUS_LABEL[c.status as SubsidyStatus] ?? c.status} → ${STATUS_LABEL[to]} (${date})${to === "REJECTED" ? `: ${reason}` : ""}`, opts.by, at);
      return { id, changed: true };
    }),
  );
}

/** Edit details: scheme, application number, date applied, and the amounts (approved, what the farmer says he received). */
export async function updateSubsidyCase(
  db: DB | Tx,
  id: string,
  v: { scheme?: string | null; applicationNo?: string | null; appliedOn?: string | null; approvedPaise?: number | null; farmerReceivedPaise?: number | null },
  opts: Opts = {},
) {
  const today = opts.today ?? todayInIndia();
  const at = opts.at ?? new Date();
  return db.transaction(async (tx) => {
    const c = await lockCase(tx, id);
    const next = {
      scheme: v.scheme === undefined ? c.scheme : clean(v.scheme, 120),
      applicationNo: v.applicationNo === undefined ? c.applicationNo : clean(v.applicationNo, 60),
      appliedOn: v.appliedOn === undefined || v.appliedOn === null ? c.appliedOn : checkDate(v.appliedOn, today, "date applied"),
      approvedPaise: v.approvedPaise === undefined ? c.approvedPaise : checkPaise(v.approvedPaise, "subsidy amount approved"),
      farmerReceivedPaise: v.farmerReceivedPaise === undefined ? c.farmerReceivedPaise : checkPaise(v.farmerReceivedPaise, "amount the farmer received"),
    };
    const scheme = next.scheme;
    if (!scheme || scheme.length < 3) throw new UserFacingError("Please write the scheme name.");
    const changes: string[] = [];
    const money = (p: number | null) => (p == null ? "none" : formatINRShort(p));
    if (next.scheme !== c.scheme) changes.push(`scheme ${c.scheme} → ${next.scheme}`);
    if (next.applicationNo !== c.applicationNo) changes.push(`application no. ${c.applicationNo ?? "none"} → ${next.applicationNo ?? "none"}`);
    if (next.appliedOn !== c.appliedOn) changes.push(`applied ${c.appliedOn} → ${next.appliedOn}`);
    if (next.approvedPaise !== c.approvedPaise) changes.push(`approved ${money(c.approvedPaise)} → ${money(next.approvedPaise)}`);
    if (next.farmerReceivedPaise !== c.farmerReceivedPaise) changes.push(`farmer received ${money(c.farmerReceivedPaise)} → ${money(next.farmerReceivedPaise)}`);
    if (!changes.length) return { id, changed: false };
    await tx.update(subsidyCases).set({ ...next, scheme, updatedAt: at }).where(eq(subsidyCases.id, id));
    await event(tx, id, "DETAILS", `Changed: ${changes.join("; ")}`, opts.by, at);
    return { id, changed: true };
  });
}

/** Receipts and refunds of this case's customer in its firm that may be linked (not linked to any case yet). */
export async function linkableMoney(conn: DB | Tx, caseId: string) {
  const [c] = await conn.select().from(subsidyCases).where(eq(subsidyCases.id, caseId));
  if (!c) return { receipts: [], refunds: [] };
  const rs = await conn.execute<{ id: string; receipt_no: string; received_on: string; total_paise: string; is_booking: boolean; invoice_no: string | null; reversed: boolean }>(sql`
    select r.id, r.receipt_no, r.received_on, r.total_paise, r.is_booking, s.invoice_no, r.reversed_at is not null as reversed
    from receipts r left join sales s on s.id = r.sale_id
    where r.firm_id = ${c.firmId} and (r.customer_id = ${c.customerId} or s.customer_id = ${c.customerId})
      and r.crane_job_id is null and r.interfirm_payment_id is null
      and not exists (select 1 from subsidy_case_money m where m.receipt_id = r.id)
    order by r.received_on desc, r.receipt_no desc limit 50`);
  const fs = await conn.execute<{ id: string; refund_no: string; refunded_on: string; total_paise: string; reason: string }>(sql`
    select f.id, f.refund_no, f.refunded_on, f.total_paise, f.reason
    from refunds f left join sales s on s.id = f.sale_id
    where f.firm_id = ${c.firmId} and (f.customer_id = ${c.customerId} or s.customer_id = ${c.customerId})
      and not exists (select 1 from subsidy_case_money m where m.refund_id = f.id)
    order by f.refunded_on desc limit 50`);
  return {
    receipts: rs.rows.filter((r) => !r.reversed).map((r) => ({ id: r.id, no: r.receipt_no, date: r.received_on, totalPaise: Number(r.total_paise), isBooking: r.is_booking, invoiceNo: r.invoice_no })),
    refunds: fs.rows.map((r) => ({ id: r.id, no: r.refund_no, date: r.refunded_on, totalPaise: Number(r.total_paise), reason: r.reason })),
  };
}

/** "Link payment": ties an existing receipt (or booking amount) or refund of this customer to the case. Never creates money. */
export async function linkSubsidyMoney(db: DB | Tx, id: string, v: { receiptId?: string | null; refundId?: string | null }, opts: Opts = {}) {
  if (!!v.receiptId === !!v.refundId) throw new UserFacingError("Please choose one receipt or one refund.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "subsidy-link-money", async () => {
      const c = await lockCase(tx, id);
      const ok = await linkableMoney(tx, id);
      let message: string;
      if (v.receiptId) {
        const r = ok.receipts.find((x) => x.id === v.receiptId);
        if (!r) throw new UserFacingError("That receipt isn't one of this customer's in this firm, or it is already tied to a case.");
        message = `Linked ${r.isBooking ? "booking amount" : "receipt"} ${r.no} (${r.date}, ${formatINRShort(r.totalPaise)})`;
      } else {
        const f = ok.refunds.find((x) => x.id === v.refundId);
        if (!f) throw new UserFacingError("That refund isn't one of this customer's in this firm, or it is already tied to a case.");
        message = `Linked refund ${f.no} (${f.date}, ${formatINRShort(f.totalPaise)})`;
      }
      const [row] = await tx.insert(subsidyCaseMoney).values({ caseId: c.id, receiptId: v.receiptId ?? null, refundId: v.refundId ?? null, linkedByName: opts.by?.name ?? null }).returning({ id: subsidyCaseMoney.id });
      await event(tx, c.id, "MONEY", message, opts.by, opts.at);
      return { id: row.id };
    }),
  );
}

/** Takes a wrongly linked receipt or refund off the case (the money itself stays as it is). */
export async function unlinkSubsidyMoney(db: DB | Tx, id: string, linkId: number, opts: Opts = {}) {
  return db.transaction(async (tx) => {
    const c = await lockCase(tx, id);
    const [m] = await tx.select().from(subsidyCaseMoney).where(and(eq(subsidyCaseMoney.id, linkId), eq(subsidyCaseMoney.caseId, c.id)));
    if (!m) return { changed: false };
    const [r] = m.receiptId ? await tx.select({ no: receipts.receiptNo }).from(receipts).where(eq(receipts.id, m.receiptId)) : await tx.select({ no: refunds.refundNo }).from(refunds).where(eq(refunds.id, m.refundId!));
    await tx.delete(subsidyCaseMoney).where(eq(subsidyCaseMoney.id, m.id));
    await event(tx, c.id, "MONEY", `Took ${m.receiptId ? "receipt" : "refund"} ${r?.no ?? ""} off the case`, opts.by, opts.at);
    return { changed: true };
  });
}

/** A document uploaded for the case (file kind SUBSIDY, not used anywhere else). */
export async function addSubsidyDocument(db: DB | Tx, id: string, v: { fileId: string; docType: SubsidyDocType }, opts: Opts = {}) {
  if (!isDocType(v.docType)) throw new UserFacingError("Please choose what the document is.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "subsidy-doc", async () => {
      const c = await lockCase(tx, id);
      const [f] = await tx.select().from(files).where(eq(files.id, v.fileId));
      if (!f || f.kind !== "SUBSIDY") throw new UserFacingError("That document could not be found. Please upload it again.");
      const [used] = await tx.select({ id: subsidyCaseFiles.id }).from(subsidyCaseFiles).where(eq(subsidyCaseFiles.fileId, f.id));
      if (used) throw new UserFacingError("That document is already on a case.");
      const [row] = await tx.insert(subsidyCaseFiles).values({ caseId: c.id, fileId: f.id, docType: v.docType, addedByName: opts.by?.name ?? null, addedAt: opts.at ?? new Date() }).returning({ id: subsidyCaseFiles.id });
      await tx.update(files).set({ refId: c.id }).where(eq(files.id, f.id));
      await event(tx, c.id, "FILE", `${DOC_LABEL[v.docType]} added: ${f.fileName}`, opts.by, opts.at);
      return { id: row.id };
    }),
  );
}

export async function addSubsidyNote(db: DB | Tx, id: string, note: string, opts: Opts = {}) {
  const text = clean(note, 2000);
  if (!text || text.length < 2) throw new UserFacingError("Please write the note.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "subsidy-note", async () => {
      const c = await lockCase(tx, id);
      await event(tx, c.id, "NOTE", text, opts.by, opts.at);
      return { id: c.id };
    }),
  );
}

/** Cases of these customers, bills or units (for the "Subsidy case" chips). */
export async function casesFor(conn: DB | Tx, by: { customerId?: string; saleId?: string; unitIds?: string[] }) {
  const where = by.customerId ? eq(subsidyCases.customerId, by.customerId) : by.saleId ? eq(subsidyCases.saleId, by.saleId) : by.unitIds?.length ? inArray(subsidyCases.unitId, by.unitIds) : null;
  if (!where) return [];
  return conn.select({ id: subsidyCases.id, caseNo: subsidyCases.caseNo, status: subsidyCases.status, firmId: subsidyCases.firmId, unitId: subsidyCases.unitId }).from(subsidyCases).where(where).orderBy(subsidyCases.caseNo);
}
