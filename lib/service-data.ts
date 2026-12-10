/**
 * Service visits for pages. A service man (service.do without service.manage) only ever gets his
 * own visits: filtered here, on the server, so another man's visit is never reachable by URL.
 * No prices or costs are sent to anyone from here.
 */
import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { customers, employees, firms, invItems, sales, serviceVisitAttempts, serviceVisitParts, serviceVisits, serviceWorkChoices, warranties, warrantyClaims } from "@/db/schema";
import { ensureWorkChoices, soldUnitBySerial } from "@/db/service-writer";
import { can } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import { need } from "@/lib/auth/guard";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { VISIT_STATUSES, VISIT_TYPES, type VisitType } from "@/lib/incentives";
import { inFirms } from "@/lib/inventory/firm-view";
import { isOutcome, OUTCOMES, partInfo } from "@/lib/service";
import { todayInIndia } from "@/lib/tickets";
import { partStatus } from "@/lib/warranty";

const UUID = /^[0-9a-f-]{36}$/i;
const NONE = "00000000-0000-0000-0000-000000000000";

/** The employee record of the signed-in person, if any. */
export async function myEmployee(me: Pick<CurrentUser, "id">) {
  const [e] = await db.select().from(employees).where(eq(employees.userId, me.id));
  return e ?? null;
}

/** Who sees which visits: managers see the firms they may use; a service man only his own. */
async function scope(me: CurrentUser) {
  if (can(me, "service.manage") || can(me, "service.bill") || can(me, "warranty.claims")) return { all: true as const, employeeId: null };
  const e = await myEmployee(me);
  return { all: false as const, employeeId: e?.id ?? NONE };
}

/** The warranty of a unit (or of the product line on a sale), part by part, on today's date. */
async function warrantyOf(unitId: string | null, saleId: string | null, itemId: string | null) {
  if (!unitId && !(saleId && itemId)) return [];
  const [w] = unitId ? await db.select().from(warranties).where(eq(warranties.unitId, unitId)) : await db.select().from(warranties).where(and(eq(warranties.saleId, saleId!), eq(warranties.itemId, itemId!)));
  if (!w) return [];
  const today = todayInIndia();
  return w.parts.map((p) => ({ part: p.part, covers: p.covers, excludes: p.excludes, ...partStatus(p, today) }));
}

/** "Service": open visits, and visits done this month per service man. */
export async function listVisits() {
  await connection();
  const me = await need(["service.manage", "service.do", "service.bill", "warranty.claims"]);
  const ctx = await getFirmContext();
  const sc = await scope(me);
  const month = todayInIndia().slice(0, 7);
  const where = sc.all ? inFirms("service_visits.firm_id", ctx.inView) : eq(serviceVisits.employeeId, sc.employeeId);
  const rows = await db
    .select({ v: serviceVisits, man: employees.name, customer: customers.companyName, village: customers.village, mobile: customers.mobile, item: invItems.name, firm: firms.shortName })
    .from(serviceVisits)
    .innerJoin(employees, eq(employees.id, serviceVisits.employeeId))
    .innerJoin(customers, eq(customers.id, serviceVisits.customerId))
    .innerJoin(firms, eq(firms.id, serviceVisits.firmId))
    .leftJoin(invItems, eq(invItems.id, serviceVisits.itemId))
    .where(and(where, sql`(${serviceVisits.status} = 'OPEN' or to_char(${serviceVisits.doneOn}, 'YYYY-MM') = ${month})`))
    .orderBy(asc(serviceVisits.plannedDate), asc(serviceVisits.visitNo));
  const mine = rows.filter((r) => firmAllowed(me, r.v.firmId) || !sc.all);
  const view = (r: (typeof mine)[number]) => ({
    id: r.v.id,
    visitNo: r.v.visitNo,
    firm: r.firm,
    type: VISIT_TYPES[r.v.visitType as VisitType] ?? r.v.visitType,
    complaint: r.v.complaint,
    serviceMan: r.man,
    customer: r.customer,
    village: r.village,
    mobile: r.mobile,
    product: r.item,
    serialNo: r.v.serialNo,
    plannedDate: r.v.plannedDate,
    doneOn: r.v.doneOn,
    late: r.v.status === "OPEN" && r.v.plannedDate < todayInIndia(),
    /** Open visits: the last attempt that didn't finish it ("Part needed", …), for planning the next visit. */
    lastOutcome: r.v.status === "OPEN" && isOutcome(r.v.lastOutcome) ? OUTCOMES[r.v.lastOutcome].short : null,
  });
  const open = mine.filter((r) => r.v.status === "OPEN").map(view);
  const done = mine.filter((r) => r.v.status === "DONE").map(view);
  const perMan = [...new Set(done.map((d) => d.serviceMan))].map((name) => ({ name, count: done.filter((d) => d.serviceMan === name).length })).sort((a, b) => b.count - a.count);
  return { canAdd: can(me, "service.manage") && !!ctx.current, own: !sc.all, open, done, perMan, month };
}

