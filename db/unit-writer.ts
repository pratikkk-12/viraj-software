/**
 * Serial units: creating them, locking them, and their timeline. Kept free of Next.js imports.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { normalizeSerial } from "../lib/serials";
import type { DB, Tx } from "./client";
import { UserFacingError } from "./quote-writer";
import { firms, invItems, serialUnits, unitEvents, type SerialUnit } from "./schema";

export type UnitEventKind = "PURCHASED" | "INTERFIRM_SOLD" | "DISPATCHED" | "RECEIVED" | "SOLD" | "DELIVERED" | "WARRANTY" | "COUNTED" | "SERVICE" | "CANCELLED" | "RETURNED" | "LOST" | "FOUND" | "SUPPLIER_RETURN";

export interface UnitEventInput {
  kind: UnitEventKind;
  firmId: string | null;
  summary: string;
  refType?: string | null;
  refId?: string | null;
  refNo?: string | null;
  /** Purchase rate, supplier, supplier invoice: removed on the server for people who may not see them. */
  restricted?: Record<string, string | number | null> | null;
  byName?: string | null;
  at?: Date;
}

export async function addUnitEvents(tx: Tx | DB, unitIds: string[], e: UnitEventInput) {
  if (!unitIds.length) return;
  await tx.insert(unitEvents).values(unitIds.map((unitId) => ({ unitId, ...e, at: e.at ?? new Date() })));
}

/**
 * Locks units by serial number for one product (sorted, so two saves never wait in a circle).
 * Throws a plain message for any serial number that doesn't exist.
 */
export async function lockUnitsBySerial(tx: Tx, itemId: string, serials: string[]): Promise<Map<string, SerialUnit>> {
  const want = [...new Set(serials.map(normalizeSerial))].sort();
  if (!want.length) return new Map();
  const rows = await tx
    .select()
    .from(serialUnits)
    .where(and(eq(serialUnits.itemId, itemId), inArray(serialUnits.serialNo, want)))
    .orderBy(asc(serialUnits.id))
    .for("update");
  const found = new Map(rows.map((r) => [r.serialNo, r]));
  const missing = want.filter((s) => !found.has(s));
  if (missing.length) {
    const [it] = await tx.select({ name: invItems.name }).from(invItems).where(eq(invItems.id, itemId));
    throw new UserFacingError(`${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not a serial number of ${it?.name ?? "this product"}.`);
  }
  return found;
}

/** Locks units by id (sorted). */
export async function lockUnits(tx: Tx, unitIds: string[]): Promise<SerialUnit[]> {
  const ids = [...new Set(unitIds)].sort();
  if (!ids.length) return [];
  return tx.select().from(serialUnits).where(inArray(serialUnits.id, ids)).orderBy(asc(serialUnits.id)).for("update");
}

/** "RT-101 is already sold (invoice B2/2026-27/0081)", "RT-101 is in Branch 3", ... for a unit that can't be used here. */
export async function unitNotAvailableReason(tx: Tx | DB, u: SerialUnit, firmId: string): Promise<string | null> {
  if (u.status === "AVAILABLE" && u.firmId === firmId) return null;
  const firmName = async (id: string | null) => (id ? ((await tx.select({ n: firms.shortName }).from(firms).where(eq(firms.id, id)))[0]?.n ?? "another firm") : "another firm");
  if (u.status === "SOLD") {
    const r = await tx.execute<{ invoice_no: string | null; kind: string }>(sql`select s.invoice_no, s.kind from sales s where s.id = ${u.saleId}`);
    const inv = r.rows[0];
    return `${u.serialNo} is already sold${inv?.invoice_no ? ` (invoice ${inv.invoice_no})` : ""}.`;
  }
  if (u.status === "IN_TRANSIT") return `${u.serialNo} is in transit to ${await firmName(u.toFirmId)}.`;
  if (u.status === "RESERVED") return `${u.serialNo} is reserved for an interfirm sale to ${await firmName(u.toFirmId)}.`;
  return `${u.serialNo} is in ${await firmName(u.firmId)}, not this firm.`;
}
