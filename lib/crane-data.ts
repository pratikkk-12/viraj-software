/**
 * Crane income for pages: the Crane page (date range, firms on screen), crane jobs, the job form,
 * the dashboard card and the Home tile. Income tracking only, kept apart from sales totals.
 */
import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { craneJobs, cranes, employees, firms } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { need } from "@/lib/auth/guard";
import { CHARGE_BY, qtyWords, type ChargeBy } from "@/lib/crane";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { inFirms } from "@/lib/inventory/firm-view";
import { bankAccountOptions, receiptsForCraneJob } from "@/lib/receipts-data";
import { addDays, todayInIndia } from "@/lib/tickets";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;

/** Date range (default: the last 6 months) and one crane, from the address bar. */
export async function craneFilters(sp: Record<string, string | string[] | undefined>) {
  await connection();
  await need(["crane.view", "crane.manage"]);
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const today = todayInIndia();
  let from = DATE.test(one("from")) ? one("from") : `${addDays(today, -182).slice(0, 7)}-01`;
  let to = DATE.test(one("to")) ? one("to") : today;
  if (from > to) [from, to] = [to, from];
  return { from, to, crane: UUID.test(one("crane")) ? one("crane") : "" };
}
export type CraneFilters = Awaited<ReturnType<typeof craneFilters>>;

/** The Crane page: per crane, its jobs in the range, money received on them, balance due, tagged expenses and net. */
export async function craneReport(f: CraneFilters) {
  await connection();
  const me = await need(["crane.view", "crane.manage"]);
  const ctx = await getFirmContext();
  const list = (await db.select({ c: cranes, firm: firms.shortName }).from(cranes).innerJoin(firms, eq(firms.id, cranes.firmId)).where(inFirms("cranes.firm_id", ctx.inView)).orderBy(asc(firms.sortOrder), asc(cranes.name))).filter((r) => firmAllowed(me, r.c.firmId));
  const shown = f.crane ? list.filter((r) => r.c.id === f.crane) : list;
  const ids = shown.map((r) => r.c.id);
  const [jobs, paid, exp] = ids.length
    ? await Promise.all([
        db
          .select({ j: craneJobs, operator: employees.name })
          .from(craneJobs)
          .leftJoin(employees, eq(employees.id, craneJobs.operatorId))
          .where(and(inArray(craneJobs.craneId, ids), sql`${craneJobs.jobDate} between ${f.from} and ${f.to}`))
          .orderBy(desc(craneJobs.jobDate), desc(craneJobs.jobNo)),
        db.execute<{ job_id: string; paid: string }>(sql`
          select r.crane_job_id as job_id, sum(r.total_paise) as paid from receipts r join crane_jobs j on j.id = r.crane_job_id and r.reversed_at is null
          where j.crane_id = any(${sql.param(ids)}::uuid[]) and j.job_date between ${f.from} and ${f.to} group by 1`),
        db.execute<{ crane_id: string; category: string; total: string }>(sql`
          select crane_id, category, sum(amount_paise) as total from expenses
          where crane_id = any(${sql.param(ids)}::uuid[]) and status <> 'REJECTED' and expense_date between ${f.from} and ${f.to} group by 1, 2`),
      ])
    : [[], { rows: [] }, { rows: [] }];
  const paidOf = new Map(paid.rows.map((r) => [r.job_id, Number(r.paid)]));
  const per = shown.map(({ c, firm }) => {
    const js = jobs.filter((x) => x.j.craneId === c.id);
    const income = js.reduce((a, x) => a + x.j.amountPaise, 0);
    const received = js.reduce((a, x) => a + (paidOf.get(x.j.id) ?? 0), 0);
    const ex = exp.rows.filter((e) => e.crane_id === c.id);
    const expensesPaise = ex.reduce((a, e) => a + Number(e.total), 0);
    return {
      id: c.id,
      name: c.name,
      vehicleNo: c.vehicleNo,
      firm,
      isActive: c.isActive,
      incomePaise: income,
      receivedPaise: received,
      duePaise: income - received,
      expensesPaise,
      expensesByCategory: ex.map((e) => ({ category: e.category, paise: Number(e.total) })).sort((a, b) => b.paise - a.paise),
      netPaise: income - expensesPaise,
      jobs: js.map(({ j, operator }) => ({
        id: j.id,
        jobNo: j.jobNo,
        date: j.jobDate,
        party: j.partyName,
        mobile: j.partyMobile,
        place: j.place,
        workDone: j.workDone,
        chargeBy: CHARGE_BY[j.chargeBy as ChargeBy] ?? j.chargeBy,
        qty: qtyWords(j.chargeBy as ChargeBy, j.qty),
        ratePaise: j.ratePaise,
        amountPaise: j.amountPaise,
        paidPaise: paidOf.get(j.id) ?? 0,
        operator,
      })),
    };
  });
  const sum = (k: "incomePaise" | "receivedPaise" | "duePaise" | "expensesPaise" | "netPaise") => per.reduce((a, c) => a + c[k], 0);
  return {
    firmName: ctx.current?.shortName ?? "All firms",
    canAdd: can(me, "crane.manage") && list.some((r) => r.c.isActive),
    cranes: list.map((r) => ({ id: r.c.id, name: r.c.name })),
    per,
    totals: { incomePaise: sum("incomePaise"), receivedPaise: sum("receivedPaise"), duePaise: sum("duePaise"), expensesPaise: sum("expensesPaise"), netPaise: sum("netPaise") },
  };
}
export type CraneReport = Awaited<ReturnType<typeof craneReport>>;

