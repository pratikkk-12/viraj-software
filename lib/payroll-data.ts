/**
 * Employees, salaries and advances for pages. Pay (salary, advances, incentives) only reaches people
 * with payroll.view: for everyone else it is removed here, on the server.
 */
import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { pointBalances } from "@/db/incentive-writer";
import { advanceBalance, payrollEntries } from "@/db/payroll-writer";
import { appUsers, bankAccounts, employees, expenses, firms, pointPayouts } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { need } from "@/lib/auth/guard";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { salaryPointsOf } from "@/lib/incentives-data";
import { bankLabel, modeLabel } from "@/lib/payment-modes";
import { inFirms } from "@/lib/inventory/firm-view";
import { ADVANCE, JOBS, monthLabel, monthsBefore, SALARY, type Job } from "@/lib/payroll";
import { todayInIndia } from "@/lib/tickets";

const UUID = /^[0-9a-f-]{36}$/i;

/** Advance balances of many employees at once. */
async function balances(ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const rows = await db
    .select({
      id: expenses.employeeId,
      given: sql<string>`coalesce(sum(${expenses.amountPaise}) filter (where ${expenses.category} = ${ADVANCE}), 0)`,
      back: sql<string>`coalesce(sum(${expenses.advanceBackPaise}) filter (where ${expenses.category} = ${SALARY}), 0)`,
    })
    .from(expenses)
    .where(and(inArray(expenses.employeeId, ids), sql`${expenses.status} <> 'REJECTED'`))
    .groupBy(expenses.employeeId);
  return new Map(rows.map((r) => [r.id!, Number(r.given) - Number(r.back)]));
}

/** Settings > Employees: everyone in the firms the person may use. Pay only with payroll.view. */
export async function listEmployees() {
  await connection();
  const me = await need(["employees.manage", "payroll.view"]);
  const pay = can(me, "payroll.view");
  const rows = await db
    .select({ e: employees, firm: firms.shortName, firmOrder: firms.sortOrder })
    .from(employees)
    .innerJoin(firms, eq(firms.id, employees.firmId))
    .orderBy(asc(firms.sortOrder), asc(employees.name));
  const mine = rows.filter((r) => firmAllowed(me, r.e.firmId));
  const bal = pay ? await balances(mine.map((r) => r.e.id)) : new Map<string, number>();
  return {
    canPay: pay,
    canEdit: can(me, "employees.manage"),
    rows: mine.map(({ e, firm }) => ({
      id: e.id,
      name: e.name,
      firm,
      job: JOBS[e.job as Job] ?? e.job,
      mobile: e.mobile,
      isActive: e.isActive,
      signsIn: !!e.userId,
      salaryPaise: pay ? e.salaryPaise : null,
      advancePaise: pay ? (bal.get(e.id) ?? 0) : null,
    })),
  };
}

/** The employee form: firms, sign-in users to link, and (with payroll.view) pay. */
export async function getEmployeeForm(id: string | null) {
  await connection();
  const me = await need("employees.manage");
  const ctx = await getFirmContext();
  const [users, linked] = await Promise.all([
    db.select({ id: appUsers.id, name: appUsers.fullName }).from(appUsers).orderBy(asc(appUsers.fullName)),
    db.select({ userId: employees.userId, id: employees.id }).from(employees),
  ]);
  let e: typeof employees.$inferSelect | null = null;
  if (id) {
    if (!UUID.test(id)) return null;
    [e] = await db.select().from(employees).where(eq(employees.id, id));
    if (!e || !firmAllowed(me, e.firmId)) return null;
  }
  return {
    canPay: can(me, "payroll.manage"),
    firms: ctx.firms.map((f) => ({ id: f.id, shortName: f.shortName })),
    users: users.filter((u) => !linked.some((l) => l.userId === u.id && l.id !== id)),
    initial: e
      ? { firmId: e.firmId, name: e.name, mobile: e.mobile ?? "", job: e.job, salary: can(me, "payroll.view") ? String(e.salaryPaise / 100) : "", joinedOn: e.joinedOn ?? "", isActive: e.isActive, userId: e.userId ?? "" }
      : { firmId: ctx.current?.id ?? ctx.firms[0]?.id ?? "", name: "", mobile: "", job: "SALESPERSON", salary: "", joinedOn: "", isActive: true, userId: "" },
  };
}

