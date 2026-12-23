/**
 * Meta ad leads: every way in (webhook, connector route, file import, catch-up) ends in
 * enquiryFromLead(). Only the mapped fields are kept; the raw message from Meta is never stored.
 * Relative imports so scripts, routes and tests can use it.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { cleanIndianMobile } from "../lib/enquiries";
import { formatDate } from "../lib/format";
import { applyMapping, leadFromGraph, type GraphLead, type IncomingLead } from "../lib/meta-leads";
import { questionKey } from "../lib/enquiries";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { createEnquiry, DuplicateEnquiryError, openEnquiryForMobile } from "./enquiry-writer";
import { UserFacingError } from "./quote-writer";
import { appUsers, firms, leadEvents, leads, leadSourceKeys, metaForms, metaLeads, rolePermissions, userFirms, userRoles } from "./schema";

export type LeadVia = "webhook" | "inbound" | "import" | "catchup";
export type LeadResult = { status: "created" | "again" | "already"; leadId: string; leadNo?: string };

/** A form without a Meta form id (a connector or a file that only names it) gets a key from its name. */
export const formKeyFor = (lead: Pick<IncomingLead, "formId" | "formName">) => (lead.formId ? lead.formId : lead.formName ? `name:${questionKey(lead.formName).slice(0, 60)}` : null);

/** The firm's salespeople, in name order (for turn-by-turn assignment). */
export async function salespeopleFor(db: DB | Tx, firmId: string) {
  const rows = await db.execute<{ team_member_id: string; name: string }>(sql`
    select distinct u.team_member_id, u.full_name as name from ${appUsers} u
    join ${userRoles} ur on ur.user_id = u.id join ${rolePermissions} rp on rp.role_id = ur.role_id and rp.permission = 'crm.view_own'
    where u.deactivated_at is null and u.can_sign_in and not u.all_firms
      and exists (select 1 from ${userFirms} uf where uf.user_id = u.id and uf.firm_id = ${firmId})
    order by u.full_name`);
  return rows.rows.map((r) => ({ teamMemberId: r.team_member_id, name: r.name }));
}

async function mainBranch(tx: DB | Tx) {
  const [f] = await tx.select().from(firms).orderBy(sql`(${firms.code} = 'MB') desc`, asc(firms.sortOrder)).limit(1);
  if (!f) throw new UserFacingError("Please add a firm first.");
  return f;
}

/** Records a form we've seen (from any way in), with its questions, so the Owner can map it. */
async function seeForm(tx: DB | Tx, lead: IncomingLead) {
  const key = formKeyFor(lead);
  if (!key) return null;
  const seenKeys = new Set<string>();
  const questions = lead.answers.map((a) => a.question).filter((q) => !seenKeys.has(questionKey(q)) && seenKeys.add(questionKey(q))).slice(0, 30);
  const [existing] = await tx.select().from(metaForms).where(eq(metaForms.formId, key)).for("update");
  if (!existing) {
    const [row] = await tx
      .insert(metaForms)
      .values({ formId: key, name: (lead.formName ?? `Form ${key}`).slice(0, 200), questions, lastLeadAt: new Date() })
      .onConflictDoNothing()
      .returning();
    return row ?? (await tx.select().from(metaForms).where(eq(metaForms.formId, key)))[0];
  }
  // One entry per question (Meta's file writes "which_machine?" where the API says "Which machine?").
  const keys = new Set(existing.questions.map(questionKey));
  const merged = [...existing.questions, ...questions.filter((q) => !keys.has(questionKey(q)) && keys.add(questionKey(q)))].slice(0, 40);
  const [row] = await tx
    .update(metaForms)
    .set({ questions: merged, lastLeadAt: new Date(), ...(lead.formName && existing.name.startsWith("Form ") ? { name: lead.formName.slice(0, 200) } : {}) })
    .where(eq(metaForms.formId, key))
    .returning();
  return row;
}

async function markDone(tx: DB | Tx, metaLeadId: string | null | undefined, via: LeadVia, formId: string | null, leadId: string) {
  if (!metaLeadId) return;
  await tx
    .insert(metaLeads)
    .values({ leadgenId: metaLeadId, via, formId, status: "DONE", leadId, processedAt: new Date() })
    .onConflictDoUpdate({ target: metaLeads.leadgenId, set: { status: "DONE", leadId, error: null, processedAt: new Date() } });
}

