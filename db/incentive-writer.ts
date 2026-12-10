/**
 * Points (what used to be incentives): rules per product, points earned on customer sales ("Sold by"),
 * on completed service visits (per visit type) and added by the owner; paid out by the owner with
 * the payment rows or with a salary.
 *
 * - Points are copied when they are earned, so a later rule change never alters them.
 * - Balance = points earned − points paid out. A payout locks the employee (FOR UPDATE), so two
 *   payouts can never pay the same points; every payout carries a request key (once()). Payouts are
 *   never changed or undone.
 * Free of Next.js imports so scripts and tests can use it.
 */
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { linePoints, MAX_POINTS, pointsText, POINTS_PAYOUT, ruleApplies, ruleText, validPoints, VISIT_TYPES, visitPointsOf, type VisitType } from "../lib/incentives";
import { linesTotal, modeLabel, type PaymentLine } from "../lib/payment-modes";
import { formatINRShort } from "../lib/pricing";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { nextFirmNumber, resolveFirm } from "./firm-writer";
import { insertPayment, lockEmployee } from "./payroll-shared";
import { assertOpenMonth } from "./bill-due";
import { UserFacingError } from "./quote-writer";
import { checkPaymentLines } from "./receipt-writer";
import { once } from "./request-key";
import { employees, expenses, incentiveRules, incentives, invItems, pointPayouts, settings } from "./schema";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
type Conn = DB | Tx;
interface By {
  userId?: string | null;
  name?: string | null;
}

// ---- Settings (Owner only) ----------------------------------------------------------------------

export interface RuleInput {
  itemId: string;
  /** Points per unit sold (0 = none). */
  points: number;
  isActive: boolean;
  fromDate: string;
}

/** Settings > Points: one rule per product (saving again changes it; points already earned stay as they are). */
export async function saveIncentiveRule(db: DB, v: RuleInput) {
  if (!Number.isInteger(v.points) || v.points < 0 || v.points > MAX_POINTS) throw new UserFacingError("Please enter the points per unit as a whole number, e.g. 500.");
  if (!ISO.test(v.fromDate ?? "")) throw new UserFacingError("Please choose the date the rule starts.");
  return db.transaction(async (tx) => {
    const [item] = await tx.select({ id: invItems.id, name: invItems.name }).from(invItems).where(eq(invItems.id, v.itemId));
    if (!item) throw new UserFacingError("That product could not be found.");
    const row = { kind: "FIXED", amountPaise: 0, pct: null, points: v.points, isActive: v.isActive, fromDate: v.fromDate };
    const [r] = await tx.insert(incentiveRules).values({ itemId: item.id, ...row }).onConflictDoUpdate({ target: incentiveRules.itemId, set: row }).returning();
    await reportActivity(tx, { area: "Settings", action: "points rule", summary: `Points for ${item.name}: ${ruleText(r)}${r.isActive ? "" : " (off)"} from ${r.fromDate}`, entityType: "incentive_rule", entityId: r.id });
    return r;
  });
}

/** Points per completed visit, by visit type (250 for any not set). */
export async function visitPoints(conn: Conn): Promise<Record<VisitType, number>> {
  const [r] = await conn.select({ v: settings.visitPoints }).from(settings).limit(1);
  return visitPointsOf(r?.v);
}

export async function saveVisitPoints(db: DB, v: Record<string, number>) {
  const out: Record<string, number> = {};
  for (const t of Object.keys(VISIT_TYPES)) {
    const n = v[t];
    if (!Number.isInteger(n) || n < 0 || n > MAX_POINTS) throw new UserFacingError(`Please enter the points for ${VISIT_TYPES[t as VisitType]} as a whole number, e.g. 250 (or 0 for none).`);
    out[t] = n;
  }
  await db.update(settings).set({ visitPoints: out });
  await reportActivity(db, { area: "Settings", action: "visit points", summary: `Points per visit: ${Object.entries(out).map(([t, n]) => `${VISIT_TYPES[t as VisitType]} ${n}`).join(", ")}`, entityType: "settings", entityId: "points" });
}

/** "Value of 1 point" in paise (only suggests the rupees when paying out). */
export async function pointValue(conn: Conn): Promise<number> {
  const [r] = await conn.select({ v: settings.pointValuePaise }).from(settings).limit(1);
  return r?.v ?? 100;
}

export async function savePointValue(db: DB, paise: number) {
  if (!Number.isInteger(paise) || paise < 1 || paise > 1_000_00) throw new UserFacingError("Please enter the value of 1 point in rupees, e.g. 1 or 0.50.");
  await db.update(settings).set({ pointValuePaise: paise });
  await reportActivity(db, { area: "Settings", action: "point value", summary: `Value of 1 point: ${formatINRShort(paise)}`, entityType: "settings", entityId: "points" });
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

/** A customer sale's points for "Sold by", from the rules that apply on the invoice date (inside the sale's transaction). */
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
    const points = linePoints(r.points, l.qty);
    if (points <= 0) continue;
    const what = l.serials?.length ? `${l.description} (${l.serials.join(", ")})` : `${l.description} × ${Number(l.qty).toString()}`;
    rows.push({ firmId: sale.firmId, employeeId: soldBy.id, kind: "SALE", points, earnedOn: sale.invoiceDate, reason: `Sold ${what} on ${sale.invoiceNo}: ${ruleText(r)}`, saleId: sale.id, saleLineId: l.id, createdByName: by.name ?? null });
  }
  if (!rows.length) return [];
  return tx.insert(incentives).values(rows).returning();
}

