/**
 * Invoice and purchase maths for products (dealers): each line has its own GST rate.
 * All money is whole paise; quantity x rate uses decimal.js, so there is no floating-point rounding.
 * Same state: CGST + SGST (half each). Different states: IGST.
 */
import Decimal from "decimal.js";
import { amountInWords } from "../pricing";

export interface TradeLineInput {
  qty: string | number;
  /** Rate per unit before GST, in paise. */
  ratePaise: number;
  /** Discount on the whole line, in paise (before GST). */
  discountPaise?: number;
  gstPct: string | number;
}

export interface TradeLineResult {
  qty: string;
  ratePaise: number;
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  gstPct: string;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

export interface TradeTotals {
  lines: TradeLineResult[];
  intraState: boolean;
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalBeforeRoundPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  amountInWords: string;
}

const pctOf = (paise: number, pct: Decimal.Value) => new Decimal(paise).times(pct).dividedBy(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();

export function tradeLine(l: TradeLineInput, intraState: boolean): TradeLineResult {
  const qty = new Decimal(l.qty);
  const gst = new Decimal(l.gstPct);
  if (!qty.isFinite() || qty.lte(0)) throw new Error("Quantity must be more than 0.");
  if (!Number.isInteger(l.ratePaise) || l.ratePaise < 0) throw new Error("Rate must be whole paise, 0 or more.");
  if (gst.lt(0) || gst.gt(28)) throw new Error("GST rate must be from 0% to 28%.");
  const grossPaise = qty.times(l.ratePaise).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  const discountPaise = l.discountPaise ?? 0;
  if (!Number.isInteger(discountPaise) || discountPaise < 0 || discountPaise > grossPaise) throw new Error("The discount can't be more than the line amount.");
  const taxablePaise = grossPaise - discountPaise;
  const cgstPaise = intraState ? pctOf(taxablePaise, gst.dividedBy(2)) : 0;
  const sgstPaise = intraState ? pctOf(taxablePaise, gst.dividedBy(2)) : 0;
  const igstPaise = intraState ? 0 : pctOf(taxablePaise, gst);
  return {
    qty: qty.toFixed(3),
    ratePaise: l.ratePaise,
    grossPaise,
    discountPaise,
    taxablePaise,
    gstPct: gst.toFixed(2),
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalPaise: taxablePaise + cgstPaise + sgstPaise + igstPaise,
  };
}

/** Lines and invoice totals, rounded to the nearest rupee (the round off shows separately). */
export function tradeTotals(lines: TradeLineInput[], intraState: boolean): TradeTotals {
  const results = lines.map((l) => tradeLine(l, intraState));
  const sum = (k: keyof Omit<TradeLineResult, "qty" | "gstPct">) => results.reduce((a, l) => a + (l[k] as number), 0);
  const totalBeforeRoundPaise = sum("totalPaise");
  const totalPaise = Math.round(totalBeforeRoundPaise / 100) * 100;
  return {
    lines: results,
    intraState,
    grossPaise: sum("grossPaise"),
    discountPaise: sum("discountPaise"),
    taxablePaise: sum("taxablePaise"),
    cgstPaise: sum("cgstPaise"),
    sgstPaise: sum("sgstPaise"),
    igstPaise: sum("igstPaise"),
    totalBeforeRoundPaise,
    roundOffPaise: totalPaise - totalBeforeRoundPaise,
    totalPaise,
    amountInWords: amountInWords(totalPaise),
  };
}

/** Rupees typed by a person ("78,000" or "65000.50") to paise, or null if it doesn't look like money. */
export function rupeesToPaise(v: string | number | null | undefined): number | null {
  const t = String(v ?? "").replace(/[,₹\s]/g, "");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(t)) return null;
  return new Decimal(t).times(100).toNumber();
}
