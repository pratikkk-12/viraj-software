/**
 * Crane income (module "Crane"): cranes, crane jobs (MB/CRN/2026-27/0001) and the money received
 * for them. This is income tracking, not a GST tax invoice. Payments use the same receipts and
 * payment rows as customer bills (a receipt points to the crane job), so they show in Payments
 * received, but never in sales totals. A job is saved once per request key; its amount is
 * quantity × rate with decimal.js, in whole paise, and never changes afterwards.
 * Free of Next.js imports so scripts and tests can use it.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { CHARGE_BY, craneAmountPaise, isChargeBy, QTY_REGEX, qtyWords, type ChargeBy } from "../lib/crane";
import { MOBILE_REGEX } from "../lib/india";
import { linesTotal, type PaymentLine } from "../lib/payment-modes";
import { formatINRShort } from "../lib/pricing";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { nextFirmNumber, resolveFirm } from "./firm-writer";
import { assertOpenMonth } from "./bill-due";
import { UserFacingError } from "./quote-writer";
import { overpaidMessage, postReceipt } from "./receipt-writer";
import { once } from "./request-key";
import { craneJobs, cranes, customers, employees, files, receipts } from "./schema";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
interface By {
  userId?: string | null;
  name?: string | null;
}

// ---- Settings > Cranes ------------------------------------------------------------------------------

export interface CraneInput {
  firmId: string;
  name: string;
  vehicleNo?: string | null;
  isActive?: boolean;
}

/** Adds (id null) or changes a crane. */
export async function saveCrane(db: DB, id: string | null, v: CraneInput) {
  const name = v.name?.trim().replace(/\s+/g, " ") ?? "";
  if (name.length < 2) throw new UserFacingError('Please enter the crane\'s name, e.g. "Crane 1".');
  const vehicleNo = v.vehicleNo?.trim().toUpperCase().replace(/\s+/g, " ") || null;
  return db.transaction(async (tx) => {
    const firm = await resolveFirm(tx, v.firmId);
    const row = { firmId: firm.id, name: name.slice(0, 60), vehicleNo: vehicleNo?.slice(0, 20) ?? null, isActive: v.isActive ?? true };
    const [same] = await tx.select({ id: cranes.id }).from(cranes).where(and(sql`lower(${cranes.name}) = ${name.toLowerCase()}`, id ? sql`${cranes.id} <> ${id}` : undefined));
    if (same) throw new UserFacingError(`There is already a crane called ${name}.`);
    const [r] = id ? await tx.update(cranes).set(row).where(eq(cranes.id, id)).returning() : await tx.insert(cranes).values(row).returning();
    if (!r) throw new UserFacingError("This crane could not be found.");
    await reportActivity(tx, { area: "Settings", action: id ? "crane changed" : "crane added", summary: `Crane ${r.name}${r.vehicleNo ? ` (${r.vehicleNo})` : ""} at ${firm.shortName}${r.isActive ? "" : ", not in use"}`, entityType: "crane", entityId: r.id });
    return r;
  });
}

// ---- Crane jobs -------------------------------------------------------------------------------------

export interface CraneJobInput {
  craneId: string;
  jobDate: string;
  /** A customer; or a typed party name and mobile. */
  customerId?: string | null;
  partyName?: string | null;
  partyMobile?: string | null;
  place?: string | null;
  workDone: string;
  chargeBy: string;
  /** Hours or days (up to 2 decimals); ignored for Fixed. */
  qty?: string | null;
  ratePaise: number;
  operatorId?: string | null;
  notes?: string | null;
  photoFileId?: string | null;
  /** Money received now (none = all of it is due). */
  payments?: PaymentLine[] | null;
}

