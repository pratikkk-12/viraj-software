/**
 * Employees, salaries and advances.
 *
 * - An advance is money the employee owes back: it is saved (category "Advance to employee") but is
 *   never an expense. The balance is advances given minus what salaries took back.
 * - A salary: salary − taken back from advance + incentives = net paid, paid with the payment rows.
 *   One salary per employee per month (also a database rule). Saved by someone with payroll.manage,
 *   so approved straight away.
 * - The employee row is locked (SELECT ... FOR UPDATE) while an advance or salary is saved, so two
 *   saves can never take back more than the balance. Every save carries a request key (once()).
 * Free of Next.js imports so scripts and tests can use it.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { linesTotal, modeLabel, type PaymentLine } from "../lib/payment-modes";
import { ADVANCE, isJob, monthLabel, MONTH_REGEX, SALARY, salaryNet } from "../lib/payroll";
import { formatINRShort } from "../lib/pricing";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { nextFirmNumber, resolveFirm } from "./firm-writer";
import { checkPaymentLines } from "./receipt-writer";
import { once } from "./request-key";
import { UserFacingError } from "./quote-writer";
import { appUsers, employees, expensePaymentLines, expenses } from "./schema";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
type Conn = DB | Tx;
export interface PayrollBy {
  userId?: string | null;
  name?: string | null;
}

export interface EmployeeInput {
  firmId: string;
  name: string;
  mobile?: string | null;
  job: string;
  /** Only used when the person may change pay (payroll.manage); otherwise kept as it is. */
  salaryPaise?: number | null;
  joinedOn?: string | null;
  isActive?: boolean;
  userId?: string | null;
}

/** Adds (id null) or changes an employee. Pay is changed only with `canPay`. */
export async function saveEmployee(db: DB, id: string | null, v: EmployeeInput, opts: { canPay: boolean }) {
  const name = v.name?.trim().replace(/\s+/g, " ") ?? "";
  if (name.length < 2) throw new UserFacingError("Please enter the employee's name.");
  const mobile = (v.mobile ?? "").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "") || null;
  if (mobile && !/^[6-9]\d{9}$/.test(mobile)) throw new UserFacingError("The mobile number should have 10 digits, starting with 6, 7, 8 or 9.");
  if (!isJob(v.job)) throw new UserFacingError("Please choose the job.");
  if (v.joinedOn && !ISO.test(v.joinedOn)) throw new UserFacingError("Please choose the date they joined.");
  const pay = opts.canPay && v.salaryPaise != null;
  if (pay && (!Number.isInteger(v.salaryPaise) || v.salaryPaise! < 0 || v.salaryPaise! > 10_00_000_00)) throw new UserFacingError("Please enter the monthly salary, e.g. 18000.");
  return db.transaction(async (tx) => {
    const firm = await resolveFirm(tx, v.firmId);
    const userId = v.userId || null;
    if (userId) {
      const [u] = await tx.select({ id: appUsers.id }).from(appUsers).where(eq(appUsers.id, userId));
      if (!u) throw new UserFacingError("That sign-in user could not be found.");
      const [other] = await tx.select({ name: employees.name }).from(employees).where(and(eq(employees.userId, userId), id ? sql`${employees.id} <> ${id}` : undefined));
      if (other) throw new UserFacingError(`That sign-in user is already linked to ${other.name}.`);
    }
    const row = { firmId: firm.id, name, mobile, job: v.job, joinedOn: v.joinedOn || null, isActive: v.isActive ?? true, userId, ...(pay ? { salaryPaise: v.salaryPaise! } : {}) };
    if (!id) {
      const [r] = await tx.insert(employees).values(row).returning();
      return r;
    }
    const [r] = await tx.update(employees).set(row).where(eq(employees.id, id)).returning();
    if (!r) throw new UserFacingError("This employee could not be found.");
    return r;
  });
}

/** Advances given minus what salaries took back (inside the caller's transaction for a locked employee). */
export async function advanceBalance(conn: Conn, employeeId: string): Promise<number> {
  const [r] = await conn
    .select({
      given: sql<string>`coalesce(sum(${expenses.amountPaise}) filter (where ${expenses.category} = ${ADVANCE}), 0)`,
      back: sql<string>`coalesce(sum(${expenses.advanceBackPaise}) filter (where ${expenses.category} = ${SALARY}), 0)`,
    })
    .from(expenses)
    .where(and(eq(expenses.employeeId, employeeId), sql`${expenses.status} <> 'REJECTED'`));
  return Number(r.given) - Number(r.back);
}

