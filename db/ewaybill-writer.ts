/**
 * E-way bills of tax and interfirm invoices.
 *
 * - When a bill that needs one is saved (lib/ewaybill-rules, limits from Settings > E-way bill), its
 *   e-way bill row is made in the same transaction with status Needed. The decision is kept with the
 *   bill, like its terms: later limit changes don't change saved bills.
 * - The number is made on the government site (from the downloaded file) and typed in later. Adding,
 *   cancelling or marking Not needed never changes the bill itself. Every step is logged.
 * - Interfirm dispatch is blocked while the number is missing.
 * Free of Next.js imports so scripts and tests can use it.
 */
import { and, eq, inArray, ne } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { cleanEwbNo, cleanVehicleNo, DEFAULT_EWB_LIMITS, ewbNeed, ewbNoLooksRight, formatEwbNo, goodsValuePaise, isTransportMode, MAX_DISTANCE_KM, OPEN_STATUSES, tooOldProblem, transporterIdLooksRight, VEHICLE_PROBLEM, vehicleNoLooksRight, type EwbLimits, type EwbStatus, type TransportMode } from "../lib/ewaybill-rules";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { once } from "./request-key";
import { UserFacingError } from "./quote-writer";
import { ewayBills, sales, settings, type EwbStep } from "./schema";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
type Conn = DB | Tx;
export interface EwbBy {
  name?: string | null;
}
const step = (by: EwbBy | undefined, at = new Date()): EwbStep => ({ at: at.toISOString(), by: by?.name ?? null });

/** Settings > E-way bill (the defaults when Settings has none yet). */
export async function ewbLimits(conn: Conn): Promise<EwbLimits> {
  const [s] = await conn.select({ inter: settings.ewbInterStatePaise, states: settings.ewbStateLimits }).from(settings).where(eq(settings.id, 1));
  return s ? { interStatePaise: s.inter, stateLimits: s.states ?? {} } : DEFAULT_EWB_LIMITS;
}

/** Settings > E-way bill: the limit between states and each state's own limit (rupees, whole). */
export async function saveEwbLimits(db: DB, v: { interStatePaise: number; stateLimits: Record<string, number> }) {
  const ok = (n: number) => Number.isInteger(n) && n >= 0 && n <= 1e12;
  if (!ok(v.interStatePaise) || v.interStatePaise < 100) throw new UserFacingError("Please enter the limit between states, e.g. 50000.");
  for (const [code, n] of Object.entries(v.stateLimits)) if (!/^\d{2}$/.test(code) || !ok(n) || n < 100) throw new UserFacingError("Please check the state limits: each needs a state and an amount.");
  await db.update(settings).set({ ewbInterStatePaise: v.interStatePaise, ewbStateLimits: v.stateLimits }).where(eq(settings.id, 1));
}

/** Called by the sale and interfirm writers, in their transaction, right after the bill is saved. */
export async function openEwbOnSave(tx: Tx, sale: { id: string; firmId: string; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number }, states: { from: string; to: string }) {
  const value = goodsValuePaise(sale);
  const need = ewbNeed({ fromState: states.from, toState: states.to, goodsValuePaise: value, limits: await ewbLimits(tx) });
  if (need.needed) await tx.insert(ewayBills).values({ saleId: sale.id, firmId: sale.firmId, status: "NEEDED", reason: need.reason, goodsValuePaise: value });
  return need;
}

async function lockEwb(tx: Tx, saleId: string) {
  const [row] = await tx.select().from(ewayBills).where(eq(ewayBills.saleId, saleId)).for("update");
  if (!row) throw new UserFacingError("This bill doesn't need an e-way bill.");
  const [sale] = await tx.select({ invoiceNo: sales.invoiceNo, invoiceDate: sales.invoiceDate, kind: sales.kind }).from(sales).where(eq(sales.id, saleId));
  return { row, sale };
}

/** Interfirm dispatch: refused while an e-way bill is needed and has no number. */
export async function ewbBlocksDispatch(tx: Tx, saleId: string) {
  const [row] = await tx.select({ status: ewayBills.status }).from(ewayBills).where(eq(ewayBills.saleId, saleId));
  return !!row && OPEN_STATUSES.includes(row.status as EwbStatus);
}
export const DISPATCH_BLOCKED = "Add the e-way bill number before dispatch.";

