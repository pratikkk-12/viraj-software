/** Crane income: pure rules (no database). Money in whole paise; quantity × rate with decimal.js. */
import Decimal from "decimal.js";

export const CHARGE_BY = { HOURS: "Hours", DAYS: "Days", FIXED: "Fixed amount" } as const;
export type ChargeBy = keyof typeof CHARGE_BY;
export const isChargeBy = (v: unknown): v is ChargeBy => typeof v === "string" && v in CHARGE_BY;

/** Up to 2 decimals, e.g. "3.5" hours. */
export const QTY_REGEX = /^\d{1,5}(\.\d{1,2})?$/;

/** The amount of a crane job: hours or days × rate, rounded to the paisa; Fixed = the rate itself. */
export function craneAmountPaise(chargeBy: ChargeBy, qty: string, ratePaise: number): number {
  if (chargeBy === "FIXED") return ratePaise;
  return new Decimal(qty || 0).times(ratePaise).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/** "3.5 hours × ₹1,800" style quantity words. */
export function qtyWords(chargeBy: ChargeBy, qty: string): string {
  if (chargeBy === "FIXED") return "Fixed";
  const n = new Decimal(qty || 0);
  const unit = chargeBy === "HOURS" ? "hour" : "day";
  return `${n.toString()} ${unit}${n.eq(1) ? "" : "s"}`;
}