async function lockEmployee(tx: Tx, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id ?? "")) throw new UserFacingError("Please choose the employee.");
  const [e] = await tx.select().from(employees).where(eq(employees.id, id)).for("update");
  if (!e) throw new UserFacingError("This employee could not be found.");
  return e;
}

async function insertPayment(tx: Tx, expenseId: string, lines: PaymentLine[]) {
  if (lines.length) await tx.insert(expensePaymentLines).values(lines.map((l, n) => ({ expenseId, lineNo: n + 1, mode: l.mode, amountPaise: l.amountPaise, bankAccountId: l.bankAccountId ?? null, reference: l.reference ?? null })));
}

export interface AdvanceInput {
  employeeId: string;
  amountPaise: number;
  /** yyyy-mm-dd */
  date: string;
  reason: string;
  payments: PaymentLine[];
}

/** "Advance to employee": paid with the payment rows (they must add up to the amount). */
export async function giveAdvance(db: DB, v: AdvanceInput, opts: { by?: PayrollBy; requestKey?: string | null; today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  if (!ISO.test(v.date ?? "")) throw new UserFacingError("Please choose the date of the advance.");
  if (v.date > today) throw new UserFacingError("The date can't be in the future.");
  if (!Number.isInteger(v.amountPaise) || v.amountPaise <= 0) throw new UserFacingError("Please enter the amount of the advance, e.g. 5000.");
  if (v.amountPaise > 10_00_000_00) throw new UserFacingError("That amount looks too large for an advance. Please check it.");
  const reason = v.reason?.trim().replace(/\s+/g, " ") ?? "";
  if (reason.length < 3) throw new UserFacingError("Please write the reason for the advance.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "advance", async () => {
      const e = await lockEmployee(tx, v.employeeId);
      const firm = await resolveFirm(tx, e.firmId);
      const lines = await checkPaymentLines(tx, firm.id, v.payments);
      if (linesTotal(lines) !== v.amountPaise) throw new UserFacingError(`The payment rows add up to ${formatINRShort(linesTotal(lines))}, but the advance is ${formatINRShort(v.amountPaise)}.`);
      const num = await nextFirmNumber(tx, firm, "EXP", v.date);
      const at = opts.at ?? new Date();
      const [row] = await tx
        .insert(expenses)
        .values({ firmId: firm.id, expenseNo: num.no, expenseDate: v.date, category: ADVANCE, amountPaise: v.amountPaise, note: reason.slice(0, 300), status: "APPROVED", decidedByName: opts.by?.name ?? null, decidedAt: at, createdBy: opts.by?.userId ?? null, createdByName: opts.by?.name ?? null, createdAt: at, employeeId: e.id, netPaidPaise: v.amountPaise })
        .returning();
      await insertPayment(tx, row.id, lines);
      await reportActivity(tx, { area: "Expenses", action: "advance", summary: `Advance ${num.no} to ${e.name}: ${formatINRShort(v.amountPaise)} (${lines.map((l) => modeLabel(l.mode)).join(" + ")})`, entityType: "expense", entityId: row.id });
      return { id: row.id, expenseNo: num.no, balancePaise: (await advanceBalance(tx, e.id)) };
    }),
  );
}

export interface SalaryInput {
  employeeId: string;
  /** "2026-04" */
  month: string;
  /** yyyy-mm-dd: the day it was paid. */
  date: string;
  salaryPaise: number;
  advanceBackPaise?: number;
  /** Unpaid incentives of this employee to pay with the salary (marked paid in the same transaction). */
  incentiveIds?: string[];
  payments: PaymentLine[];
}

/** Hook for the incentives (Phase 5): locks and marks them paid, returns their total. */
export type PayIncentives = (tx: Tx, employeeId: string, ids: string[], expenseId: string, at: Date) => Promise<number>;
export type SumIncentives = (tx: Tx, employeeId: string, ids: string[]) => Promise<number>;
let incentiveHooks: { sum: SumIncentives; pay: PayIncentives } | null = null;
export function setIncentiveHooks(h: { sum: SumIncentives; pay: PayIncentives }) {
  incentiveHooks = h;
}

