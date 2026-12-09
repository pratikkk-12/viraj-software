/**
 * Points for pages. Points follow the same privacy as pay: payroll.view (and the Owner, who manages
 * points) sees everyone's in the firms they may use; anyone else (incentives.view_own) sees only the
 * points of the employee linked to their sign-in. Filtered here, on the server, so another person's
 * points are never reachable by URL.
 */
import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { pointBalances, pointValue, visitPoints } from "@/db/incentive-writer";
import { bankAccounts, employees, firms, incentiveRules, incentives, invItems, pointPayouts } from "@/db/schema";
import { can } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import { need } from "@/lib/auth/guard";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { INCENTIVE_KINDS, ruleText, VISIT_TYPES, type IncentiveKind, type VisitType } from "@/lib/incentives";
import { bankLabel } from "@/lib/payment-modes";
import { JOBS, type Job } from "@/lib/payroll";
import { myEmployee } from "@/lib/service-data";
import { todayInIndia } from "@/lib/tickets";

const UUID = /^[0-9a-f-]{36}$/i;

/** Sees everyone's points (same as pay). */
const seesAll = (me: CurrentUser) => can(me, "payroll.view") || can(me, "incentives.manage");

/** Employees of the firms in view that this person may see. */
async function peopleInView(me: CurrentUser) {
  const ctx = await getFirmContext();
  const rows = await db
    .select({ id: employees.id, name: employees.name, firmId: employees.firmId, firm: firms.shortName, job: employees.job, isActive: employees.isActive })
    .from(employees)
    .innerJoin(firms, eq(firms.id, employees.firmId))
    .orderBy(asc(firms.sortOrder), asc(employees.name));
  return rows.filter((e) => firmAllowed(me, e.firmId) && ctx.inView.includes(e.firmId));
}

/** One person's points history: earned and paid out, newest first. */
async function entriesOf(ids: string[]) {
  if (!ids.length) return [];
  const [earned, paid] = await Promise.all([
    db
      .select({ i: incentives, name: employees.name })
      .from(incentives)
      .innerJoin(employees, eq(employees.id, incentives.employeeId))
      .where(inArray(incentives.employeeId, ids))
      .orderBy(desc(incentives.earnedOn), desc(incentives.createdAt))
      .limit(400),
    db.select({ p: pointPayouts, name: employees.name }).from(pointPayouts).innerJoin(employees, eq(employees.id, pointPayouts.employeeId)).where(inArray(pointPayouts.employeeId, ids)).orderBy(desc(pointPayouts.paidOn)).limit(200),
  ]);
  return [
    ...earned.map(({ i, name }) => ({ id: i.id, employeeId: i.employeeId, employee: name, date: i.earnedOn, kind: INCENTIVE_KINDS[i.kind as IncentiveKind] ?? i.kind, text: i.reason, points: i.points })),
    ...paid.map(({ p, name }) => ({ id: p.id, employeeId: p.employeeId, employee: name, date: p.paidOn, kind: "Paid out", text: "Points paid out", points: -p.points })),
  ].sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
}

/** "Points" (everyone's, with balances) or "My points" (their own only). */
export async function listPoints(f: { employee?: string } = {}) {
  await connection();
  const me = await need(["incentives.manage", "incentives.view_own"]);
  const all = seesAll(me);
  const manage = can(me, "incentives.manage");
  const own = all ? null : await myEmployee(me);
  if (!all && !own) return { manage, all, linked: false as const, me: null, employees: [], picked: null, rows: [] };
  const people = all ? await peopleInView(me) : [];
  const pickedId = all ? (f.employee && people.some((p) => p.id === f.employee) ? f.employee : null) : own!.id;
  const bal = await pointBalances(db, all ? people.map((p) => p.id) : [own!.id]);
  const rows = await entriesOf(pickedId ? [pickedId] : people.map((p) => p.id));
  const picked = pickedId ? { id: pickedId, name: all ? people.find((p) => p.id === pickedId)!.name : own!.name, ...bal.get(pickedId)! } : null;
  return {
    manage,
    all,
    linked: true as const,
    me: own ? { id: own.id, name: own.name } : null,
    employees: people.map((p) => ({ id: p.id, name: p.name, firm: p.firm, job: JOBS[p.job as Job] ?? p.job, ...bal.get(p.id)! })).filter((p) => p.earned > 0 || p.balance !== 0),
    picked,
    rows: rows.slice(0, 300),
  };
}