async function cameAgain(tx: DB | Tx, existing: { id: string; leadNo: string }, lead: IncomingLead, via: LeadVia, formKey: string | null): Promise<LeadResult> {
  const day = formatDate(todayInIndia(lead.createdAt ?? new Date()));
  await tx.insert(leadEvents).values({ leadId: existing.id, type: "AGAIN", message: `Came again from Meta ad${lead.formName ? ` (${lead.formName})` : ""} on ${day}`, createdBy: "Meta ad" });
  // To the top of its column (the board is newest change first).
  await tx.update(leads).set({ updatedAt: new Date() }).where(eq(leads.id, existing.id));
  await markDone(tx, lead.metaLeadId, via, formKey, existing.id);
  return { status: "again", leadId: existing.id, leadNo: existing.leadNo };
}

/**
 * The one function that makes an enquiry from a lead.
 * - The same Meta lead id never makes two enquiries.
 * - A mobile with an open enquiry: no new card; "Came again" in its history, and it moves to the top.
 * - A customer's mobile: a new enquiry, linked (Existing customer).
 * - Firm from the form's setting; an unknown form goes to `fallbackFirmId` (a file imported for the
 *   firm on screen) or Main Branch with "Needs a firm".
 * - Turn by turn among the firm's salespeople when the form has it switched on; otherwise unassigned.
 */
export async function enquiryFromLead(db: DB | Tx, lead: IncomingLead, via: LeadVia, opts: { fallbackFirmId?: string | null } = {}): Promise<LeadResult> {
  return db.transaction(async (tx) => {
    const metaId = lead.metaLeadId || null;
    if (metaId) {
      await tx.execute(sql`select pg_advisory_xact_lock(4242399, hashtext(${metaId}))`);
      const [done] = await tx.select({ id: leads.id, leadNo: leads.leadNo }).from(leads).where(eq(leads.metaLeadId, metaId));
      if (done) {
        await markDone(tx, metaId, via, lead.formId ?? null, done.id);
        return { status: "already", leadId: done.id, leadNo: done.leadNo };
      }
      const [seen] = await tx.select().from(metaLeads).where(and(eq(metaLeads.leadgenId, metaId), eq(metaLeads.status, "DONE"), isNotNull(metaLeads.leadId)));
      if (seen?.leadId) return { status: "already", leadId: seen.leadId };
    }
    const form = await seeForm(tx, lead);
    const formKey = form?.formId ?? null;
    const firm = form?.firmId ? (await tx.select().from(firms).where(eq(firms.id, form.firmId)))[0] : opts.fallbackFirmId ? (await tx.select().from(firms).where(eq(firms.id, opts.fallbackFirmId)))[0] : await mainBranch(tx);
    if (!firm) throw new UserFacingError("The firm for this form could not be found.");
    const needsFirm = !form?.firmId && !opts.fallbackFirmId;
    const mapped = applyMapping(lead, form?.mapping ?? {});
    const { mobile, valid } = cleanIndianMobile(lead.phone);
    if (!mobile) throw new UserFacingError("Missing phone.");
    if (valid) {
      const open = await openEnquiryForMobile(tx, mobile);
      if (open) return cameAgain(tx, open, lead, via, formKey);
    }
    let assignedTo: string | null = null;
    if (form?.turnByTurn && form.firmId) {
      const people = await salespeopleFor(tx, form.firmId);
      if (people.length) {
        assignedTo = people[form.nextTurn % people.length].teamMemberId;
        await tx.update(metaForms).set({ nextTurn: (form.nextTurn + 1) % people.length }).where(eq(metaForms.formId, form.formId));
      }
    }
    try {
      const made = await createEnquiry(tx, {
        firmId: firm.id,
        name: lead.name || "Meta lead",
        mobile,
        village: mapped.village,
        taluka: mapped.taluka,
        district: mapped.district,
        interestedText: mapped.interestedText,
        notes: mapped.notes,
        source: "Meta ad",
        assignedTo,
        allowBadMobile: true,
        meta: { leadId: metaId, formId: formKey, formName: lead.formName ?? form?.name ?? null, campaign: lead.campaign ?? null, ad: lead.ad ?? null, createdAt: lead.createdAt ?? null, needsFirm },
        by: { name: "Meta ad" },
      });
      await markDone(tx, metaId, via, formKey, made.id);
      return { status: "created", leadId: made.id, leadNo: made.leadNo };
    } catch (e) {
      // Two leads for one mobile at the same moment: the second joins the first.
      if (e instanceof DuplicateEnquiryError) return cameAgain(tx, { id: e.existing.id, leadNo: e.existing.leadNo }, lead, via, formKey);
      throw e;
    }
  });
}

