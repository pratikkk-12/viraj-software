/**
 * Incentives: rules per product, incentives earned on customer sales ("Sold by"), on completed
 * service visits, and added by the owner; paid with a salary or with "Pay now".
 *
 * - The amount is copied when it is earned, so a later rule change never alters it.
 * - EARNED → PAID. A paid incentive is never changed. Paying locks the incentives (FOR UPDATE) so
 *   two payouts can never pay the same one; every payout carries a request key (once()).
 * Free of Next.js imports so scripts and tests can use it.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import Decimal from "decimal.js";
import { reportActivity } from "../lib/auth/actor";
import { INCENTIVE_PAYMENT, isRuleKind, lineIncentivePaise, ruleApplies, ruleText } from "../lib/incentives";
import { linesTotal, modeLabel, type PaymentLine } from "../lib/payment-modes";
import { formatINRShort } from "../lib/pricing";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { nextFirmNumber, resolveFirm } from "./firm-writer";
import { insertPayment, lockEmployee } from "./payroll-shared";
import { UserFacingError } from "./quote-writer";
import { checkPaymentLines } from "./receipt-writer";
import { once } from "./request-key";
import { employees, expenses, incentiveRules, incentives, invItems, settings } from "./schema";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
type Conn = DB | Tx;
interface By {
  userId?: string | null;
  name?: string | null;
}

// ---- Rules ------------------------------------------------------------------------------------------

export interface RuleInput {
  itemId: string;
  kind: string;
  /** FIXED rules: per unit sold. */
  amountPaise?: number | null;
  /** PCT rules: e.g. "1.5". */
  pct?: string | null;
  isActive: boolean;
  fromDate: string;
}

/** Settings > Incentives: one rule per product (saving again changes it; incentives already earned stay as they are). */
export async function saveIncentiveRule(db: DB, v: RuleInput) {
  if (!isRuleKind(v.kind)) throw new UserFacingError("Please choose how the incentive is worked out.");
  if (!ISO.test(v.fromDate ?? "")) throw new UserFacingError("Please choose the date the rule starts.");
  let amountPaise = 0;
  let pct: string | null = null;
  if (v.kind === "FIXED") {
    amountPaise = v.amountPaise ?? 0;
    if (!Number.isInteger(amountPaise) || amountPaise <= 0 || amountPaise > 10_00_000_00) throw new UserFacingError("Please enter the amount per unit, e.g. 500.");
  } else {
    let d: Decimal;
    try {
      d = new Decimal((v.pct ?? "").trim() || "x");
    } catch {
      throw new UserFacingError("Please enter the percentage, e.g. 1.5.");
    }
    if (d.lte(0) || d.gt(50) || d.decimalPlaces() > 2) throw new UserFacingError("Please enter a percentage between 0.01 and 50, e.g. 1.5.");
    pct = d.toFixed(2);
  }
  return db.transaction(async (tx) => {
    const [item] = await tx.select({ id: invItems.id, name: invItems.name }).from(invItems).where(eq(invItems.id, v.itemId));
    if (!item) throw new UserFacingError("That product could not be found.");
    const row = { kind: v.kind, amountPaise, pct, isActive: v.isActive, fromDate: v.fromDate };
    const [r] = await tx.insert(incentiveRules).values({ itemId: item.id, ...row }).onConflictDoUpdate({ target: incentiveRules.itemId, set: row }).returning();
    await reportActivity(tx, { area: "Settings", action: "incentive rule", summary: `Incentive for ${item.name}: ${ruleText(r)}${r.isActive ? "" : " (off)"} from ${r.fromDate}`, entityType: "incentive_rule", entityId: r.id });
    return r;
  });
}

/** What a service man earns for a completed visit (paise). */
export async function serviceVisitAmount(conn: Conn): Promise<number> {
  const [r] = await conn.select({ v: settings.serviceVisitIncentivePaise }).from(settings).limit(1);
  return r?.v ?? 250_00;
}

export async function saveServiceVisitAmount(db: DB, paise: number) {
  if (!Number.isInteger(paise) || paise < 0 || paise > 1_00_000_00) throw new UserFacingError("Please enter the amount per visit, e.g. 250 (or 0 for none).");
  await db.update(settings).set({ serviceVisitIncentivePaise: paise });
}