/** Points for a completed service visit, by its type (inside Mark done's transaction; the database allows one per visit). */
export async function addVisitIncentive(tx: Tx, visit: { id: string; firmId: string; visitNo: string; visitType: string; employeeId: string; doneOn: string }, by: By = {}) {
  const table = await visitPoints(tx);
  const points = table[visit.visitType as VisitType] ?? 0;
  if (points <= 0) return null;
  const [r] = await tx
    .insert(incentives)
    .values({ firmId: visit.firmId, employeeId: visit.employeeId, kind: "SERVICE", points, earnedOn: visit.doneOn, reason: `Service visit ${visit.visitNo} done (${VISIT_TYPES[visit.visitType as VisitType] ?? visit.visitType})`, serviceVisitId: visit.id, createdByName: by.name ?? null })
    .onConflictDoNothing()
    .returning();
  return r ?? null;
}

export interface ManualPointsInput {
  employeeId: string;
  points: number;
  date: string;
  reason: string;
}

/** Points added by the owner, with a reason. Saved once per request key. */
export async function addIncentive(db: DB, v: ManualPointsInput, opts: { by?: By; requestKey?: string | null; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  if (!validPoints(v.points)) throw new UserFacingError("Please enter the points as a whole number, e.g. 1000.");
  const reason = v.reason?.trim().replace(/\s+/g, " ") ?? "";
  if (reason.length < 5) throw new UserFacingError("Please write the reason, e.g. \"Closed the 10-rotavator deal with Patil Farms\".");
  if (!ISO.test(v.date ?? "")) throw new UserFacingError("Please choose the date.");
  if (v.date > today) throw new UserFacingError("The date can't be in the future.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "incentive", async () => {
      const e = await lockEmployee(tx, v.employeeId);
      const [r] = await tx.insert(incentives).values({ firmId: e.firmId, employeeId: e.id, kind: "MANUAL", points: v.points, earnedOn: v.date, reason: reason.slice(0, 300), createdByName: opts.by?.name ?? null }).returning();
      await reportActivity(tx, { area: "Employees", action: "points", summary: `${pointsText(v.points)} for ${e.name} (${reason.slice(0, 80)})`, entityType: "incentive", entityId: r.id });
      return { id: r.id };
    }),
  );
}

// ---- Balance and paying out ---------------------------------------------------------------------

/** Points earned, paid out and the balance, per employee. */
export async function pointBalances(conn: Conn, employeeIds: string[]): Promise<Map<string, { earned: number; paid: number; balance: number }>> {
  const out = new Map(employeeIds.map((id) => [id, { earned: 0, paid: 0, balance: 0 }]));
  if (!employeeIds.length) return out;
  const [earned, paid] = await Promise.all([
    conn.select({ id: incentives.employeeId, n: sql<number>`coalesce(sum(${incentives.points}), 0)::int` }).from(incentives).where(inArray(incentives.employeeId, employeeIds)).groupBy(incentives.employeeId),
    conn.select({ id: pointPayouts.employeeId, n: sql<number>`coalesce(sum(${pointPayouts.points}), 0)::int` }).from(pointPayouts).where(inArray(pointPayouts.employeeId, employeeIds)).groupBy(pointPayouts.employeeId),
  ]);
  for (const r of earned) out.get(r.id)!.earned = Number(r.n);
  for (const r of paid) out.get(r.id)!.paid = Number(r.n);
  for (const v of out.values()) v.balance = v.earned - v.paid;
  return out;
}

export async function pointBalance(conn: Conn, employeeId: string) {
  return (await pointBalances(conn, [employeeId])).get(employeeId)!.balance;
}

/** Checks points to pay out against the balance (the employee must already be locked). */
export async function checkPayout(tx: Tx, e: { id: string; name: string }, points: number, amountPaise: number) {
  if (!validPoints(points)) throw new UserFacingError("Please enter how many points to pay out, as a whole number.");
  if (!Number.isInteger(amountPaise) || amountPaise < 0 || amountPaise > 10_00_000_00) throw new UserFacingError("Please enter the rupees to pay for these points.");
  const balance = await pointBalance(tx, e.id);
  if (points > balance) throw new UserFacingError(balance > 0 ? `${e.name} has only ${pointsText(balance)} to pay out.` : `${e.name} has no points to pay out.`);
}

/** Records points paid out with this salary or payout (inside its transaction). */
export async function recordPayout(tx: Tx, v: { firmId: string; employeeId: string; points: number; amountPaise: number; paidOn: string; expenseId: string; byName?: string | null }) {
  await tx.insert(pointPayouts).values({ firmId: v.firmId, employeeId: v.employeeId, points: v.points, amountPaise: v.amountPaise, paidOn: v.paidOn, expenseId: v.expenseId, createdByName: v.byName ?? null });
}