/** The employee page: details, and with payroll.view the advance balance and salary history. */
export async function getEmployee(id: string) {
  await connection();
  const me = await need(["employees.manage", "payroll.view"]);
  if (!UUID.test(id)) return null;
  const [row] = await db.select({ e: employees, firm: firms.shortName }).from(employees).innerJoin(firms, eq(firms.id, employees.firmId)).where(eq(employees.id, id));
  if (!row || !firmAllowed(me, row.e.firmId)) return null;
  const e = row.e;
  const base = { id: e.id, name: e.name, firm: row.firm, firmId: e.firmId, job: JOBS[e.job as Job] ?? e.job, mobile: e.mobile, joinedOn: e.joinedOn, isActive: e.isActive, signsIn: !!e.userId, canEdit: can(me, "employees.manage") };
  if (!can(me, "payroll.view")) return { ...base, pay: null };
  const [entries, balance, points] = await Promise.all([payrollEntries(db, e.id), advanceBalance(db, e.id), pointBalances(db, [e.id])]);
  const payouts = new Map((await db.select({ expenseId: pointPayouts.expenseId, points: pointPayouts.points }).from(pointPayouts).where(eq(pointPayouts.employeeId, e.id))).map((p) => [p.expenseId, p.points]));
  const accIds = [...new Set(entries.flatMap((x) => x.lines.map((l) => l.bankAccountId)).filter((x): x is string => !!x))];
  const accs = accIds.length ? await db.select().from(bankAccounts).where(inArray(bankAccounts.id, accIds)) : [];
  const how = (lines: (typeof entries)[number]["lines"]) =>
    lines.map((l) => {
      const a = accs.find((x) => x.id === l.bankAccountId);
      return { mode: modeLabel(l.mode), amountPaise: l.amountPaise, bank: a ? bankLabel(a) : null, reference: l.reference };
    });
  return {
    ...base,
    pay: {
      salaryPaise: e.salaryPaise,
      advanceBalancePaise: balance,
      /** Points: earned, paid out and the balance (same privacy as pay). */
      points: points.get(e.id)!,
      canManage: can(me, "payroll.manage"),
      salaries: entries
        .filter((x) => x.category === SALARY)
        .map((x) => ({ id: x.id, expenseNo: x.expenseNo, month: x.salaryMonth ?? "", date: x.expenseDate, salaryPaise: x.salaryPaise ?? 0, advanceBackPaise: x.advanceBackPaise, incentivesPaise: x.incentivesPaise, pointsPaidOut: payouts.get(x.id) ?? 0, netPaidPaise: x.netPaidPaise ?? 0, paid: how(x.lines), by: x.createdByName })),
      advances: entries.filter((x) => x.category === ADVANCE).map((x) => ({ id: x.id, expenseNo: x.expenseNo, date: x.expenseDate, amountPaise: x.amountPaise, reason: x.note, paid: how(x.lines), by: x.createdByName })),
    },
  };
}
export type EmployeeDetail = NonNullable<Awaited<ReturnType<typeof getEmployee>>>;

/** "Pay salary" and "Give advance": active employees of the firms on screen, their pay and balance, and each firm's bank accounts. */
export async function payrollFormData() {
  await connection();
  const me = await need("payroll.manage");
  const ctx = await getFirmContext();
  const rows = await db
    .select({ e: employees, firm: firms.shortName })
    .from(employees)
    .innerJoin(firms, eq(firms.id, employees.firmId))
    .where(and(eq(employees.isActive, true), inArray(employees.firmId, ctx.inView.length ? ctx.inView : ["00000000-0000-0000-0000-000000000000"])))
    .orderBy(asc(firms.sortOrder), asc(employees.name));
  const mine = rows.filter((r) => firmAllowed(me, r.e.firmId));
  const bal = await balances(mine.map((r) => r.e.id));
  const firmIds = [...new Set(mine.map((r) => r.e.firmId))];
  const accs = firmIds.length ? await db.select().from(bankAccounts).where(and(inArray(bankAccounts.firmId, firmIds), eq(bankAccounts.isActive, true))).orderBy(asc(bankAccounts.nickname)) : [];
  return {
    /** Points that can be paid out with the salary: the Owner only. */
    points: can(me, "incentives.manage") ? await salaryPointsOf(mine.map((r) => r.e.id)) : null,
    employees: mine.map(({ e, firm }) => ({ id: e.id, name: e.name, firm, firmId: e.firmId, job: JOBS[e.job as Job] ?? e.job, salaryPaise: e.salaryPaise, advancePaise: bal.get(e.id) ?? 0 })),
    banks: Object.fromEntries(firmIds.map((f) => [f, accs.filter((a) => a.firmId === f).sort((a, b) => Number(b.printOnInvoice) - Number(a.printOnInvoice)).map((a) => ({ id: a.id, label: bankLabel(a) }))])),
  };
}
export type PayrollFormData = Awaited<ReturnType<typeof payrollFormData>>;

/** Home tile for the Owner (payroll.view): employees of the firms in view and how many have last month's salary. */
export async function payrollHomeTile() {
  await connection();
  const me = await need();
  if (!can(me, "payroll.view")) return null;
  const ctx = await getFirmContext();
  const month = monthsBefore(todayInIndia(), 1);
  const list = await db
    .select({ id: employees.id, firmId: employees.firmId })
    .from(employees)
    .where(and(eq(employees.isActive, true), inFirms("employees.firm_id", ctx.inView)));
  const mine = list.filter((e) => firmAllowed(me, e.firmId));
  const paid = mine.length
    ? await db
        .select({ id: expenses.employeeId })
        .from(expenses)
        .where(and(eq(expenses.category, SALARY), eq(expenses.salaryMonth, month), inArray(expenses.employeeId, mine.map((e) => e.id))))
    : [];
  return { employees: mine.length, paid: new Set(paid.map((p) => p.id)).size, month: monthLabel(month, false) };
}