export interface EwbDetailsInput {
  distanceKm?: number | null;
  transMode?: string | null;
  vehicleNo?: string | null;
  transporterName?: string | null;
  transporterId?: string | null;
  transDocNo?: string | null;
  transDocDate?: string | null;
}

/** Cleans and checks the transport details; each problem in plain words. */
export function cleanEwbDetails(v: EwbDetailsInput) {
  const mode: TransportMode = isTransportMode(v.transMode) ? v.transMode : "ROAD";
  const km = v.distanceKm == null || (v.distanceKm as unknown) === "" ? null : Number(v.distanceKm);
  if (km != null && (!Number.isInteger(km) || km < 1 || km > MAX_DISTANCE_KM)) throw new UserFacingError(`Distance should be whole kilometres, from 1 to ${MAX_DISTANCE_KM}.`);
  const vehicleNo = cleanVehicleNo(v.vehicleNo) || null;
  if (vehicleNo && !vehicleNoLooksRight(vehicleNo)) throw new UserFacingError(VEHICLE_PROBLEM);
  const transporterId = v.transporterId?.trim().toUpperCase() || null;
  if (transporterId && !transporterIdLooksRight(transporterId)) throw new UserFacingError("Transporter ID looks wrong (a GSTIN or 15-character transporter ID).");
  const transDocDate = v.transDocDate?.trim() || null;
  if (transDocDate && !ISO.test(transDocDate)) throw new UserFacingError("Please choose the transport document date.");
  return {
    distanceKm: km,
    transMode: mode,
    vehicleNo,
    transporterName: v.transporterName?.trim().slice(0, 25) || null,
    transporterId,
    transDocNo: v.transDocNo?.trim().slice(0, 15) || null,
    transDocDate,
  };
}

/** Distance, vehicle and transporter for the file. Not after the number is entered (change Part B on the site). */
export async function saveEwbDetails(db: DB, saleId: string, v: EwbDetailsInput, opts: { by?: EwbBy } = {}) {
  const d = cleanEwbDetails(v);
  return db.transaction(async (tx) => {
    const { row } = await lockEwb(tx, saleId);
    if (row.status === "MADE") throw new UserFacingError("The e-way bill is already made. Change the vehicle on the e-way bill site (Part B).");
    const [r] = await tx
      .update(ewayBills)
      .set({ ...d, detailsChanged: step(opts.by) })
      .where(eq(ewayBills.id, row.id))
      .returning();
    return r;
  });
}

/** After "Download e-way bill file": Needed (or Cancelled) becomes File downloaded. */
export async function markEwbFileDownloaded(db: DB | Tx, saleIds: string[], opts: { by?: EwbBy } = {}) {
  if (!saleIds.length) return;
  await db
    .update(ewayBills)
    .set({ status: "FILE_DOWNLOADED", fileDownloaded: step(opts.by) })
    .where(and(inArray(ewayBills.saleId, saleIds), inArray(ewayBills.status, ["NEEDED", "CANCELLED"])));
}

export interface EwbNumberInput {
  ewbNo: string;
  /** yyyy-mm-dd */
  madeOn: string;
  /** yyyy-mm-dd */
  validTill: string;
}