// ---- Earning ----------------------------------------------------------------------------------------

/** The employee who sold a customer sale: active and in the selling firm. */
export async function checkSoldBy(tx: Tx, firmId: string, employeeId: string | null | undefined) {
  if (!employeeId) return null;
  const [e] = await tx.select().from(employees).where(eq(employees.id, employeeId));
  if (!e || !e.isActive) throw new UserFacingError("Please choose who sold it (an employee who is still working).");
  if (e.firmId !== firmId) throw new UserFacingError(`${e.name} doesn't work at this firm. Please choose who sold it.`);
  return e;
}

/** A customer sale's incentives for "Sold by", from the rules that apply on the invoice date (inside the sale's transaction). */
export async function addSaleIncentives(
  tx: Tx,
  sale: { id: string; firmId: string; invoiceNo: string; invoiceDate: string },
  soldBy: { id: string; name: string },
  lines: { id: number; itemId: string | null; description: string; qty: string; taxablePaise: number; serials: string[] | null }[],
  by: By = {},
) {
  const itemIds = [...new Set(lines.map((l) => l.itemId).filter((x): x is string => !!x))];
  if (!itemIds.length) return [];
  const rules = await tx.select().from(incentiveRules).where(inArray(incentiveRules.itemId, itemIds));
  const rows: (typeof incentives.$inferInsert)[] = [];
  for (const l of lines) {
    const r = rules.find((x) => x.itemId === l.itemId);
    if (!r || !ruleApplies(r, sale.invoiceDate)) continue;
    const amountPaise = lineIncentivePaise(r, { qty: l.qty, taxablePaise: l.taxablePaise });
    if (amountPaise <= 0) continue;
    const what = l.serials?.length ? `${l.description} (${l.serials.join(", ")})` : `${l.description} × ${new Decimal(l.qty).toString()}`;
    rows.push({ firmId: sale.firmId, employeeId: soldBy.id, kind: "SALE", amountPaise, earnedOn: sale.invoiceDate, reason: `Sold ${what} on ${sale.invoiceNo}: ${ruleText(r)}`, saleId: sale.id, saleLineId: l.id, createdByName: by.name ?? null });
  }
  if (!rows.length) return [];
  return tx.insert(incentives).values(rows).returning();
}

/** One incentive for a completed service visit (inside Mark done's transaction; the database allows one per visit). */
export async function addVisitIncentive(tx: Tx, visit: { id: string; firmId: string; visitNo: string; employeeId: string; doneOn: string }, by: By = {}) {
  const amountPaise = await serviceVisitAmount(tx);
  if (amountPaise <= 0) return null;
  const [r] = await tx
    .insert(incentives)
    .values({ firmId: visit.firmId, employeeId: visit.employeeId, kind: "SERVICE", amountPaise, earnedOn: visit.doneOn, reason: `Service visit ${visit.visitNo} done`, serviceVisitId: visit.id, createdByName: by.name ?? null })
    .onConflictDoNothing()
    .returning();
  return r ?? null;
}

export interface ManualIncentiveInput {
  employeeId: string;
  amountPaise: number;
  date: string;
  reason: string;
}

/** Added by the owner (incentives.manage): employee, amount and a reason. Saved once per request key. */
export async function addIncentive(db: DB, v: ManualIncentiveInput, opts: { by?: By; requestKey?: string | null; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  if (!Number.isInteger(v.amountPaise) || v.amountPaise <= 0) throw new UserFacingError("Please enter the amount of the incentive, e.g. 1000.");
  if (v.amountPaise > 10_00_000_00) throw new UserFacingError("That amount looks too large for an incentive. Please check it.");
  const reason = v.reason?.trim().replace(/\s+/g, " ") ?? "";
  if (reason.length < 5) throw new UserFacingError("Please write the reason, e.g. \"Closed the 10-rotavator deal with Patil Farms\".");
  if (!ISO.test(v.date ?? "")) throw new UserFacingError("Please choose the date.");
  if (v.date > today) throw new UserFacingError("The date can't be in the future.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "incentive", async () => {
      const e = await lockEmployee(tx, v.employeeId);
      const [r] = await tx.insert(incentives).values({ firmId: e.firmId, employeeId: e.id, kind: "MANUAL", amountPaise: v.amountPaise, earnedOn: v.date, reason: reason.slice(0, 300), createdByName: opts.by?.name ?? null }).returning();
      await reportActivity(tx, { area: "Employees", action: "incentive", summary: `Incentive for ${e.name}: ${formatINRShort(v.amountPaise)} (${reason.slice(0, 80)})`, entityType: "incentive", entityId: r.id });
      return { id: r.id };
    }),
  );
}