/** A crane job in the crane's firm (CRN series), with money received now if any. Saved once per request key. */
export async function saveCraneJob(db: DB, v: CraneJobInput, opts: { by?: By; requestKey?: string | null; today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  if (!ISO.test(v.jobDate ?? "")) throw new UserFacingError("Please choose the date of the job.");
  if (v.jobDate > today) throw new UserFacingError("The job date can't be in the future.");
  if (!isChargeBy(v.chargeBy)) throw new UserFacingError("Please choose how it is charged: Hours, Days or Fixed.");
  const chargeBy: ChargeBy = v.chargeBy;
  const qty = chargeBy === "FIXED" ? "1" : (v.qty ?? "").trim();
  if (chargeBy !== "FIXED" && (!QTY_REGEX.test(qty) || Number(qty) <= 0)) throw new UserFacingError(`Please enter the number of ${CHARGE_BY[chargeBy].toLowerCase()}, e.g. ${chargeBy === "HOURS" ? "3.5" : "2"}.`);
  if (!Number.isInteger(v.ratePaise) || v.ratePaise <= 0 || v.ratePaise > 1_00_00_000_00) throw new UserFacingError(chargeBy === "FIXED" ? "Please enter the amount, e.g. 4000." : "Please enter the rate, e.g. 1800.");
  const workDone = v.workDone?.trim().replace(/\s+/g, " ") ?? "";
  if (workDone.length < 3) throw new UserFacingError("Please write the work done, e.g. \"Lifted borewell pipes\".");
  const amountPaise = craneAmountPaise(chargeBy, qty, v.ratePaise);
  if (v.payments?.length && linesTotal(v.payments) > amountPaise) throw new UserFacingError(overpaidMessage(amountPaise, "job"));
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "crane-job", async () => {
      const [crane] = await tx.select().from(cranes).where(eq(cranes.id, v.craneId));
      if (!crane) throw new UserFacingError("Please choose the crane.");
      if (!crane.isActive) throw new UserFacingError(`${crane.name} is marked as not in use. Switch it on in Settings > Cranes first.`);
      const firm = await resolveFirm(tx, crane.firmId);
      let customerId: string | null = null;
      let partyName = v.partyName?.trim().replace(/\s+/g, " ") ?? "";
      let partyMobile = (v.partyMobile ?? "").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "") || null;
      if (v.customerId) {
        const [c] = await tx.select().from(customers).where(and(eq(customers.id, v.customerId), isNull(customers.deletedAt)));
        if (!c) throw new UserFacingError("That customer could not be found.");
        customerId = c.id;
        partyName = c.companyName;
        partyMobile = c.mobile ?? c.pocPhone ?? null;
      } else {
        if (partyName.length < 2) throw new UserFacingError("Please choose the customer, or type the party's name.");
        if (partyMobile && !MOBILE_REGEX.test(partyMobile)) throw new UserFacingError("The mobile number should have 10 digits, starting with 6, 7, 8 or 9.");
      }
      let operatorId: string | null = null;
      if (v.operatorId) {
        const [op] = await tx.select().from(employees).where(eq(employees.id, v.operatorId));
        if (!op || !op.isActive) throw new UserFacingError("Please choose the operator (an employee who is still working).");
        operatorId = op.id;
      }
      if (v.photoFileId) {
        const [f] = await tx.select({ kind: files.kind }).from(files).where(eq(files.id, v.photoFileId));
        if (!f || f.kind !== "CRANE") throw new UserFacingError("That photo could not be found. Please upload it again.");
      }
      await assertOpenMonth(tx, firm.id, v.jobDate, "This crane job");
      const num = await nextFirmNumber(tx, firm, "CRN", v.jobDate);
      const at = opts.at ?? new Date();
      const [job] = await tx
        .insert(craneJobs)
        .values({
          firmId: firm.id,
          jobNo: num.no,
          jobDate: v.jobDate,
          craneId: crane.id,
          customerId,
          partyName: partyName.slice(0, 120),
          partyMobile,
          place: v.place?.trim().slice(0, 120) || null,
          workDone: workDone.slice(0, 500),
          chargeBy,
          qty,
          ratePaise: v.ratePaise,
          amountPaise,
          operatorId,
          notes: v.notes?.trim().slice(0, 1000) || null,
          photoFileId: v.photoFileId || null,
          createdBy: opts.by?.userId ?? null,
          createdByName: opts.by?.name ?? null,
          createdAt: at,
        })
        .returning();
      const receipt = v.payments?.length ? await postReceipt(tx, { firm, craneJobId: job.id, duePaise: amountPaise, what: "job", label: `crane job ${num.no}`, area: "Crane" }, { lines: v.payments, receivedOn: v.jobDate }, { by: opts.by, today, at }) : null;
      await reportActivity(tx, { area: "Crane", action: "job", summary: `Crane job ${num.no}: ${crane.name} for ${partyName}, ${qtyWords(chargeBy, qty)} = ${formatINRShort(amountPaise)}`, entityType: "crane_job", entityId: job.id });
      return { id: job.id, jobNo: num.no, amountPaise, receiptNo: receipt?.receiptNo ?? null, duePaise: amountPaise - (receipt?.totalPaise ?? 0) };
    }),
  );
}

/** Received so far on a crane job. */
export async function receivedOnCraneJob(conn: DB | Tx, jobId: string): Promise<number> {
  const [{ n }] = await conn.select({ n: sql<string>`coalesce(sum(${receipts.totalPaise}), 0)` }).from(receipts).where(and(eq(receipts.craneJobId, jobId), isNull(receipts.reversedAt)));
  return Number(n);
}

/** "Receive payment" on a crane job: never more than what is due (the job is locked while it is saved). */
export async function receiveCranePayment(db: DB, jobId: string, input: { lines: PaymentLine[]; receivedOn?: string | null }, opts: { by?: By; requestKey?: string | null; today?: string; at?: Date } = {}) {
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "crane-payment", async () => {
      const [job] = await tx.select().from(craneJobs).where(eq(craneJobs.id, jobId)).for("update");
      if (!job) throw new UserFacingError("This crane job could not be found.");
      const firm = await resolveFirm(tx, job.firmId);
      const due = job.amountPaise - (await receivedOnCraneJob(tx, job.id));
      if (due <= 0) throw new UserFacingError("This crane job is already fully paid.");
      return postReceipt(tx, { firm, craneJobId: job.id, duePaise: due, what: "job", label: `crane job ${job.jobNo}`, area: "Crane" }, input, opts);
    }),
  );
}
