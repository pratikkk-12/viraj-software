/**
 * Enquiries board (dealers): read-only queries for pages, Home, the dashboard and the Excel file.
 * Who sees what is decided here, on the server, for every list, search, detail page and download:
 * - Salesperson (crm.view_own): enquiries assigned to them, plus unassigned ones of their firm.
 * - Branch manager (crm.view_firm): every enquiry of their firms.
 * - Owner, Accounts (crm.view_all): every enquiry, in all firms (following the firm picker).
 * No purchase rates, costs or supplier names are ever read here.
 */
import "server-only";
import { asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { assignableFor } from "@/db/enquiry-writer";
import { crmLostReasons, crmSources, crmStages, customers, firms, invItems, leadEvents, leadProducts, leads, metaLeads, sales, teamMembers } from "@/db/schema";
import { can } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import { need } from "@/lib/auth/guard";
import { getFirmContext } from "@/lib/firm-context";
import { daysSince, META_SOURCE } from "@/lib/enquiries";
import { getModulesOn } from "@/lib/firms-data";
import { inFirms } from "@/lib/inventory/firm-view";
import { isModuleOn } from "@/lib/modules";
import { todayInIndia } from "@/lib/tickets";

export const ENQUIRY_VIEWERS = ["crm.view_own", "crm.view_firm", "crm.view_all"] as const;

/** The enquiries this person may see, in the firms on screen (raw SQL on alias "l"). */
export function enquiryScope(me: CurrentUser, firmIds: string[]): SQL {
  const inView = inFirms("l.firm_id", firmIds);
  if (can(me, "crm.view_all") || can(me, "crm.view_firm")) return inView;
  // Salesperson: their own, and unassigned ones of their firm (which they can take).
  return sql`${inView} and (l.assigned_to = ${me.teamMemberId} or l.assigned_to is null)`;
}

/** May this person see this enquiry (for actions on one enquiry)? */
export async function mayOpenEnquiry(me: CurrentUser, id: string) {
  const ctx = await getFirmContext();
  const firmIds = ctx.firms.map((f) => f.id);
  const r = await db.execute<{ id: string }>(sql`select l.id from leads l where l.id = ${id} and l.deleted_at is null and ${enquiryScope(me, firmIds)}`);
  return r.rows.length > 0;
}

export interface BoardFilters {
  assigned?: string | null;
  source?: string | null;
  due?: boolean;
  q?: string | null;
}

/** The board: stages with their cards (firms on screen, the person's scope, the filters). */
export async function getEnquiryBoard(f: BoardFilters = {}) {
  await connection();
  const me = await need([...ENQUIRY_VIEWERS]);
  const ctx = await getFirmContext();
  const today = todayInIndia();
  const where: SQL[] = [sql`l.deleted_at is null`, sql`l.firm_id is not null`, enquiryScope(me, ctx.inView)];
  if (f.assigned === "none") where.push(sql`l.assigned_to is null`);
  else if (f.assigned === "me") where.push(sql`l.assigned_to = ${me.teamMemberId}`);
  else if (f.assigned && /^[0-9a-f-]{36}$/i.test(f.assigned)) where.push(sql`l.assigned_to = ${f.assigned}`);
  if (f.source === "meta") where.push(sql`l.source_id = (select id from crm_sources where name = ${META_SOURCE} limit 1)`);
  else if (f.source && /^[0-9a-f-]{36}$/i.test(f.source)) where.push(sql`l.source_id = ${f.source}`);
  if (f.due) where.push(sql`l.next_follow_up <= ${today} and st.type = 'OPEN'`);
  const q = (f.q ?? "").trim();
  if (q) {
    const digits = q.replace(/\D/g, "");
    where.push(sql`(l.contact_name ilike ${`%${q}%`} or l.village ilike ${`%${q}%`} or l.lead_no ilike ${`%${q}%`} ${digits.length >= 4 ? sql`or l.mobile like ${`%${digits}%`}` : sql``})`);
  }
  const [stages, rows, sources] = await Promise.all([
    db.select().from(crmStages).orderBy(asc(crmStages.sortOrder)),
    db.execute<{
      id: string; lead_no: string; name: string; mobile: string | null; village: string | null; interested: string | null; stage_id: string; source: string; updated_at: string;
      next_follow_up: string | null; assigned_name: string | null; assigned_to: string | null; firm: string; customer_id: string | null; check_number: boolean; needs_firm: boolean; sale_id: string | null; products: string | null; st_type: string; lost: string | null;
    }>(sql`
      select l.id, l.lead_no, l.contact_name as name, l.mobile, l.village, l.interested_text as interested, l.stage_id, src.name as source, l.updated_at::text,
        l.next_follow_up::text, tm.name as assigned_name, l.assigned_to, f.short_name as firm, l.customer_id, l.check_number, l.needs_firm, l.sale_id,
        (select string_agg(i.name, ', ' order by i.name) from lead_products lp join inv_items i on i.id = lp.item_id where lp.lead_id = l.id) as products,
        st.type as st_type, lr.name as lost
      from leads l join crm_stages st on st.id = l.stage_id join crm_sources src on src.id = l.source_id join firms f on f.id = l.firm_id
      left join team_members tm on tm.id = l.assigned_to left join crm_lost_reasons lr on lr.id = l.lost_reason_id
      where ${sql.join(where, sql` and `)}
      order by l.updated_at desc limit 600`),
    db.select({ id: crmSources.id, name: crmSources.name }).from(crmSources).where(eq(crmSources.isActive, true)).orderBy(asc(crmSources.sortOrder)),
  ]);
  const cards = rows.rows.map((r) => ({
    id: r.id,
    leadNo: r.lead_no,
    name: r.name,
    mobile: r.mobile,
    village: r.village,
    product: r.products ?? r.interested ?? null,
    stageId: r.stage_id,
    source: r.source,
    fromMeta: r.source === META_SOURCE,
    days: daysSince(r.updated_at, today),
    nextFollowUp: r.next_follow_up,
    overdue: !!r.next_follow_up && r.next_follow_up < today && r.st_type === "OPEN",
    dueToday: r.next_follow_up === today && r.st_type === "OPEN",
    assignedName: r.assigned_name,
    unassigned: !r.assigned_to,
    firm: r.firm,
    existingCustomer: !!r.customer_id,
    checkNumber: r.check_number,
    needsFirm: r.needs_firm,
    sold: !!r.sale_id,
    lostReason: r.lost,
  }));
  const [team, lostReasons] = await Promise.all([
    ctx.current ? assignableFor(db, ctx.current.id) : Promise.resolve([]),
    db.select({ id: crmLostReasons.id, name: crmLostReasons.name }).from(crmLostReasons).where(eq(crmLostReasons.isActive, true)).orderBy(asc(crmLostReasons.sortOrder)),
  ]);
  return {
    lostReasons,
    canSell: can(me, "sales.create"),
    stages: stages.map((s) => ({ id: s.id, name: s.name, type: s.type, color: s.color, count: cards.filter((c) => c.stageId === s.id).length })),
    cards,
    sources,
    team,
    firm: ctx.current ? { id: ctx.current.id, shortName: ctx.current.shortName } : null,
    group: !ctx.current,
    canAdd: can(me, "crm.edit") && !!ctx.current,
    canMove: can(me, "crm.edit"),
    canAssign: can(me, "crm.assign"),
    canImport: can(me, "crm.import") || can(me, "crm.meta_settings"),
    seesAll: can(me, "crm.view_all") || can(me, "crm.view_firm"),
  };
}
export type EnquiryBoard = Awaited<ReturnType<typeof getEnquiryBoard>>;
export type EnquiryCard = EnquiryBoard["cards"][number];

/** One enquiry (in the person's scope), with its history. */
export async function getEnquiry(id: string) {
  await connection();
  const me = await need([...ENQUIRY_VIEWERS]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  if (!(await mayOpenEnquiry(me, id))) return null;
  const [l] = await db.select().from(leads).where(eq(leads.id, id));
  const [stages, [src], [firm], products, events, [lost], [assigned], cust, sale, allProducts, reasons] = await Promise.all([
    db.select().from(crmStages).orderBy(asc(crmStages.sortOrder)),
    db.select().from(crmSources).where(eq(crmSources.id, l.sourceId)),
    db.select({ id: firms.id, shortName: firms.shortName }).from(firms).where(eq(firms.id, l.firmId!)),
    db.select({ id: invItems.id, name: invItems.name, model: invItems.model }).from(leadProducts).innerJoin(invItems, eq(invItems.id, leadProducts.itemId)).where(eq(leadProducts.leadId, id)),
    db.select().from(leadEvents).where(eq(leadEvents.leadId, id)).orderBy(desc(leadEvents.createdAt), desc(leadEvents.id)),
    l.lostReasonId ? db.select().from(crmLostReasons).where(eq(crmLostReasons.id, l.lostReasonId)) : Promise.resolve([]),
    l.assignedTo ? db.select({ name: teamMembers.name }).from(teamMembers).where(eq(teamMembers.id, l.assignedTo)) : Promise.resolve([]),
    l.customerId ? db.select({ id: customers.id, name: customers.companyName, village: customers.village }).from(customers).where(eq(customers.id, l.customerId)) : Promise.resolve([]),
    l.saleId ? db.select({ id: sales.id, invoiceNo: sales.invoiceNo }).from(sales).where(eq(sales.id, l.saleId)) : Promise.resolve([]),
    db.select({ id: invItems.id, name: invItems.name }).from(invItems).where(eq(invItems.isActive, true)).orderBy(asc(invItems.name)),
    db.select({ id: crmLostReasons.id, name: crmLostReasons.name }).from(crmLostReasons).where(eq(crmLostReasons.isActive, true)).orderBy(asc(crmLostReasons.sortOrder)),
  ]);
  const stage = stages.find((s) => s.id === l.stageId)!;
  const today = todayInIndia();
  return {
    id: l.id,
    leadNo: l.leadNo,
    name: l.contactName,
    mobile: l.mobile,
    village: l.village,
    taluka: l.taluka,
    district: l.district,
    interestedText: l.interestedText,
    notes: l.notes,
    products,
    allProducts,
    source: src?.name ?? "",
    firm,
    stage: { id: stage.id, name: stage.name, type: stage.type, color: stage.color },
    stages: stages.map((s) => ({ id: s.id, name: s.name, type: s.type, color: s.color })),
    lostReasons: reasons,
    lost: lost ? { reason: lost.name, note: l.lostNote } : null,
    assignedTo: l.assignedTo,
    assignedName: assigned?.name ?? null,
    team: await assignableFor(db, l.firmId!),
    nextFollowUp: l.nextFollowUp,
    overdue: !!l.nextFollowUp && l.nextFollowUp < today && stage.type === "OPEN",
    customer: cust[0] ?? null,
    sale: sale[0] ?? null,
    checkNumber: l.checkNumber,
    needsFirm: l.needsFirm,
    meta: l.metaLeadId ? { formName: l.metaFormName, campaign: l.metaCampaign, ad: l.metaAd, createdAt: l.metaCreatedAt?.toISOString() ?? null } : null,
    createdAt: l.createdAt.toISOString(),
    history: events.map((e) => ({ id: e.id, type: e.type, message: e.message, by: e.createdBy, at: e.createdAt.toISOString() })),
    canEdit: can(me, "crm.edit"),
    canAssign: can(me, "crm.assign"),
    canTake: can(me, "crm.edit") && !l.assignedTo && !can(me, "crm.assign"),
    canSell: can(me, "sales.create"),
  };
}
export type EnquiryDetail = NonNullable<Awaited<ReturnType<typeof getEnquiry>>>;

/** What the new-enquiry form chooses from. */
export async function getEnquiryFormData() {
  await connection();
  const me = await need(["crm.edit"]);
  const ctx = await getFirmContext();
  const [products, sources] = await Promise.all([
    db.select({ id: invItems.id, name: invItems.name, model: invItems.model }).from(invItems).where(eq(invItems.isActive, true)).orderBy(asc(invItems.name)),
    db.select({ id: crmSources.id, name: crmSources.name }).from(crmSources).where(eq(crmSources.isActive, true)).orderBy(asc(crmSources.sortOrder)),
  ]);
  const team = ctx.current ? await assignableFor(db, ctx.current.id) : [];
  return {
    firm: ctx.current ? { id: ctx.current.id, shortName: ctx.current.shortName } : null,
    products,
    sources,
    team,
    canAssign: can(me, "crm.assign"),
    me: { teamMemberId: me.teamMemberId, name: me.name },
  };
}

/** Home: today's and overdue follow-ups (open enquiries in the person's scope). */
export async function getFollowUpsToday() {
  await connection();
  const me = await need([...ENQUIRY_VIEWERS]);
  const ctx = await getFirmContext();
  const today = todayInIndia();
  const r = await db.execute<{ id: string; name: string; mobile: string | null; village: string | null; next_follow_up: string; firm: string }>(sql`
    select l.id, l.contact_name as name, l.mobile, l.village, l.next_follow_up::text, f.short_name as firm
    from leads l join crm_stages st on st.id = l.stage_id join firms f on f.id = l.firm_id
    where l.deleted_at is null and st.type = 'OPEN' and l.next_follow_up <= ${today} and ${enquiryScope(me, ctx.inView)}
      ${can(me, "crm.view_firm") || can(me, "crm.view_all") ? sql`` : sql`and l.assigned_to = ${me.teamMemberId}`}
    order by l.next_follow_up, l.contact_name limit 50`);
  const newFromMeta = await db.execute<{ n: string }>(sql`
    select count(*) as n from leads l join crm_stages st on st.id = l.stage_id join crm_sources src on src.id = l.source_id
    where l.deleted_at is null and st.sort_order = (select min(sort_order) from crm_stages) and src.name = ${META_SOURCE} and ${enquiryScope(me, ctx.inView)}`);
  return { today, list: r.rows.map((x) => ({ id: x.id, name: x.name, mobile: x.mobile, village: x.village, date: x.next_follow_up, overdue: x.next_follow_up < today, firm: x.firm })), newFromMeta: Number(newFromMeta.rows[0]?.n ?? 0) };
}

/** Dashboard and Home: enquiries this month (new, won, lost) and won % by source, for the firms on screen. */
export async function getEnquiryMonth() {
  await connection();
  const me = await need([...ENQUIRY_VIEWERS, "dashboard.view"]);
  const ctx = await getFirmContext();
  const month = todayInIndia().slice(0, 7);
  const scope = can(me, "crm.view_own") || can(me, "crm.view_firm") || can(me, "crm.view_all") ? enquiryScope(me, ctx.inView) : inFirms("l.firm_id", ctx.inView);
  const r = await db.execute<{ source: string; created: string; won: string; lost: string }>(sql`
    select src.name as source,
      count(*) filter (where to_char(l.created_at at time zone 'Asia/Kolkata', 'YYYY-MM') = ${month}) as created,
      count(*) filter (where to_char(l.won_at at time zone 'Asia/Kolkata', 'YYYY-MM') = ${month}) as won,
      count(*) filter (where to_char(l.lost_at at time zone 'Asia/Kolkata', 'YYYY-MM') = ${month}) as lost
    from leads l join crm_sources src on src.id = l.source_id
    where l.deleted_at is null and l.firm_id is not null and ${scope}
    group by src.name order by src.name`);
  const rows = r.rows.map((x) => ({ source: x.source, created: Number(x.created), won: Number(x.won), lost: Number(x.lost) }));
  const sum = (k: "created" | "won" | "lost") => rows.reduce((a, x) => a + x[k], 0);
  const pct = (won: number, lost: number) => (won + lost ? Math.round((won / (won + lost)) * 100) : null);
  return { created: sum("created"), won: sum("won"), lost: sum("lost"), bySource: rows.filter((x) => x.created || x.won || x.lost).map((x) => ({ ...x, wonPct: pct(x.won, x.lost) })) };
}

/** Rows for the Enquiries Excel download (the person's scope, firms on screen). */
export async function getEnquiryExport() {
  await connection();
  const me = await need([...ENQUIRY_VIEWERS]);
  const ctx = await getFirmContext();
  const r = await db.execute<{ lead_no: string; created: string; name: string; mobile: string | null; village: string | null; taluka: string | null; district: string | null; interested: string | null; products: string | null; source: string; stage: string; firm: string; assigned: string | null; next_follow_up: string | null; lost: string | null; invoice_no: string | null }>(sql`
    select l.lead_no, (l.created_at at time zone 'Asia/Kolkata')::date::text as created, l.contact_name as name, l.mobile, l.village, l.taluka, l.district, l.interested_text as interested,
      (select string_agg(i.name, ', ') from lead_products lp join inv_items i on i.id = lp.item_id where lp.lead_id = l.id) as products,
      src.name as source, st.name as stage, f.short_name as firm, tm.name as assigned, l.next_follow_up::text, lr.name as lost, s.invoice_no
    from leads l join crm_sources src on src.id = l.source_id join crm_stages st on st.id = l.stage_id join firms f on f.id = l.firm_id
    left join team_members tm on tm.id = l.assigned_to left join crm_lost_reasons lr on lr.id = l.lost_reason_id left join sales s on s.id = l.sale_id
    where l.deleted_at is null and ${enquiryScope(me, ctx.inView)}
    order by l.created_at desc limit 5000`);
  return r.rows;
}

/** Waiting Meta leads count (for the status line). */
export async function waitingMetaLeads() {
  await connection();
  await need(["crm.meta_settings", "crm.import"]);
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(metaLeads).where(eq(metaLeads.status, "WAITING"));
  return Number(r?.n ?? 0);
}


/** Home: "Follow-ups today", "New from Meta ads" and "Enquiries this month" (null when the person has no enquiries). */
export async function enquiriesHomeTile() {
  await connection();
  const me = await need();
  if (!ENQUIRY_VIEWERS.some((p) => can(me, p))) return null;
  const [f, m] = await Promise.all([getFollowUpsToday(), getEnquiryMonth()]);
  return { due: f.list.length, overdue: f.list.filter((x) => x.overdue).length, newFromMeta: f.newFromMeta, month: m, list: f.list.slice(0, 5) };
}

/** Firm dashboard: the enquiries card (null when the Enquiries module is off). */
export async function dashboardEnquiries() {
  const on = await getModulesOn();
  if (!isModuleOn(on.on, "crm")) return null;
  return getEnquiryMonth();
}

/** Settings > Enquiries: the stages, sources and lost reasons. */
export async function getEnquirySettings() {
  await connection();
  const me = await need(["crm.stages", "crm.meta_settings"]);
  const [stages, sources, reasons] = await Promise.all([
    db.select({ id: crmStages.id, name: crmStages.name, type: crmStages.type, color: crmStages.color }).from(crmStages).orderBy(asc(crmStages.sortOrder)),
    db.select({ id: crmSources.id, name: crmSources.name }).from(crmSources).where(eq(crmSources.isActive, true)).orderBy(asc(crmSources.sortOrder)),
    db.select({ id: crmLostReasons.id, name: crmLostReasons.name }).from(crmLostReasons).where(eq(crmLostReasons.isActive, true)).orderBy(asc(crmLostReasons.sortOrder)),
  ]);
  return { stages, sources, reasons, canStages: can(me, "crm.stages"), canMeta: can(me, "crm.meta_settings") };
}