/** Points history for the employee Excel (the route checks payroll.view first). */
export async function pointsHistory(employeeId: string) {
  return entriesOf([employeeId]);
}

/** Settings > Points: each product's rule, points per visit type, and the value of 1 point. */
export async function pointSettingsData() {
  await connection();
  await need("incentives.manage");
  const [items, rules, visit, value] = await Promise.all([
    db.select({ id: invItems.id, name: invItems.name, model: invItems.model }).from(invItems).where(eq(invItems.isActive, true)).orderBy(asc(invItems.name)),
    db.select().from(incentiveRules),
    visitPoints(db),
    pointValue(db),
  ]);
  return {
    visitPoints: (Object.keys(VISIT_TYPES) as VisitType[]).map((t) => ({ type: t, label: VISIT_TYPES[t], points: visit[t] })),
    pointValuePaise: value,
    today: todayInIndia(),
    items: items.map((it) => {
      const r = rules.find((x) => x.itemId === it.id);
      return { id: it.id, name: it.name, model: it.model, rule: r ? { points: r.points, isActive: r.isActive, fromDate: r.fromDate, text: ruleText(r) } : null };
    }),
  };
}

/** "Add points": working employees of the firms in view (names, jobs; no pay). */
export async function incentiveEmployees() {
  await connection();
  const me = await need("incentives.manage");
  return (await peopleInView(me)).filter((e) => e.isActive).map((e) => ({ id: e.id, name: e.name, firm: e.firm, firmId: e.firmId, job: JOBS[e.job as Job] ?? e.job }));
}

/** "Pay out points": the employee, the balance, the value of 1 point and the firm's bank accounts; or who has points to pay out. */
export async function payOutData(employeeId: string) {
  await connection();
  const me = await need("incentives.manage");
  const people = await peopleInView(me);
  const bal = await pointBalances(db, people.map((p) => p.id));
  const withPoints = people.map((p) => ({ id: p.id, name: p.name, firm: p.firm, balance: bal.get(p.id)!.balance })).filter((p) => p.balance > 0);
  const e = UUID.test(employeeId) ? people.find((p) => p.id === employeeId) : undefined;
  if (!e) return { employee: null, withPoints };
  const [value, accs] = await Promise.all([pointValue(db), db.select().from(bankAccounts).where(and(eq(bankAccounts.firmId, e.firmId), eq(bankAccounts.isActive, true))).orderBy(asc(bankAccounts.nickname))]);
  return {
    employee: { id: e.id, name: e.name, balance: bal.get(e.id)!.balance },
    withPoints,
    valuePaise: value,
    banks: accs.sort((a, b) => Number(b.printOnInvoice) - Number(a.printOnInvoice)).map((a) => ({ id: a.id, label: bankLabel(a) })),
  };
}

/** Salary form (Owner only): points balances and the value of 1 point. */
export async function salaryPointsOf(employeeIds: string[]) {
  const [bal, value] = await Promise.all([pointBalances(db, employeeIds), pointValue(db)]);
  return { balances: Object.fromEntries([...bal].map(([id, b]) => [id, b.balance])), valuePaise: value };
}

/** Home tiles: everyone's points still to pay out (payroll.view / Owner), or their own balance. */
export async function incentivesHomeTile() {
  await connection();
  const me = await need();
  if (!can(me, "incentives.manage") && !can(me, "incentives.view_own")) return null;
  if (seesAll(me)) {
    const people = await peopleInView(me);
    const bal = await pointBalances(db, people.map((p) => p.id));
    const owed = [...bal.values()].filter((b) => b.balance > 0);
    return { own: false as const, points: owed.reduce((a, b) => a + b.balance, 0), people: owed.length };
  }
  const e = await myEmployee(me);
  if (!e) return null;
  return { own: true as const, points: (await pointBalances(db, [e.id])).get(e.id)!.balance, people: 1 };
}
