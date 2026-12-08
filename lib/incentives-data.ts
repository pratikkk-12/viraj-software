/**
 * Incentives for pages. The owner (incentives.manage) sees everyone's in the firms they may use;
 * anyone else (incentives.view_own) sees only the incentives of the employee linked to their
 * sign-in: filtered here, on the server, so another person's are never reachable by URL.
 */
import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { serviceVisitAmount } from "@/db/incentive-writer";
import { bankAccounts, employees, firms, incentiveRules, incentives, invItems } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { need } from "@/lib/auth/guard";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { INCENTIVE_KINDS, INCENTIVE_STATUSES, ruleText, type IncentiveKind } from "@/lib/incentives";
import { bankLabel } from "@/lib/payment-modes";
import { JOBS, type Job } from "@/lib/payroll";
import { myEmployee } from "@/lib/service-data";
import { todayInIndia } from "@/lib/tickets";

const UUID = /^[0-9a-f-]{36}$/i;

/** "Incentives" (owner: everyone, with filters) or "My incentives" (their own only). */
export async function listIncentives(f: { employee?: string; status?: string } = {}) {
  await connection();
  const me = await need(["incentives.manage", "incentives.view_own"]);
  const manage = can(me, "incentives.manage");
  const ctx = await getFirmContext();
  const own = manage ? null : await myEmployee(me);
  if (!manage && !own) return { manage, linked: false as const, employees: [], rows: [], earnedPaise: 0, paidPaise: 0, filter: { employee: "", status: "" }, me: null };
  const people = manage
    ? (await db.select({ id: employees.id, name: employees.name, firmId: employees.firmId, firm: firms.shortName }).from(employees).innerJoin(firms, eq(firms.id, employees.firmId)).orderBy(asc(firms.sortOrder), asc(employees.name))).filter(
        (e) => firmAllowed(me, e.firmId) && ctx.inView.includes(e.firmId),
      )
    : [];
  const employeeId = manage ? (f.employee && people.some((p) => p.id === f.employee) ? f.employee : null) : own!.id;
  const status = f.status === "EARNED" || f.status === "PAID" ? f.status : null;
  const ids = employeeId ? [employeeId] : people.map((p) => p.id);
  const rows = ids.length
    ? await db
        .select({ i: incentives, name: employees.name })
        .from(incentives)
        .innerJoin(employees, eq(employees.id, incentives.employeeId))
        .where(and(inArray(incentives.employeeId, ids), status ? eq(incentives.status, status) : undefined))
        .orderBy(desc(incentives.earnedOn), desc(incentives.createdAt))
        .limit(500)
    : [];
  const view = rows.map(({ i, name }) => ({
    id: i.id,
    employeeId: i.employeeId,
    employee: name,
    kind: INCENTIVE_KINDS[i.kind as IncentiveKind] ?? i.kind,
    amountPaise: i.amountPaise,
    earnedOn: i.earnedOn,
    reason: i.reason,
    status: i.status as keyof typeof INCENTIVE_STATUSES,
    statusLabel: INCENTIVE_STATUSES[i.status as keyof typeof INCENTIVE_STATUSES] ?? i.status,
    paidOn: i.paidOn,
    saleId: i.saleId,
    visitId: i.serviceVisitId,
  }));
  return {
    manage,
    linked: true as const,
    me: own ? { id: own.id, name: own.name } : null,
    employees: people.map((p) => ({ id: p.id, name: p.name, firm: p.firm })),
    rows: view,
    earnedPaise: view.filter((r) => r.status === "EARNED").reduce((a, r) => a + r.amountPaise, 0),
    paidPaise: view.filter((r) => r.status === "PAID").reduce((a, r) => a + r.amountPaise, 0),
    filter: { employee: employeeId && manage ? employeeId : "", status: status ?? "" },
  };
}