/** One crane job, with its receipts (bank accounts masked). */
export async function getCraneJob(id: string) {
  await connection();
  const me = await need(["crane.view", "crane.manage"]);
  if (!UUID.test(id)) return null;
  const [r] = await db
    .select({ j: craneJobs, crane: cranes.name, vehicleNo: cranes.vehicleNo, firm: firms.shortName, operator: employees.name })
    .from(craneJobs)
    .innerJoin(cranes, eq(cranes.id, craneJobs.craneId))
    .innerJoin(firms, eq(firms.id, craneJobs.firmId))
    .leftJoin(employees, eq(employees.id, craneJobs.operatorId))
    .where(eq(craneJobs.id, id));
  if (!r || !firmAllowed(me, r.j.firmId)) return null;
  const recs = await receiptsForCraneJob(r.j.id);
  const paid = recs.reduce((a, x) => a + x.totalPaise, 0);
  const canReceive = can(me, "crane.manage");
  const j = r.j;
  return {
    id: j.id,
    jobNo: j.jobNo,
    date: j.jobDate,
    crane: r.crane,
    vehicleNo: r.vehicleNo,
    firm: r.firm,
    party: j.partyName,
    mobile: j.partyMobile,
    customerId: j.customerId,
    place: j.place,
    workDone: j.workDone,
    chargeBy: CHARGE_BY[j.chargeBy as ChargeBy] ?? j.chargeBy,
    qty: qtyWords(j.chargeBy as ChargeBy, j.qty),
    isFixed: j.chargeBy === "FIXED",
    ratePaise: j.ratePaise,
    amountPaise: j.amountPaise,
    operator: r.operator,
    notes: j.notes,
    photoFileId: j.photoFileId,
    createdBy: j.createdByName,
    receipts: recs,
    paidPaise: paid,
    duePaise: j.amountPaise - paid,
    canReceive,
    bankOptions: canReceive ? await bankAccountOptions(j.firmId) : [],
  };
}
export type CraneJobDetail = NonNullable<Awaited<ReturnType<typeof getCraneJob>>>;

