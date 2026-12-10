/**
 * Service visits (module "Service"): planned for a customer's unit, done by a service man.
 * Marking a visit done is allowed once (the visit is locked FOR UPDATE), and in the same
 * transaction the service man earns his points. Other results keep it open and are logged.
 * Free of Next.js imports so scripts and tests can use it.
 */
import { and, eq, inArray, isNull } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { formatDate } from "../lib/format";
import { isVisitType, VISIT_TYPES, type VisitType } from "../lib/incentives";
import { normalizeSerial } from "../lib/serials";
import { DEFAULT_WORK_CHOICES, isOutcome, OUTCOMES } from "../lib/service";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { nextFirmNumber, resolveFirm } from "./firm-writer";
import { addVisitIncentive } from "./incentive-writer";
import { UserFacingError } from "./quote-writer";
import { usePartsOnVisit, type PartUse } from "./service-parts-writer";
import { once } from "./request-key";
import { customers, employees, files, sales, serialUnits, serviceVisitAttempts, serviceVisits, serviceWorkChoices, type WorkTile } from "./schema";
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

export interface ResultInput {
  /** lib/service OUTCOMES. */
  outcome: string;
  /** Work tiles (Settings > Service choices); at least one for Done. */
  workChoiceIds?: string[] | null;
  notes?: string | null;
  photoFileId?: string | null;
  voiceFileId?: string | null;
  /** Parts used (Done only): taken out of the firm's stock. */
  parts?: PartUse[] | null;
}

/** A photo or voice note given with a result: the right kind, uploaded for this visit. */
async function checkVisitFile(tx: Tx, fileId: string | null | undefined, kind: "VISIT" | "VOICE", visitId: string) {
  if (!fileId) return null;
  const [f] = await tx.select({ kind: files.kind, refId: files.refId }).from(files).where(eq(files.id, fileId));
  const what = kind === "VISIT" ? "photo" : "voice note";
  if (!f || f.kind !== kind || f.refId !== visitId) throw new UserFacingError(`That ${what} could not be found. Please take it again.`);
  return fileId;
}

/**
 * Mark done (or another result) for a visit. Every result is logged as an attempt. Only DONE closes
 * the visit, once only (the visit is locked FOR UPDATE), and in the same transaction earns the
 * service man his points. The other results keep the visit open, showing the latest one.
 */
export async function recordVisitResult(db: DB, id: string, v: ResultInput, opts: { by?: By; requestKey?: string | null; today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  if (!isOutcome(v.outcome)) throw new UserFacingError("Please choose what happened.");
  const outcome = v.outcome;
  const ids = [...new Set(v.workChoiceIds ?? [])];
  if (outcome === "DONE" && !ids.length) throw new UserFacingError("Please choose the work you did.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "visit-result", async () => {
      const [visit] = await tx.select().from(serviceVisits).where(eq(serviceVisits.id, id)).for("update");
      if (!visit) throw new UserFacingError("This visit could not be found.");
      if (visit.status === "DONE") throw new UserFacingError(`This visit was already marked done${visit.doneByName ? ` by ${visit.doneByName}` : ""}${visit.doneOn ? ` on ${formatDate(visit.doneOn)}` : ""}.`);
      let tiles: WorkTile[] = [];
      if (outcome === "DONE") {
        const rows = await tx.select().from(serviceWorkChoices).where(inArray(serviceWorkChoices.id, ids));
        if (rows.length !== ids.length || rows.some((r) => !r.isActive)) throw new UserFacingError("One of the work choices is no longer in use. Please choose again.");
        const byId = new Map(rows.map((r) => [r.id, r]));
        tiles = ids.map((x) => byId.get(x)!).sort((a, b) => a.sortOrder - b.sortOrder).map((r) => ({ id: r.id, en: r.labelEn, mr: r.labelMr }));
      }
      const photoFileId = await checkVisitFile(tx, v.photoFileId, "VISIT", visit.id);
      const voiceFileId = await checkVisitFile(tx, v.voiceFileId, "VOICE", visit.id);
      const notes = v.notes?.trim().replace(/\s+/g, " ").slice(0, 1000) || null;
      const at = opts.at ?? new Date();
      const [attempt] = await tx
        .insert(serviceVisitAttempts)
        .values({ visitId: visit.id, outcome, workTiles: tiles, notes, photoFileId, voiceFileId, byUserId: opts.by?.userId ?? null, byName: opts.by?.name ?? null, at })
        .returning({ id: serviceVisitAttempts.id });
      const work = tiles.map((t) => t.en).join(", ");
      let points = 0;
      let partsResult: { used: string[]; skipped: string[] } = { used: [], skipped: [] };
      if (outcome === "DONE") {
        await tx
          .update(serviceVisits)
          .set({ status: "DONE", workTiles: tiles, workDone: work.slice(0, 1000), notes, photoFileId, voiceFileId, lastOutcome: null, lastOutcomeAt: null, doneOn: today, doneAt: at, doneByName: opts.by?.name ?? null })
          .where(eq(serviceVisits.id, visit.id));
        partsResult = await usePartsOnVisit(tx, visit, v.parts ?? [], today);
        const earned = await addVisitIncentive(tx, { id: visit.id, firmId: visit.firmId, visitNo: visit.visitNo, visitType: visit.visitType, employeeId: visit.employeeId, doneOn: today }, opts.by);
        points = earned?.points ?? 0;
      } else {
        await tx.update(serviceVisits).set({ lastOutcome: outcome, lastOutcomeAt: at }).where(eq(serviceVisits.id, visit.id));
      }
      const said = outcome === "DONE" ? `Service visit done: ${work}` : `Service visit not finished: ${OUTCOMES[outcome].en}`;
      if (visit.unitId) await addUnitEvents(tx, [visit.unitId], { kind: "SERVICE", firmId: visit.firmId, summary: said.slice(0, 200), refType: "service_attempt", refId: attempt.id, refNo: visit.visitNo, byName: opts.by?.name ?? null, at });
      await reportActivity(tx, { area: "Service", action: outcome === "DONE" ? "visit done" : "visit attempt", summary: `Service visit ${visit.visitNo}: ${OUTCOMES[outcome].en}`, entityType: "service_visit", entityId: visit.id });
      return { id: visit.id, visitNo: visit.visitNo, outcome, points, partsUsed: partsResult.used, partsSkipped: partsResult.skipped };
    }),
  );
}