export interface PayOutInput {
  employeeId: string;
  points: number;
  /** The rupees paid (suggested from the value of 1 point; can be changed). */
  amountPaise: number;
  date: string;
  payments: PaymentLine[];
}

/** "Pay out points" (Owner only): up to the balance, paid with the payment rows (a "Points payout" expense, approved). */
export async function payOutPoints(db: DB, v: PayOutInput, opts: { by?: By; requestKey?: string | null; today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  if (!ISO.test(v.date ?? "")) throw new UserFacingError("Please choose the date it was paid.");
  if (v.date > today) throw new UserFacingError("The date can't be in the future.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "points-payout", async () => {
      const e = await lockEmployee(tx, v.employeeId);
      await checkPayout(tx, e, v.points, v.amountPaise);
      if (v.amountPaise <= 0) throw new UserFacingError("Please enter the rupees to pay for these points.");
      const firm = await resolveFirm(tx, e.firmId);
      const lines = await checkPaymentLines(tx, firm.id, v.payments);
      if (linesTotal(lines) !== v.amountPaise) throw new UserFacingError(`The payment rows add up to ${formatINRShort(linesTotal(lines))}, but the amount to pay is ${formatINRShort(v.amountPaise)}.`);
      await assertOpenMonth(tx, firm.id, v.date, "This payout");
      const num = await nextFirmNumber(tx, firm, "EXP", v.date);
      const at = opts.at ?? new Date();
      const [row] = await tx
        .insert(expenses)
        .values({ firmId: firm.id, expenseNo: num.no, expenseDate: v.date, category: POINTS_PAYOUT, amountPaise: v.amountPaise, note: `${pointsText(v.points)} paid out to ${e.name}`, status: "APPROVED", decidedByName: opts.by?.name ?? null, decidedAt: at, createdBy: opts.by?.userId ?? null, createdByName: opts.by?.name ?? null, createdAt: at, employeeId: e.id, incentivesPaise: v.amountPaise, netPaidPaise: v.amountPaise })
        .returning();
      await insertPayment(tx, row.id, lines);
      await recordPayout(tx, { firmId: firm.id, employeeId: e.id, points: v.points, amountPaise: v.amountPaise, paidOn: v.date, expenseId: row.id, byName: opts.by?.name });
      await reportActivity(tx, { area: "Employees", action: "points paid out", summary: `${num.no}: ${pointsText(v.points)} paid out to ${e.name}, ${formatINRShort(v.amountPaise)} (${lines.map((l) => modeLabel(l.mode)).join(" + ")})`, entityType: "expense", entityId: row.id });
      return { id: row.id, expenseNo: num.no, points: v.points, amountPaise: v.amountPaise, balance: await pointBalance(tx, e.id) };
    }),
  );
}

// ---- From rupees to points (existing databases) ----------------------------------------------------

/**
 * Turns incentives saved in rupees into points at ₹1 = 1 point, and records what was already paid as
 * payouts. Safe to run again: it only touches rows not converted yet. Percent rules can't become
 * points, so they are switched off for the owner to set again.
 */
export async function convertIncentivesToPoints(db: DB) {
  return db.transaction(async (tx) => {
    const earned = await tx
      .update(incentives)
      .set({ points: sql`round(${incentives.amountPaise} / 100.0)::int` })
      .where(and(eq(incentives.points, 0), gt(incentives.amountPaise, 0)))
      .returning({ id: incentives.id });
    const rules = await tx
      .update(incentiveRules)
      .set({ points: sql`case when ${incentiveRules.kind} = 'FIXED' then round(${incentiveRules.amountPaise} / 100.0)::int else 0 end`, isActive: sql`${incentiveRules.isActive} and ${incentiveRules.kind} = 'FIXED'` })
      .where(and(eq(incentiveRules.points, 0), sql`(${incentiveRules.amountPaise} > 0 or ${incentiveRules.kind} = 'PCT')`))
      .returning({ id: incentiveRules.id });
    // Incentives already paid (with a salary or Pay now): one payout per payment.
    const paid = await tx
      .select({ expenseId: incentives.paidExpenseId, firmId: incentives.firmId, employeeId: incentives.employeeId, points: sql<number>`sum(${incentives.points})::int`, amount: sql<number>`sum(${incentives.amountPaise})::bigint`, paidOn: sql<string>`max(${incentives.paidOn})::text` })
      .from(incentives)
      .leftJoin(pointPayouts, eq(pointPayouts.expenseId, incentives.paidExpenseId))
      .where(and(eq(incentives.status, "PAID"), sql`${incentives.paidExpenseId} is not null`, isNull(pointPayouts.id)))
      .groupBy(incentives.paidExpenseId, incentives.firmId, incentives.employeeId);
    for (const p of paid) await recordPayout(tx, { firmId: p.firmId, employeeId: p.employeeId, points: Number(p.points), amountPaise: Number(p.amount), paidOn: p.paidOn, expenseId: p.expenseId!, byName: "Changed to points" });
    return { incentives: earned.length, rules: rules.length, payouts: paid.length };
  });
}