/** One visit: the customer, product, delivery date and the warranty of each part. Null when not theirs. */
export async function getVisit(id: string) {
  await connection();
  const me = await need(["service.manage", "service.do", "service.bill", "warranty.claims"]);
  if (!UUID.test(id)) return null;
  const sc = await scope(me);
  const [r] = await db
    .select({ v: serviceVisits, man: employees.name, manUser: employees.userId, c: customers, item: invItems.name, model: invItems.model, firm: firms.shortName, deliveryDate: sales.deliveryDate, invoiceNo: sales.invoiceNo })
    .from(serviceVisits)
    .innerJoin(employees, eq(employees.id, serviceVisits.employeeId))
    .innerJoin(customers, eq(customers.id, serviceVisits.customerId))
    .innerJoin(firms, eq(firms.id, serviceVisits.firmId))
    .leftJoin(invItems, eq(invItems.id, serviceVisits.itemId))
    .leftJoin(sales, eq(sales.id, serviceVisits.saleId))
    .where(eq(serviceVisits.id, id));
  if (!r) return null;
  if (sc.all ? !firmAllowed(me, r.v.firmId) : r.v.employeeId !== sc.employeeId) return null;
  const v = r.v;
  const attempts = await db.select().from(serviceVisitAttempts).where(eq(serviceVisitAttempts.visitId, v.id)).orderBy(desc(serviceVisitAttempts.at));
  return {
    id: v.id,
    visitNo: v.visitNo,
    firm: r.firm,
    status: v.status as keyof typeof VISIT_STATUSES,
    statusLabel: VISIT_STATUSES[v.status as keyof typeof VISIT_STATUSES] ?? v.status,
    type: VISIT_TYPES[v.visitType as VisitType] ?? v.visitType,
    complaint: v.complaint,
    serviceMan: r.man,
    plannedDate: v.plannedDate,
    customer: { name: r.c.companyName, mobile: r.c.mobile ?? r.c.pocPhone, village: r.c.village, address: [r.c.addressLine1, r.c.taluka, r.c.district].filter(Boolean).join(", ") },
    product: r.item ? `${r.item}${r.model ? ` (${r.model})` : ""}` : null,
    serialNo: v.serialNo,
    deliveryDate: r.deliveryDate,
    invoiceNo: r.invoiceNo,
    warranty: await warrantyOf(v.unitId, v.saleId, v.itemId),
    workDone: v.workDone,
    workTiles: v.workTiles,
    notes: v.notes,
    photoFileId: v.photoFileId,
    voiceFileId: v.voiceFileId,
    lastOutcome: v.status === "OPEN" && isOutcome(v.lastOutcome) ? OUTCOMES[v.lastOutcome].short : null,
    /** Every result given, newest first: who, when, what happened, with its photo and voice note. */
    attempts: attempts.map((a) => ({ id: a.id, outcome: isOutcome(a.outcome) ? a.outcome : "NOT_FIXED", at: a.at.toISOString(), by: a.byName, workTiles: a.workTiles, notes: a.notes, photoFileId: a.photoFileId, voiceFileId: a.voiceFileId })),
    doneOn: v.doneOn,
    doneBy: v.doneByName,
    canMarkDone: v.status === "OPEN" && (can(me, "service.manage") || (can(me, "service.do") && r.manUser === me.id)),
    parts: await visitParts(me, v),
    createdBy: v.createdByName,
  };
}
/** Parts used on a done visit: Free (warranty) or Customer pays, the bill and the claim. No costs here. */
async function visitParts(me: CurrentUser, v: typeof serviceVisits.$inferSelect) {
  const rows = await db.select().from(serviceVisitParts).where(eq(serviceVisitParts.visitId, v.id)).orderBy(asc(serviceVisitParts.id));
  const [bill] = v.serviceBillId ? await db.select({ id: sales.id, invoiceNo: sales.invoiceNo, totalPaise: sales.totalPaise }).from(sales).where(eq(sales.id, v.serviceBillId)) : [];
  const claims = can(me, "warranty.claims");
  const [claim] = claims ? await db.select({ id: warrantyClaims.id, claimNo: warrantyClaims.claimNo, status: warrantyClaims.status }).from(warrantyClaims).where(eq(warrantyClaims.visitId, v.id)) : [];
  const done = v.status === "DONE";
  const canBill = done && can(me, "service.bill") && firmAllowed(me, v.firmId);
  return {
    list: rows.map((p) => ({ id: p.id, name: p.name, mr: partInfo(p.name).mr, qty: Number(p.qty), pays: p.pays as "FREE" | "CUSTOMER", ratePaise: canBill ? p.ratePaise : null, changeReason: p.changeReason, changedBy: p.changedByName })),
    bill: bill ? { id: bill.id, invoiceNo: bill.invoiceNo, totalPaise: canBill ? bill.totalPaise : null } : null,
    claim: claim ? { id: claim.id, claimNo: claim.claimNo, status: claim.status } : null,
    canChange: canBill && !v.serviceBillId && !claim,
    canBill: canBill && !v.serviceBillId,
    canClaim: done && claims && firmAllowed(me, v.firmId) && !claim && rows.some((p) => p.pays === "FREE"),
  };
}