// ---- Way 1: the webhook (Waiting, then fetched) ----------------------------------------------------

export interface GraphApi {
  fetchLead: (id: string) => Promise<GraphLead>;
  fetchFormName: (formId: string) => Promise<string | null>;
  fetchFormLeads: (formId: string, since: Date) => Promise<GraphLead[]>;
}

/** Saves the lead ids straight away as "Waiting" (before answering Meta). */
export async function saveWaiting(db: DB | Tx, items: { leadgenId: string; formId: string | null }[], via: LeadVia = "webhook") {
  if (!items.length) return 0;
  const rows = await db.insert(metaLeads).values(items.map((i) => ({ leadgenId: i.leadgenId, formId: i.formId, via, status: "WAITING" }))).onConflictDoNothing().returning({ id: metaLeads.leadgenId });
  return rows.length;
}

/** Fetches one waiting lead from Meta and makes its enquiry. On failure it stays Waiting, with the plain reason. */
export async function processWaiting(db: DB, leadgenId: string, api: GraphApi): Promise<{ ok: true; result: LeadResult } | { ok: false; error: string }> {
  const [row] = await db.select().from(metaLeads).where(eq(metaLeads.leadgenId, leadgenId));
  if (!row) return { ok: false, error: "This lead is not known." };
  if (row.status === "DONE" && row.leadId) return { ok: true, result: { status: "already", leadId: row.leadId } };
  await db.update(metaLeads).set({ attempts: sql`${metaLeads.attempts} + 1` }).where(eq(metaLeads.leadgenId, leadgenId));
  try {
    const g = await api.fetchLead(leadgenId);
    const formId = g.form_id ? String(g.form_id) : row.formId;
    const [form] = formId ? await db.select().from(metaForms).where(eq(metaForms.formId, formId)) : [];
    const formName = form && !form.name.startsWith("Form ") ? form.name : formId ? await api.fetchFormName(formId) : null;
    const result = await enquiryFromLead(db, { ...leadFromGraph(g, formName), metaLeadId: leadgenId, formId }, row.via as LeadVia);
    return { ok: true, result };
  } catch (e) {
    const error = e instanceof Error && e.message ? e.message.slice(0, 300) : "Something went wrong.";
    await db.update(metaLeads).set({ status: "WAITING", error }).where(eq(metaLeads.leadgenId, leadgenId));
    return { ok: false, error };
  }
}

/** Tries every Waiting lead again (the daily cron and "Try again"). */
export async function retryWaiting(db: DB, api: GraphApi, limit = 100) {
  const rows = await db.select({ id: metaLeads.leadgenId }).from(metaLeads).where(eq(metaLeads.status, "WAITING")).orderBy(asc(metaLeads.receivedAt)).limit(limit);
  let done = 0;
  for (const r of rows) if ((await processWaiting(db, r.id, api)).ok) done++;
  return { tried: rows.length, done };
}

/** Safety net: each mapped Meta form's leads from the last 3 days; any that are missing are added. */
export async function catchUp(db: DB, api: GraphApi, now = new Date()) {
  const forms = await db.select().from(metaForms).where(and(isNotNull(metaForms.firmId), sql`${metaForms.formId} ~ '^[0-9]+$'`));
  const since = new Date(now.getTime() - 3 * 86_400_000);
  let added = 0;
  let checked = 0;
  const problems: string[] = [];
  for (const f of forms) {
    let list: GraphLead[];
    try {
      list = await api.fetchFormLeads(f.formId, since);
    } catch (e) {
      problems.push(`${f.name}: ${e instanceof Error ? e.message : "could not be read"}`);
      continue;
    }
    const ids = list.map((g) => String(g.id)).filter(Boolean);
    const known = ids.length ? new Set((await db.select({ id: metaLeads.leadgenId }).from(metaLeads).where(and(inArray(metaLeads.leadgenId, ids), eq(metaLeads.status, "DONE")))).map((r) => r.id)) : new Set<string>();
    for (const g of list) {
      checked++;
      if (known.has(String(g.id))) continue;
      try {
        const r = await enquiryFromLead(db, { ...leadFromGraph(g, f.name), formId: f.formId }, "catchup");
        if (r.status === "created") added++;
      } catch (e) {
        problems.push(`Lead ${g.id}: ${e instanceof Error ? e.message : "could not be added"}`);
      }
    }
  }
  return { forms: forms.length, checked, added, problems };
}

