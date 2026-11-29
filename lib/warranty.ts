/**
 * Warranty by part: pure rules (dates are India dates, YYYY-MM-DD).
 * A part covered for N months from the start date is covered until the same day N months later
 * (delivered 10 Jan 2026: 24 months = until 10 Jan 2028; 6 months = until 10 Jul 2026).
 * The start is the delivery date (default, "confirm with owner").
 */
import type { SavedWarrantyPart, WarrantyPart } from "@/db/schema";

/** 2026-01-31 + 1 month = 2026-02-28 (the last day of a shorter month). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** The product's warranty template, copied onto a sold unit with its own dates. Never recalculated later. */
export function warrantyFrom(template: WarrantyPart[] | null | undefined, startDate: string): SavedWarrantyPart[] {
  return (template ?? []).map((p) => ({ part: p.part, months: p.months, covers: p.covers, excludes: p.excludes, startDate, endDate: p.months > 0 ? addMonths(startDate, p.months) : startDate }));
}

export type PartState = "ACTIVE" | "EXPIRED" | "NOT_COVERED";

const long = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/** "Active (until 10 Jan 2028)", "Expired (on 10 Jul 2026)" or "Not covered", on this India date. */
export function partStatus(p: Pick<SavedWarrantyPart, "months" | "endDate">, today: string): { state: PartState; text: string } {
  if (!p.months) return { state: "NOT_COVERED", text: "Not covered" };
  return today <= p.endDate ? { state: "ACTIVE", text: `Active (until ${long(p.endDate)})` } : { state: "EXPIRED", text: `Expired (on ${long(p.endDate)})` };
}

/** The product as a whole: Covered, Partly covered (parts differ; confirm with owner), Expired, or No warranty. */
export function productStatus(parts: Pick<SavedWarrantyPart, "months" | "endDate">[], today: string): { state: "COVERED" | "PARTLY" | "EXPIRED" | "NONE"; text: string } {
  const states = parts.map((p) => partStatus(p, today).state).filter((s) => s !== "NOT_COVERED");
  if (!states.length) return { state: "NONE", text: "No warranty" };
  if (states.every((s) => s === "ACTIVE")) return { state: "COVERED", text: "Covered" };
  if (states.every((s) => s === "EXPIRED")) return { state: "EXPIRED", text: "Expired" };
  return { state: "PARTLY", text: "Partly covered" };
}

/** One line for an invoice: "Gearbox 24 months (until 10 Jan 2028): gears and bearings. Not covered: stones." */
export function warrantyLine(p: SavedWarrantyPart): string {
  return `${p.part} ${p.months} months${p.months ? ` (until ${long(p.endDate)})` : ""}${p.covers ? `: ${p.covers}.` : "."}${p.excludes ? ` Not covered: ${p.excludes}.` : ""}`;
}
