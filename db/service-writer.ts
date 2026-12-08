/**
 * Service visits (module "Service"): planned for a customer's unit, done by a service man.
 * Marking a visit done is allowed once (the visit is locked FOR UPDATE), and in the same
 * transaction the service man earns one service visit incentive.
 * Free of Next.js imports so scripts and tests can use it.
 */
import { and, eq, isNull } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { formatDate } from "../lib/format";
import { isVisitType, VISIT_TYPES, type VisitType } from "../lib/incentives";
import { normalizeSerial } from "../lib/serials";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { nextFirmNumber, resolveFirm } from "./firm-writer";
import { addVisitIncentive } from "./incentive-writer";
import { UserFacingError } from "./quote-writer";
import { once } from "./request-key";
import { customers, employees, files, sales, serialUnits, serviceVisits } from "./schema";
import { addUnitEvents } from "./unit-writer";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
interface By {
  userId?: string | null;
  name?: string | null;
}

export interface VisitInput {
  firmId: string;
  /** The unit's serial number; or no serial and a customer. */
  serialNo?: string | null;
  customerId?: string | null;
  visitType: string;
  complaint: string;
  employeeId: string;
  plannedDate: string;
}

/** A sold unit by serial number: the unit, its customer sale and customer. */
export async function soldUnitBySerial(conn: DB | Tx, serial: string) {
  const s = normalizeSerial(serial);
  if (!s) return null;
  const units = await conn.select().from(serialUnits).where(eq(serialUnits.serialNo, s));
  const sold = units.filter((u) => u.status === "SOLD" && u.saleId);
  if (!sold.length) return { serial: s, unit: units[0] ?? null, sale: null };
  const u = sold[0];
  const [sale] = await conn.select({ id: sales.id, customerId: sales.customerId, firmId: sales.firmId, deliveryDate: sales.deliveryDate, invoiceNo: sales.invoiceNo }).from(sales).where(eq(sales.id, u.saleId!));
  return { serial: s, unit: u, sale: sale ?? null };
}

/** New visit (service.manage). Numbered in the firm's SV series. Saved once per request key. */
export async function createVisit(db: DB, v: VisitInput, opts: { by?: By; requestKey?: string | null; today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  if (!isVisitType(v.visitType)) throw new UserFacingError("Please choose the visit type.");
  const complaint = v.complaint?.trim().replace(/\s+/g, " ") ?? "";
  if (complaint.length < 3) throw new UserFacingError("Please write the complaint or what is to be done.");
  if (!ISO.test(v.plannedDate ?? "")) throw new UserFacingError("Please choose the planned date.");
  if (v.plannedDate < "2020-01-01") throw new UserFacingError("Please check the planned date.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "service-visit", async () => {
      const firm = await resolveFirm(tx, v.firmId);
      const [man] = await tx.select().from(employees).where(eq(employees.id, v.employeeId));
      if (!man || man.job !== "SERVICE_MAN" || !man.isActive) throw new UserFacingError("Please choose the service man.");
      if (man.firmId !== firm.id) throw new UserFacingError(`${man.name} doesn't work at ${firm.shortName}. Please choose a service man of this firm.`);
      let unitId: string | null = null;
      let itemId: string | null = null;
      let saleId: string | null = null;
      let serialNo: string | null = null;
      let customerId = v.customerId || null;
      if (v.serialNo?.trim()) {
        const found = await soldUnitBySerial(tx, v.serialNo);
        if (!found?.unit) throw new UserFacingError(`${normalizeSerial(v.serialNo)} is not a serial number we know.`);
        if (!found.sale?.customerId) throw new UserFacingError(`${found.serial} hasn't been sold to a customer yet.`);
        unitId = found.unit.id;
        itemId = found.unit.itemId;
        saleId = found.sale.id;
        serialNo = found.serial;
        customerId = found.sale.customerId;
      }
      if (!customerId) throw new UserFacingError("Please scan the unit or choose the customer.");
      const [cust] = await tx.select({ id: customers.id, name: customers.companyName, village: customers.village }).from(customers).where(and(eq(customers.id, customerId), isNull(customers.deletedAt)));
      if (!cust) throw new UserFacingError("Please choose the customer.");
      const num = await nextFirmNumber(tx, firm, "SV", v.plannedDate > today ? today : v.plannedDate);
      const at = opts.at ?? new Date();
      const [row] = await tx
        .insert(serviceVisits)
        .values({ firmId: firm.id, visitNo: num.no, unitId, serialNo, itemId, customerId: cust.id, saleId, visitType: v.visitType, complaint: complaint.slice(0, 500), employeeId: man.id, plannedDate: v.plannedDate, createdBy: opts.by?.userId ?? null, createdByName: opts.by?.name ?? null, createdAt: at })
        .returning();
      if (unitId) await addUnitEvents(tx, [unitId], { kind: "SERVICE", firmId: firm.id, summary: `Service visit planned for ${formatDate(v.plannedDate)}: ${VISIT_TYPES[v.visitType as VisitType]} (${man.name})`, refType: "service_visit", refId: row.id, refNo: num.no, byName: opts.by?.name ?? null, at });
      await reportActivity(tx, { area: "Service", action: "visit", summary: `Service visit ${num.no} for ${cust.name}${serialNo ? ` (${serialNo})` : ""}: ${man.name}, ${formatDate(v.plannedDate)}`, entityType: "service_visit", entityId: row.id });
      return { id: row.id, visitNo: num.no };
    }),
  );
}