/** "Enter e-way bill number": 12 digits, the day it was made and valid till. Once per request key. */
export async function enterEwbNumber(db: DB, saleId: string, v: EwbNumberInput, opts: { by?: EwbBy; requestKey?: string | null; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  const no = cleanEwbNo(v.ewbNo);
  if (!ewbNoLooksRight(v.ewbNo)) throw new UserFacingError("The e-way bill number has 12 digits, e.g. 1812 3456 7890.");
  if (!ISO.test(v.madeOn ?? "")) throw new UserFacingError("Please choose the date the e-way bill was made.");
  if (!ISO.test(v.validTill ?? "")) throw new UserFacingError("Please choose the Valid till date shown on the e-way bill.");
  if (v.madeOn > today) throw new UserFacingError("The date made can't be in the future.");
  if (v.validTill < v.madeOn) throw new UserFacingError("Valid till can't be before the date made.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "ewb-number", async () => {
      const { row, sale } = await lockEwb(tx, saleId);
      if (row.status === "MADE") throw new UserFacingError(`This bill already has e-way bill no. ${formatEwbNo(row.ewbNo ?? "")}. If it was cancelled on the site, mark it cancelled first.`);
      if (v.madeOn < sale.invoiceDate) throw new UserFacingError("The date made can't be before the bill date.");
      const old = tooOldProblem(sale.invoiceDate, v.madeOn);
      if (old) throw new UserFacingError(old);
      const [dup] = await tx.select({ id: ewayBills.id }).from(ewayBills).where(and(eq(ewayBills.ewbNo, no), ne(ewayBills.id, row.id)));
      if (dup) throw new UserFacingError(`E-way bill no. ${formatEwbNo(no)} is already on another bill. Please check the number.`);
      await tx
        .update(ewayBills)
        .set({ status: "MADE", ewbNo: no, madeOn: v.madeOn, validTill: v.validTill, cancelReason: null, numberEntered: step(opts.by) })
        .where(eq(ewayBills.id, row.id));
      await reportActivity(tx, { area: sale.kind === "INTERFIRM" ? "Interfirm" : "Sales", action: "e-way bill added", summary: `E-way bill no. ${formatEwbNo(no)} added to ${sale.invoiceNo}`, entityType: "sale", entityId: saleId });
      return { ewbNo: no };
    }),
  );
}

/** "Cancelled on the site", with a reason. The old number is kept in the history; a new one can be entered. */
export async function cancelEwb(db: DB, saleId: string, reason: string, opts: { by?: EwbBy } = {}) {
  const why = reason?.trim().replace(/\s+/g, " ") ?? "";
  if (why.length < 3) throw new UserFacingError("Please give the reason it was cancelled.");
  return db.transaction(async (tx) => {
    const { row, sale } = await lockEwb(tx, saleId);
    if (row.status !== "MADE" || !row.ewbNo) throw new UserFacingError("There is no e-way bill number to cancel.");
    const s = step(opts.by);
    await tx
      .update(ewayBills)
      .set({ status: "CANCELLED", cancelReason: why.slice(0, 300), ewbNo: null, madeOn: null, validTill: null, cancelled: s, cancelledNos: [...row.cancelledNos, { ewbNo: row.ewbNo, madeOn: row.madeOn, cancelledAt: s.at, reason: why.slice(0, 300), by: s.by }] })
      .where(eq(ewayBills.id, row.id));
    await reportActivity(tx, { area: sale.kind === "INTERFIRM" ? "Interfirm" : "Sales", action: "e-way bill cancelled", summary: `E-way bill no. ${formatEwbNo(row.ewbNo)} of ${sale.invoiceNo} cancelled on the site: ${why}`, entityType: "sale", entityId: saleId });
  });
}

/** "Not needed", with a reason (Owner and Accounts: the action checks). Not once a number is entered. */
export async function markEwbNotNeeded(db: DB, saleId: string, reason: string, opts: { by?: EwbBy } = {}) {
  const why = reason?.trim().replace(/\s+/g, " ") ?? "";
  if (why.length < 3) throw new UserFacingError("Please give the reason it isn't needed.");
  return db.transaction(async (tx) => {
    const { row, sale } = await lockEwb(tx, saleId);
    if (row.status === "MADE") throw new UserFacingError("This bill has an e-way bill number. Mark it cancelled on the site first.");
    if (row.status === "NOT_NEEDED") return;
    await tx
      .update(ewayBills)
      .set({ status: "NOT_NEEDED", notNeededReason: why.slice(0, 300), markedNotNeeded: step(opts.by) })
      .where(eq(ewayBills.id, row.id));
    await reportActivity(tx, { area: sale.kind === "INTERFIRM" ? "Interfirm" : "Sales", action: "e-way bill not needed", summary: `E-way bill of ${sale.invoiceNo} marked Not needed: ${why}`, entityType: "sale", entityId: saleId });
  });
}