export type VisitDetail = NonNullable<Awaited<ReturnType<typeof getVisit>>>;

/** Mark done: the work tiles in use, in order (a new database gets the default ones). */
export async function markDoneChoices() {
  await need(["service.manage", "service.do"]);
  await ensureWorkChoices(db);
  return db.select({ id: serviceWorkChoices.id, en: serviceWorkChoices.labelEn, mr: serviceWorkChoices.labelMr }).from(serviceWorkChoices).where(eq(serviceWorkChoices.isActive, true)).orderBy(asc(serviceWorkChoices.sortOrder), asc(serviceWorkChoices.labelEn));
}

/** "Parts used?" tiles: the spare parts and oil in the visit firm's stock (Marathi with English). No prices. */
export async function markDoneParts(visitId: string) {
  await need(["service.manage", "service.do"]);
  const [v] = await db.select({ firmId: serviceVisits.firmId }).from(serviceVisits).where(eq(serviceVisits.id, visitId));
  if (!v) return [];
  const rows = await db.execute<{ id: string; name: string; qty: string }>(sql`
    select i.id, i.name, st.qty_on_hand as qty from inv_items i join inv_categories c on c.id = i.category_id
      join inv_stock st on st.item_id = i.id and st.firm_id = ${v.firmId}
    where i.is_active and not i.has_serials and c.name in ('Spare parts', 'Oil & lubricants') and st.qty_on_hand > 0
    order by i.name`);
  return rows.rows.map((r) => ({ itemId: r.id, en: r.name, mr: partInfo(r.name).mr, inStock: Number(r.qty) }));
}

/** Settings > Service (Owner only): every choice, switched off ones too. */
export async function workChoicesSettings() {
  await connection();
  await need("service.settings");
  await ensureWorkChoices(db);
  const rows = await db.select().from(serviceWorkChoices).orderBy(asc(serviceWorkChoices.sortOrder), asc(serviceWorkChoices.labelEn));
  return rows.map((r) => ({ id: r.id, en: r.labelEn, mr: r.labelMr, isActive: r.isActive }));
}

/** "New visit": the firm on screen and its service men. */
export async function visitFormData() {
  await connection();
  await need("service.manage");
  const ctx = await getFirmContext();
  const firm = ctx.current;
  const men = firm ? await db.select({ id: employees.id, name: employees.name }).from(employees).where(and(eq(employees.firmId, firm.id), eq(employees.job, "SERVICE_MAN"), eq(employees.isActive, true))).orderBy(asc(employees.name)) : [];
  return { firm: firm ? { id: firm.id, shortName: firm.shortName } : null, serviceMen: men };
}

/** What a serial number tells the "New visit" form (no prices). */
export async function visitSerialInfo(serial: string) {
  const found = await soldUnitBySerial(db, serial);
  if (!found?.unit) return { ok: false as const, message: `${serial.trim().toUpperCase()} is not a serial number we know.` };
  if (!found.sale?.customerId) return { ok: false as const, message: `${found.serial} hasn't been sold to a customer yet.` };
  const [c] = await db.select().from(customers).where(eq(customers.id, found.sale.customerId));
  const [it] = await db.select({ name: invItems.name, model: invItems.model }).from(invItems).where(eq(invItems.id, found.unit.itemId));
  return {
    ok: true as const,
    serial: found.serial,
    customer: { id: c.id, name: c.companyName, mobile: c.mobile ?? c.pocPhone, village: c.village },
    product: it ? `${it.name}${it.model ? ` (${it.model})` : ""}` : "",
    deliveryDate: found.sale.deliveryDate,
    invoiceNo: found.sale.invoiceNo,
    warranty: await warrantyOf(found.unit.id, found.sale.id, found.unit.itemId),
  };
}

/** Home tiles: open visits (managers: firms in view; a service man: his own). */
export async function serviceHomeTile() {
  await connection();
  const me = await need();
  if (!can(me, "service.manage") && !can(me, "service.do")) return null;
  const ctx = await getFirmContext();
  const sc = await scope(me);
  const [{ n, late }] = await db
    .select({ n: sql<number>`count(*)::int`, late: sql<number>`count(*) filter (where ${serviceVisits.plannedDate} < ${todayInIndia()})::int` })
    .from(serviceVisits)
    .where(and(eq(serviceVisits.status, "OPEN"), sc.all ? inFirms("service_visits.firm_id", ctx.inView) : eq(serviceVisits.employeeId, sc.employeeId)));
  return { own: !sc.all, open: Number(n), late: Number(late) };
}