// ---- Settings > Service: the work tiles ----------------------------------------------------------

/** A new database gets the default tiles (once; nothing happens when any choice exists). */
export async function ensureWorkChoices(conn: DB | Tx) {
  const [any] = await conn.select({ id: serviceWorkChoices.id }).from(serviceWorkChoices).limit(1);
  if (any) return;
  await conn.insert(serviceWorkChoices).values(DEFAULT_WORK_CHOICES.map((c, i) => ({ labelEn: c.en, labelMr: c.mr, sortOrder: (i + 1) * 10 })));
}

export interface WorkChoiceInput {
  /** Null for a new choice. */
  id: string | null;
  en: string;
  mr: string;
  isActive: boolean;
}

/**
 * Saves the whole list in the order given: renames, switches on or off, and adds new ones. A choice
 * is never deleted (saved visits keep the labels they were saved with anyway).
 */
export async function saveWorkChoices(db: DB, list: WorkChoiceInput[]) {
  if (!list.length) throw new UserFacingError("Please keep at least one choice.");
  const clean = list.map((c) => ({ ...c, en: c.en.trim().replace(/\s+/g, " "), mr: c.mr.trim().replace(/\s+/g, " ") }));
  for (const c of clean) {
    if (c.en.length < 2 || c.en.length > 60) throw new UserFacingError("Each choice needs an English name (up to 60 letters).");
    if (c.mr.length < 2 || c.mr.length > 60) throw new UserFacingError(`Please write the Marathi name for "${c.en}" (up to 60 letters).`);
  }
  const names = clean.filter((c) => c.isActive).map((c) => c.en.toLowerCase());
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) throw new UserFacingError(`"${clean.find((c) => c.en.toLowerCase() === twice)!.en}" is in the list twice.`);
  if (!clean.some((c) => c.isActive)) throw new UserFacingError("Please keep at least one choice switched on.");
  await db.transaction(async (tx) => {
    const existing = new Set((await tx.select({ id: serviceWorkChoices.id }).from(serviceWorkChoices)).map((r) => r.id));
    for (const [i, c] of clean.entries()) {
      const values = { labelEn: c.en, labelMr: c.mr, isActive: c.isActive, sortOrder: (i + 1) * 10 };
      if (c.id) {
        if (!existing.has(c.id)) throw new UserFacingError("The list changed in the meantime. Please open the page again.");
        await tx.update(serviceWorkChoices).set({ ...values, updatedAt: new Date() }).where(eq(serviceWorkChoices.id, c.id));
      } else {
        await tx.insert(serviceWorkChoices).values(values);
      }
    }
    await reportActivity(tx, { area: "Service", action: "work choices", summary: `Mark done choices saved (${clean.filter((c) => c.isActive).length} in use)`, entityType: "settings", entityId: "service" });
  });
}