/** "New crane job": the cranes in use in the firms on screen, operators, and each crane firm's bank accounts. */
export async function craneJobFormData() {
  await connection();
  const me = await need("crane.manage");
  const ctx = await getFirmContext();
  const list = (await db.select({ c: cranes, firm: firms.shortName }).from(cranes).innerJoin(firms, eq(firms.id, cranes.firmId)).where(and(eq(cranes.isActive, true), inFirms("cranes.firm_id", ctx.inView))).orderBy(asc(cranes.name))).filter((r) => firmAllowed(me, r.c.firmId));
  const firmIds = [...new Set(list.map((r) => r.c.firmId))];
  const ops = firmIds.length ? await db.select({ id: employees.id, name: employees.name, job: employees.job, firmId: employees.firmId }).from(employees).where(and(eq(employees.isActive, true), inArray(employees.firmId, firmIds))).orderBy(asc(employees.name)) : [];
  const banks = Object.fromEntries(await Promise.all(firmIds.map(async (f) => [f, await bankAccountOptions(f)] as const)));
  return {
    cranes: list.map((r) => ({ id: r.c.id, name: r.c.name, vehicleNo: r.c.vehicleNo, firm: r.firm, firmId: r.c.firmId })),
    // Crane operators first.
    operators: [...ops.filter((o) => o.job === "CRANE_OPERATOR"), ...ops.filter((o) => o.job !== "CRANE_OPERATOR")].map((o) => ({ id: o.id, name: o.name, firmId: o.firmId })),
    banks,
  };
}

/** Settings > Cranes. */
export async function listCranes() {
  await connection();
  const me = await need("crane.manage");
  const ctx = await getFirmContext();
  const rows = (await db.select({ c: cranes, firm: firms.shortName }).from(cranes).innerJoin(firms, eq(firms.id, cranes.firmId)).orderBy(asc(firms.sortOrder), asc(cranes.name))).filter((r) => firmAllowed(me, r.c.firmId));
  return { firms: ctx.firms.map((f) => ({ id: f.id, shortName: f.shortName })), current: ctx.current?.id ?? ctx.firms[0]?.id ?? "", rows: rows.map((r) => ({ id: r.c.id, name: r.c.name, vehicleNo: r.c.vehicleNo, firmId: r.c.firmId, firm: r.firm, isActive: r.c.isActive })) };
}

/** Expenses: the cranes of a firm, for the optional "For crane" field. */
export async function cranesOfFirm(firmId: string | null | undefined) {
  if (!firmId) return [];
  return db.select({ id: cranes.id, name: cranes.name }).from(cranes).where(and(eq(cranes.firmId, firmId), eq(cranes.isActive, true))).orderBy(asc(cranes.name));
}

/** Crane income in a range for the firms on screen (dashboard card; kept apart from sales). */
export async function craneIncome(ids: string[], from: string, to: string) {
  const [r] = (
    await db.execute<{ income: string; jobs: string; paid: string }>(sql`
      select coalesce(sum(j.amount_paise), 0) as income, count(*) as jobs, coalesce(sum(p.paid), 0) as paid
      from crane_jobs j left join (select crane_job_id, sum(total_paise) as paid from receipts where crane_job_id is not null and reversed_at is null group by 1) p on p.crane_job_id = j.id
      where ${inFirms("j.firm_id", ids)} and j.job_date between ${from} and ${to}`)
  ).rows;
  return { incomePaise: Number(r?.income ?? 0), jobs: Number(r?.jobs ?? 0), duePaise: Number(r?.income ?? 0) - Number(r?.paid ?? 0) };
}

/** Home tile (crane.view): this month's crane income and what is still due. */
export async function craneHomeTile() {
  await connection();
  const me = await need();
  if (!can(me, "crane.view")) return null;
  const ctx = await getFirmContext();
  const today = todayInIndia();
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(cranes).where(inFirms("cranes.firm_id", ctx.inView));
  if (!Number(n)) return null;
  return craneIncome(ctx.inView, `${today.slice(0, 7)}-01`, today);
}