// ---- Settings: forms --------------------------------------------------------------------------------

export async function saveMetaForm(db: DB, formId: string, v: { firmId: string | null; turnByTurn: boolean; mapping: Record<string, string> }) {
  const [f] = await db.select().from(metaForms).where(eq(metaForms.formId, formId));
  if (!f) throw new UserFacingError("This form could not be found. Please refresh the page.");
  if (v.firmId && !(await db.select({ id: firms.id }).from(firms).where(eq(firms.id, v.firmId))).length) throw new UserFacingError("Please choose the firm.");
  const allowed = new Set(f.questions.map(questionKey));
  const mapping = Object.fromEntries(Object.entries(v.mapping).filter(([k, t]) => allowed.has(k) && ["village", "taluka", "district", "interested", "notes"].includes(t)));
  await db.update(metaForms).set({ firmId: v.firmId, turnByTurn: v.turnByTurn && !!v.firmId, mapping, nextTurn: v.firmId === f.firmId ? f.nextTurn : 0 }).where(eq(metaForms.formId, formId));
  // Leads that were waiting for this form's firm move to it (only the ones still marked "Needs a firm").
  if (v.firmId) await db.update(leads).set({ firmId: v.firmId, needsFirm: false }).where(and(eq(leads.metaFormId, formId), eq(leads.needsFirm, true), sql`${leads.assignedTo} is null`));
}

// ---- Way 2: keys for connector tools ----------------------------------------------------------------

export const hashKey = (key: string) => createHash("sha256").update(key, "utf8").digest("hex");
/** Calls per minute allowed for one key. */
export const KEY_CALLS_PER_MINUTE = 60;

/** Makes a key. The key itself is returned once and only its hash is stored. */
export async function makeLeadKey(db: DB, name: string) {
  const n = name.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!n) throw new UserFacingError("Please give the key a name, e.g. Pabbly.");
  const key = `vak_${randomBytes(24).toString("base64url")}`;
  const [row] = await db.insert(leadSourceKeys).values({ name: n, keyHash: hashKey(key), hint: key.slice(0, 8) }).returning({ id: leadSourceKeys.id });
  return { id: row.id, key };
}

export async function setLeadKeyActive(db: DB, id: string, isActive: boolean) {
  const r = await db.update(leadSourceKeys).set({ isActive }).where(eq(leadSourceKeys.id, id)).returning({ id: leadSourceKeys.id });
  if (!r.length) throw new UserFacingError("This key could not be found. Please refresh the page.");
}

/** Checks a key and counts the call (at most KEY_CALLS_PER_MINUTE a minute). */
export async function checkLeadKey(db: DB, key: string | null): Promise<{ ok: true; id: string } | { ok: false; status: 401 | 429; error: string }> {
  if (!key || key.length > 100) return { ok: false, status: 401, error: "Missing or wrong key." };
  const r = await db.execute<{ id: string; is_active: boolean; window_count: number }>(sql`
    update ${leadSourceKeys} set
      window_count = case when window_start > now() - interval '1 minute' then window_count + 1 else 1 end,
      window_start = case when window_start > now() - interval '1 minute' then window_start else now() end,
      last_used_at = now()
    where key_hash = ${hashKey(key)} and is_active
    returning id, is_active, window_count`);
  const row = r.rows[0];
  if (!row) return { ok: false, status: 401, error: "Missing or wrong key, or the key is switched off." };
  if (Number(row.window_count) > KEY_CALLS_PER_MINUTE) return { ok: false, status: 429, error: "Too many calls this minute. Please slow down." };
  return { ok: true, id: row.id };
}