// ---- Paying -----------------------------------------------------------------------------------------

/** Locks these incentives (FOR UPDATE) and checks they are this employee's and still unpaid. Returns their total. */
export async function lockUnpaidIncentives(tx: Tx, employeeId: string, ids: string[]): Promise<number> {
  const list = [...new Set(ids)];
  if (!list.length) return 0;
  const rows = await tx.select().from(incentives).where(inArray(incentives.id, list)).orderBy(asc(incentives.id)).for("update");
  if (rows.length !== list.length || rows.some((r) => r.employeeId !== employeeId)) throw new UserFacingError("Some of those incentives could not be found for this employee. Please refresh and try again.");
  if (rows.some((r) => r.status !== "EARNED")) throw new UserFacingError("Some of those incentives are already paid. Please refresh and try again.");
  return rows.reduce((a, r) => a + r.amountPaise, 0);
}

/** Marks locked incentives paid with this salary or payment. */
export async function markIncentivesPaid(tx: Tx, ids: string[], expenseId: string, paidOn: string) {
  if (ids.length) await tx.update(incentives).set({ status: "PAID", paidOn, paidExpenseId: expenseId }).where(and(inArray(incentives.id, ids), eq(incentives.status, "EARNED")));
}

export interface PayNowInput {
  employeeId: string;
  incentiveIds: string[];
  date: string;
  payments: PaymentLine[];
}

/** "Pay now": pays picked incentives on their own, with the payment rows (saved as an "Incentive" payment, approved). */
export async function payIncentivesNow(db: DB, v: PayNowInput, opts: { by?: By; requestKey?: string | null; today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  if (!ISO.test(v.date ?? "")) throw new UserFacingError("Please choose the date it was paid.");
  if (v.date > today) throw new UserFacingError("The date can't be in the future.");
  const ids = [...new Set(v.incentiveIds ?? [])];
  if (!ids.length) throw new UserFacingError("Please tick the incentives to pay.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "incentive-pay", async () => {
      const e = await lockEmployee(tx, v.employeeId);
      const total = await lockUnpaidIncentives(tx, e.id, ids);
      const firm = await resolveFirm(tx, e.firmId);
      const lines = await checkPaymentLines(tx, firm.id, v.payments);
      if (linesTotal(lines) !== total) throw new UserFacingError(`The payment rows add up to ${formatINRShort(linesTotal(lines))}, but the incentives come to ${formatINRShort(total)}.`);
      const num = await nextFirmNumber(tx, firm, "EXP", v.date);
      const at = opts.at ?? new Date();
      const [row] = await tx
        .insert(expenses)
        .values({ firmId: firm.id, expenseNo: num.no, expenseDate: v.date, category: INCENTIVE_PAYMENT, amountPaise: total, note: `Incentives for ${e.name} (${ids.length})`, status: "APPROVED", decidedByName: opts.by?.name ?? null, decidedAt: at, createdBy: opts.by?.userId ?? null, createdByName: opts.by?.name ?? null, createdAt: at, employeeId: e.id, incentivesPaise: total, netPaidPaise: total })
        .returning();
      await insertPayment(tx, row.id, lines);
      await markIncentivesPaid(tx, ids, row.id, v.date);
      await reportActivity(tx, { area: "Employees", action: "incentives paid", summary: `Incentives ${num.no} for ${e.name}: ${formatINRShort(total)} (${lines.map((l) => modeLabel(l.mode)).join(" + ")})`, entityType: "expense", entityId: row.id });
      return { id: row.id, expenseNo: num.no, totalPaise: total };
    }),
  );
}
