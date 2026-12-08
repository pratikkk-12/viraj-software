/** Incentives and service visits: pure rules (no database). Money in whole paise; quantity × amount with decimal.js. */
import Decimal from "decimal.js";
import { formatINRShort } from "./pricing";

export const RULE_KINDS = { FIXED: "Fixed amount per unit", PCT: "% of the selling price (before GST)" } as const;
export type RuleKind = keyof typeof RULE_KINDS;
export const isRuleKind = (v: unknown): v is RuleKind => typeof v === "string" && v in RULE_KINDS;

export const INCENTIVE_KINDS = { SALE: "Sale", SERVICE: "Service visit", MANUAL: "Added by owner" } as const;
export type IncentiveKind = keyof typeof INCENTIVE_KINDS;
export const INCENTIVE_STATUSES = { EARNED: "Earned", PAID: "Paid" } as const;

/** Paying incentives on their own ("Pay now") is saved as this expense category (payroll.view only). */
export const INCENTIVE_PAYMENT = "Incentive";

export interface RuleLike {
  kind: string;
  amountPaise: number;
  pct: string | null;
  isActive: boolean;
  fromDate: string;
}

/** Does the rule apply to a sale on this day? */
export const ruleApplies = (r: RuleLike, day: string) => r.isActive && r.fromDate <= day;

/** What one sale line earns: FIXED = amount × quantity; PCT = % of the line's taxable value. Rounded to the paisa. */
export function lineIncentivePaise(r: Pick<RuleLike, "kind" | "amountPaise" | "pct">, line: { qty: Decimal.Value; taxablePaise: number }): number {
  const v = r.kind === "PCT" ? new Decimal(line.taxablePaise).times(r.pct ?? 0).dividedBy(100) : new Decimal(line.qty).times(r.amountPaise);
  return Math.max(0, v.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber());
}

/** "₹500 per unit" or "1.5% of the price before GST". */
export function ruleText(r: Pick<RuleLike, "kind" | "amountPaise" | "pct">): string {
  return r.kind === "PCT" ? `${new Decimal(r.pct ?? 0).toString()}% of the price before GST` : `${formatINRShort(r.amountPaise)} per unit`;
}

export const VISIT_TYPES = { WARRANTY_REPAIR: "Warranty repair", FREE_SERVICE: "Free service", PAID_SERVICE: "Paid service", INSTALLATION: "Installation or demo" } as const;
export type VisitType = keyof typeof VISIT_TYPES;
export const isVisitType = (v: unknown): v is VisitType => typeof v === "string" && v in VISIT_TYPES;
export const VISIT_STATUSES = { OPEN: "Open", DONE: "Done" } as const;