export interface DoneInput {
  workDone: string;
  notes?: string | null;
  photoFileId?: string | null;
}

/** Mark done: once only. The service man earns the visit incentive in the same transaction. */
export async function markVisitDone(db: DB, id: string, v: DoneInput, opts: { by?: By; requestKey?: string | null; today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  const workDone = v.workDone?.trim().replace(/\s+/g, " ") ?? "";
  if (workDone.length < 3) throw new UserFacingError("Please write the work done.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "visit-done", async () => {
      const [visit] = await tx.select().from(serviceVisits).where(eq(serviceVisits.id, id)).for("update");
      if (!visit) throw new UserFacingError("This visit could not be found.");
      if (visit.status === "DONE") throw new UserFacingError(`This visit was already marked done${visit.doneByName ? ` by ${visit.doneByName}` : ""}${visit.doneOn ? ` on ${formatDate(visit.doneOn)}` : ""}.`);
      if (v.photoFileId) {
        const [f] = await tx.select({ kind: files.kind }).from(files).where(eq(files.id, v.photoFileId));
        if (!f || f.kind !== "VISIT") throw new UserFacingError("That photo could not be found. Please upload it again.");
      }
      const at = opts.at ?? new Date();
      const [done] = await tx
        .update(serviceVisits)
        .set({ status: "DONE", workDone: workDone.slice(0, 1000), notes: v.notes?.trim().slice(0, 1000) || null, photoFileId: v.photoFileId || null, doneOn: today, doneAt: at, doneByName: opts.by?.name ?? null })
        .where(eq(serviceVisits.id, visit.id))
        .returning();
      const incentive = await addVisitIncentive(tx, { id: done.id, firmId: done.firmId, visitNo: done.visitNo, employeeId: done.employeeId, doneOn: today }, opts.by);
      if (done.unitId) await addUnitEvents(tx, [done.unitId], { kind: "SERVICE", firmId: done.firmId, summary: `Service visit done: ${workDone.slice(0, 160)}`, refType: "service_visit", refId: done.id, refNo: done.visitNo, byName: opts.by?.name ?? null, at });
      await reportActivity(tx, { area: "Service", action: "visit done", summary: `Service visit ${done.visitNo} done`, entityType: "service_visit", entityId: done.id });
      return { id: done.id, visitNo: done.visitNo, incentivePaise: incentive?.amountPaise ?? 0 };
    }),
  );
}