/** A salary: one per employee per month, net paid with the payment rows. */
export async function paySalary(db: DB, v: SalaryInput, opts: { by?: PayrollBy; requestKey?: string | null; today?: string; at?: Date } = {}) {
  const today = opts.today ?? todayInIndia();
  if (!MONTH_REGEX.test(v.month ?? "")) throw new UserFacingError("Please choose the month of the salary.");
  if (!ISO.test(v.date ?? "")) throw new UserFacingError("Please choose the date it was paid.");
  if (v.date > today) throw new UserFacingError("The date can't be in the future.");
  if (v.month > today.slice(0, 7)) throw new UserFacingError("The salary month can't be in the future.");
  if (!Number.isInteger(v.salaryPaise) || v.salaryPaise < 0 || v.salaryPaise > 10_00_000_00) throw new UserFacingError("Please enter the salary, e.g. 18000.");
  const back = v.advanceBackPaise ?? 0;
  if (!Number.isInteger(back) || back < 0) throw new UserFacingError("Please enter how much to take back from the advance, or 0.");
  const ids = [...new Set(v.incentiveIds ?? [])];
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "salary", async () => {
      const e = await lockEmployee(tx, v.employeeId);
      const [dup] = await tx.select({ id: expenses.id }).from(expenses).where(and(eq(expenses.employeeId, e.id), eq(expenses.salaryMonth, v.month), eq(expenses.category, SALARY)));
      if (dup) throw new UserFacingError(`${monthLabel(v.month)} salary for ${e.name.split(" ")[0]} is already saved.`);
      const balance = await advanceBalance(tx, e.id);
      if (back > balance) throw new UserFacingError(balance > 0 ? `Only ${formatINRShort(balance)} of advance is still to take back from ${e.name}.` : `${e.name} has no advance to take back.`);
      if (ids.length && !incentiveHooks) throw new UserFacingError("Incentives can't be added yet.");
      const incentives = ids.length ? await incentiveHooks!.sum(tx, e.id, ids) : 0;
      const gross = v.salaryPaise + incentives;
      if (back > gross) throw new UserFacingError(`You can take back at most ${formatINRShort(gross)} (the salary and incentives).`);
      const net = salaryNet({ salaryPaise: v.salaryPaise, advanceBackPaise: back, incentivesPaise: incentives });
      const firm = await resolveFirm(tx, e.firmId);
      const lines = net > 0 ? await checkPaymentLines(tx, firm.id, v.payments) : [];
      if (net === 0 && v.payments.some((l) => l.amountPaise > 0)) throw new UserFacingError("Nothing is left to pay: the advance taken back covers it all.");
      if (net > 0 && linesTotal(lines) !== net) throw new UserFacingError(`The payment rows add up to ${formatINRShort(linesTotal(lines))}, but the net paid is ${formatINRShort(net)}.`);
      const num = await nextFirmNumber(tx, firm, "EXP", v.date);
      const at = opts.at ?? new Date();
      const [row] = await tx
        .insert(expenses)
        .values({
          firmId: firm.id,
          expenseNo: num.no,
          expenseDate: v.date,
          category: SALARY,
          amountPaise: gross,
          note: `${monthLabel(v.month)} salary for ${e.name}`,
          status: "APPROVED",
          decidedByName: opts.by?.name ?? null,
          decidedAt: at,
          createdBy: opts.by?.userId ?? null,
          createdByName: opts.by?.name ?? null,
          createdAt: at,
          employeeId: e.id,
          salaryMonth: v.month,
          salaryPaise: v.salaryPaise,
          advanceBackPaise: back,
          incentivesPaise: incentives,
          netPaidPaise: net,
        })
        .returning();
      await insertPayment(tx, row.id, lines);
      if (ids.length) await incentiveHooks!.pay(tx, e.id, ids, row.id, at);
      await reportActivity(tx, { area: "Expenses", action: "salary", summary: `Salary ${num.no}: ${monthLabel(v.month)} for ${e.name}, net ${formatINRShort(net)}`, entityType: "expense", entityId: row.id });
      return { id: row.id, expenseNo: num.no, netPaidPaise: net, grossPaise: gross };
    }),
  );
}

/** An employee's salaries and advances (newest first), with how each was paid. */
export async function payrollEntries(conn: Conn, employeeId: string) {
  const rows = await conn
    .select()
    .from(expenses)
    .where(and(eq(expenses.employeeId, employeeId), inArray(expenses.category, [SALARY, ADVANCE])))
    .orderBy(sql`${expenses.expenseDate} desc`, sql`${expenses.createdAt} desc`);
  const lines = rows.length ? await conn.select().from(expensePaymentLines).where(inArray(expensePaymentLines.expenseId, rows.map((r) => r.id))).orderBy(asc(expensePaymentLines.lineNo)) : [];
  return rows.map((r) => ({ ...r, lines: lines.filter((l) => l.expenseId === r.id) }));
}
