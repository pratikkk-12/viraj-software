/**
 * Points (what used to be incentives): pure rules, no database. Points are whole numbers, never money;
 * rupees appear only when points are paid out ("Value of 1 point" suggests the amount).
 */
import Decimal from "decimal.js";

export const INCENTIVE_KINDS = { SALE: "Sale", SERVICE: "Service visit", MANUAL: "Added by owner", TAKEN_BACK: "Taken back (bill cancelled or returned)" } as const;
export type IncentiveKind = keyof typeof INCENTIVE_KINDS;

/** Paying out points on their own is saved as this expense category (payroll.view only). */
export const POINTS_PAYOUT = "Points payout";
/** Legacy category of incentives paid with "Pay now" before points. */
export const INCENTIVE_PAYMENT = "Incentive";

/** Largest number of points in one rule, entry or payout. */
export const MAX_POINTS = 10_00_000;

export interface RuleLike {
  points: number;
  isActive: boolean;
  fromDate: string;
}

/** Does the rule apply to a sale on this day? */
export const ruleApplies = (r: RuleLike, day: string) => r.isActive && r.fromDate <= day && r.points > 0;

/** Points for one sale line: points per unit × quantity, rounded to a whole point. */
export function linePoints(pointsPerUnit: number, qty: Decimal.Value): number {
  return Math.max(0, new Decimal(qty).times(pointsPerUnit).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber());
}

/** "1 point", "1,250 points" */
export function pointsText(n: number): string {
  return `${n.toLocaleString("en-IN")} ${Math.abs(n) === 1 ? "point" : "points"}`;
}

/** "500 points per unit" */
export const ruleText = (r: Pick<RuleLike, "points">) => `${pointsText(r.points)} per unit`;

/** The rupees suggested for paying out points (points × value of 1 point), in paise. */
export const suggestedPaise = (points: number, pointValuePaise: number) => Math.max(0, Math.round(points * pointValuePaise));

/** Is this a whole number of points between 1 and MAX_POINTS? */
export const validPoints = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= MAX_POINTS;

export const VISIT_TYPES = { WARRANTY_REPAIR: "Warranty repair", FREE_SERVICE: "Free service", PAID_SERVICE: "Paid service", INSTALLATION: "Installation or demo" } as const;
export type VisitType = keyof typeof VISIT_TYPES;
export const isVisitType = (v: unknown): v is VisitType => typeof v === "string" && v in VISIT_TYPES;
export const VISIT_STATUSES = { OPEN: "Open", DONE: "Done" } as const;

/** Points per completed visit when the owner hasn't set one. */
export const DEFAULT_VISIT_POINTS = 250;

/** Points per visit type: the saved ones, 250 for any not set. */
export function visitPointsOf(saved: Record<string, number> | null | undefined): Record<VisitType, number> {
  return Object.fromEntries((Object.keys(VISIT_TYPES) as VisitType[]).map((t) => [t, Number.isInteger(saved?.[t]) && saved![t] >= 0 ? saved![t] : DEFAULT_VISIT_POINTS])) as Record<VisitType, number>;
}
