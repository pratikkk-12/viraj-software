/**
 * Costs as the Accountant's login sees them (Settings > Accountant view, Owner only).
 *
 * The real unit cost × (1 + %), rounded to the nearest rupee; every value is then quantity × that
 * rounded unit cost, so the Accountant's screens and downloads add up exactly. Done only here, on
 * the server, for people with "money.accountant_costs" (the built-in Accountant role). Nothing
 * adjusted is ever saved, and bills, GST, e-invoice and e-way bill files, statements, interfirm
 * bills, CA exports and anything sent to customers or suppliers never pass through it.
 */
import "server-only";
import { eq, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { isMarked, mark } from "@/lib/auth/cost-marks";
import { D } from "@/lib/inventory/numbers";

type Who = Parameters<typeof can>[0];

/** True for the Accountant's login (costs shown at the Owner's %). */
export const accountantView = (me: Who) => can(me, "money.accountant_costs");

/** The % to add for this person: null for everyone except the Accountant (and when it is 0). Read fresh every time. */
export async function costMarkup(me: Who): Promise<number | null> {
  if (!accountantView(me)) return null;
  const [s] = await db.select({ pct: settings.accountantCostPct }).from(settings).where(eq(settings.id, 1));
  const pct = Number(s?.pct ?? 10);
  return pct > 0 ? pct : null;
}

/** A unit cost in rupees (e.g. "41250.0000") × (1 + pct/100), rounded to the rupee. Keeps strings as strings. */
export function markUpRupees<T extends string | number | null | undefined>(unit: T, pct: number): T {
  if (unit == null || unit === "") return unit;
  const r = D(unit).mul(D(1).add(D(pct).div(100))).toDecimalPlaces(0, 4 /* ROUND_HALF_UP */);
  return (typeof unit === "string" ? r.toFixed(4) : r.toNumber()) as T;
}

/** A unit cost in paise × (1 + pct/100), rounded to the rupee (a whole number of rupees, in paise). */
export function markUpPaise<T extends number | null | undefined>(unitPaise: T, pct: number): T {
  if (unitPaise == null) return unitPaise;
  return (markUpRupees(unitPaise / 100, pct) * 100) as T;
}

/**
 * SQL for a unit cost column at the Accountant's rate (or the column itself when pct is null), so
 * totals worked out in the database are quantity × the same rounded unit cost.
 */
export function unitCostSql(col: SQL, pct: number | null): SQL {
  if (pct == null) return col;
  return sql`round(${col} * ${String(1 + pct / 100)}::numeric)`;
}

// ---- the stock loaders' data -------------------------------------------------------------------------

/** Unit costs in rupees, in the order a value is worked out from. */
const UNIT_RUPEES = ["avgCost", "unitCost", "rate", "lastRate", "lastPurchaseRate", "avg_cost", "unit_cost", "last_rate", "supplier_rate"];
/** Unit costs in paise. */
const UNIT_PAISE = ["ratePaise"];
/** Values (paise) and which quantities each is worked out from. */
const VALUE_QTY: Record<string, string[]> = {
  valuePaise: ["qtyOnHand", "qty", "qtyIn", "qtyOut"],
  value: ["qtyIn", "qtyOut", "qty_in", "qty_out"],
};
/** Every other money-from-cost field: blanked for the Accountant when it can't be worked out from a unit cost. */
const OTHER_VALUES = new Set([
  "valueInPaise", "valueOutPaise", "costPaise", "lossPaise", "gainPaise", "boughtThisYearPaise", "stockValuePaise", "totalValuePaise", "valueUsedPaise", "amountPaise",
]);
const COST_LISTS = new Set(["supplierRates"]);

/** Marks an object as already at the Accountant's rate (e.g. a total worked out with unitCostSql). */
export const alreadyMarkedUp = <T extends object>(o: T): T => mark(o);

const num = (x: unknown) => (x == null || x === "" ? 0 : Number(x));

/**
 * The Accountant's copy of a stock loader's data (any depth): unit costs at the % (rounded to the
 * rupee) and values recomputed as quantity × that unit cost. A cost figure that can't be recomputed
 * that way is blanked (null), never left real. Returns new objects; the data passed in is not changed.
 */
export function markUpCosts<T>(data: T, pct: number | null): T {
  if (pct == null) return data;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v instanceof Map) return new Map([...v].map(([k, x]) => [k, walk(x)]));
    if (!v || typeof v !== "object" || v instanceof Date) return v;
    if (isMarked(v)) return v;
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) {
      if (UNIT_RUPEES.includes(k)) out[k] = markUpRupees(x as string | number | null, pct);
      else if (UNIT_PAISE.includes(k)) out[k] = typeof x === "number" ? markUpPaise(x, pct) : null;
      else if (k in VALUE_QTY) out[k] = null; // worked out below
      else if (OTHER_VALUES.has(k)) out[k] = null;
      else if (COST_LISTS.has(k)) out[k] = Array.isArray(x) ? [] : {};
      else out[k] = walk(x);
    }
    const unitKey = UNIT_RUPEES.find((k) => k in o && o[k] != null && o[k] !== "");
    for (const [k, qtys] of Object.entries(VALUE_QTY)) {
      if (!(k in o) || o[k] == null) continue;
      const qtyKey = qtys.find((q) => q in o && num(o[q]) !== 0) ?? qtys.find((q) => q in o);
      if (!unitKey || !qtyKey) continue; // stays null
      const unit = num(out[unitKey]);
      const sign = num(o[k]) < 0 ? -1 : 1;
      out[k] = sign * D(Math.abs(num(o[qtyKey]))).mul(unit).mul(100).toDecimalPlaces(0, 4).toNumber();
      if (typeof o[k] === "string") out[k] = String(out[k]);
    }
    return mark(out);
  };
  return walk(data) as T;
}