/** Settings > Incentives: each product's rule, and the service visit amount. */
export async function incentiveRulesData() {
  await connection();
  await need("incentives.manage");
  const [items, rules, visit] = await Promise.all([
    db.select({ id: invItems.id, name: invItems.name, model: invItems.model }).from(invItems).where(eq(invItems.isActive, true)).orderBy(asc(invItems.name)),
    db.select().from(incentiveRules),
    serviceVisitAmount(db),
  ]);
  return {
    visitPaise: visit,
    today: todayInIndia(),
    items: items.map((it) => {
      const r = rules.find((x) => x.itemId === it.id);
      return { id: it.id, name: it.name, model: it.model, rule: r ? { kind: r.kind, amountPaise: r.amountPaise, pct: r.pct, isActive: r.isActive, fromDate: r.fromDate, text: ruleText(r) } : null };
    }),
  };
}

/** "Add incentive" and "Pay now": working employees of the firms in view (names, jobs; no pay). */
export async function incentiveEmployees() {
  await connection();
  const me = await need("incentives.manage");
  const ctx = await getFirmContext();
  const rows = await db
    .select({ id: employees.id, name: employees.name, firmId: employees.firmId, firm: firms.shortName, job: employees.job })
    .from(employees)
    .innerJoin(firms, eq(firms.id, employees.firmId))
    .where(eq(employees.isActive, true))
    .orderBy(asc(firms.sortOrder), asc(employees.name));
  return rows.filter((e) => firmAllowed(me, e.firmId) && ctx.inView.includes(e.firmId)).map((e) => ({ id: e.id, name: e.name, firm: e.firm, firmId: e.firmId, job: JOBS[e.job as Job] ?? e.job }));
}

/** "Pay now" for one employee: their earned incentives and their firm's bank accounts. */
export async function payNowData(employeeId: string) {
  await connection();
  const me = await need("incentives.manage");
  if (!UUID.test(employeeId)) return null;
  const [e] = await db.select({ id: employees.id, name: employees.name, firmId: employees.firmId }).from(employees).where(eq(employees.id, employeeId));
  if (!e || !firmAllowed(me, e.firmId)) return null;
  const [list, accs] = await Promise.all([
    db.select().from(incentives).where(and(eq(incentives.employeeId, e.id), eq(incentives.status, "EARNED"))).orderBy(asc(incentives.earnedOn)),
    db.select().from(bankAccounts).where(and(eq(bankAccounts.firmId, e.firmId), eq(bankAccounts.isActive, true))).orderBy(asc(bankAccounts.nickname)),
  ]);
  return {
    employee: e,
    incentives: list.map((i) => ({ id: i.id, employeeId: i.employeeId, label: `${i.reason} (${i.earnedOn})`, amountPaise: i.amountPaise })),
    banks: accs.sort((a, b) => Number(b.printOnInvoice) - Number(a.printOnInvoice)).map((a) => ({ id: a.id, label: bankLabel(a) })),
  };
}

/** Unpaid incentives of these employees, to add to their salary (payroll.manage pages). */
export async function unpaidIncentivesOf(employeeIds: string[]) {
  if (!employeeIds.length) return [];
  const rows = await db.select().from(incentives).where(and(inArray(incentives.employeeId, employeeIds), eq(incentives.status, "EARNED"))).orderBy(asc(incentives.earnedOn));
  return rows.map((i) => ({ id: i.id, employeeId: i.employeeId, label: `${i.reason} (${i.earnedOn})`, amountPaise: i.amountPaise }));
}

/** Home tiles: the owner's unpaid total; anyone else's own earned and paid this month. */
export async function incentivesHomeTile() {
  await connection();
  const me = await need();
  if (can(me, "incentives.manage")) {
    const ctx = await getFirmContext();
    const rows = await db.select({ amount: incentives.amountPaise, firmId: incentives.firmId }).from(incentives).where(eq(incentives.status, "EARNED"));
    const mine = rows.filter((r) => firmAllowed(me, r.firmId) && ctx.inView.includes(r.firmId));
    return { own: false as const, unpaidPaise: mine.reduce((a, r) => a + r.amount, 0), count: mine.length };
  }
  if (!can(me, "incentives.view_own")) return null;
  const e = await myEmployee(me);
  if (!e) return null;
  const rows = await db.select({ amount: incentives.amountPaise, status: incentives.status }).from(incentives).where(and(eq(incentives.employeeId, e.id), eq(incentives.status, "EARNED")));
  return { own: true as const, unpaidPaise: rows.reduce((a, r) => a + r.amount, 0), count: rows.length };
}
