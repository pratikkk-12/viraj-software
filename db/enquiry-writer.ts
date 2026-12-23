/**
 * The Enquiries board (dealers): enquiries from walk-ins, calls, references, melas and Meta ads,
 * from first contact until Won (with the sale) or Lost (with a reason). Kept free of Next.js
 * imports so scripts, routes and tests can use it.
 *
 * Rules enforced here:
 * - One open enquiry per mobile: a second one is refused with a link to the first.
 * - A mobile that belongs to a customer links the enquiry to them ("Existing customer").
 * - Lost needs a reason ("Other" needs a note). Won with "Make the sale" links the bill.
 * - Every change goes into the enquiry's history (who, when, what). Saves carry a request key.
 */
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { actorName, reportActivity } from "../lib/auth/actor";
import { cleanIndianMobile, DEALER_LOST_REASONS, DEALER_SOURCES, DEALER_STAGES, LOST_REASON_NEEDS_NOTE, type CallOutcome } from "../lib/enquiries";
import { formatDate } from "../lib/format";
import { financialYear, formatQuoteNo } from "../lib/pricing";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { moveLead, nextLeadSeq, stagesInOrder } from "./lead-writer";
import { once } from "./request-key";
import { UserFacingError } from "./quote-writer";
import { appUsers, crmLostReasons, crmSources, crmStages, customers, firms, invItems, leadEvents, leadProducts, leads, rolePermissions, sales, settings, userFirms, userRoles } from "./schema";

export type By = { name?: string | null; teamMemberId?: string | null };

/** A refusal that points at the enquiry already open for this mobile. */
export class DuplicateEnquiryError extends UserFacingError {
  constructor(
    public existing: { id: string; leadNo: string; name: string },
    mobile: string,
  ) {
    super(`${existing.name} (${mobile}) already has an open enquiry, ${existing.leadNo}. Open it instead of adding a new one.`);
  }
}

/** Fills the dealer's stages, sources and lost reasons when they are empty. Safe to run again. */
export async function ensureDealerCrmDefaults(db: DB | Tx) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(4242001)`);
    const count = async (t: string) => Number((await tx.execute<{ n: string }>(sql`select count(*) as n from ${sql.identifier(t)}`)).rows[0].n);
    if (!(await count("crm_stages"))) await tx.insert(crmStages).values(DEALER_STAGES.map((s, i) => ({ ...s, sortOrder: i + 1 })));
    if (!(await count("crm_sources"))) await tx.insert(crmSources).values(DEALER_SOURCES.map((name, i) => ({ name, sortOrder: i + 1 })));
    if (!(await count("crm_lost_reasons"))) await tx.insert(crmLostReasons).values(DEALER_LOST_REASONS.map((name, i) => ({ name, sortOrder: i + 1 })));
  });
}

async function event(tx: DB | Tx, leadId: string, type: string, message: string, by?: By, at?: Date) {
  const who = by?.name ?? (await actorName());
  await tx.insert(leadEvents).values({ leadId, type, message, createdBy: who, ...(at ? { createdAt: at } : {}) });
  await reportActivity(tx, { area: "CRM", action: type.toLowerCase().replace(/_/g, " "), summary: message, entityType: "lead", entityId: leadId });
}

/** The open enquiry (any firm) for this mobile, if there is one. */
export async function openEnquiryForMobile(db: DB | Tx, mobile: string) {
  const m = cleanIndianMobile(mobile).mobile;
  if (!m) return null;
  const [r] = await db
    .select({ id: leads.id, leadNo: leads.leadNo, name: leads.contactName, firmId: leads.firmId, stageId: leads.stageId })
    .from(leads)
    .innerJoin(crmStages, eq(crmStages.id, leads.stageId))
    .where(and(eq(leads.mobile, m), eq(crmStages.type, "OPEN"), isNull(leads.deletedAt)))
    .orderBy(asc(leads.createdAt))
    .limit(1);
  return r ?? null;
}

/** People an enquiry of this firm can be assigned to: salespeople and branch managers of the firm. */
export async function assignableFor(db: DB | Tx, firmId: string) {
  const rows = await db.execute<{ team_member_id: string; name: string }>(sql`
    select distinct u.team_member_id, u.full_name as name from ${appUsers} u
    join ${userRoles} ur on ur.user_id = u.id join ${rolePermissions} rp on rp.role_id = ur.role_id and rp.permission = 'sales.create'
    where u.deactivated_at is null and u.can_sign_in
      and (u.all_firms or exists (select 1 from ${userFirms} uf where uf.user_id = u.id and uf.firm_id = ${firmId}))
    order by u.full_name`);
  return rows.rows.map((r) => ({ teamMemberId: r.team_member_id, name: r.name }));
}

export interface EnquiryInput {
  firmId: string;
  name: string;
  mobile: string;
  village?: string | null;
  taluka?: string | null;
  district?: string | null;
  productIds?: string[];
  interestedText?: string | null;
  /** A source name ("Walk-in", "Meta ad") or id. */
  source: string;
  assignedTo?: string | null;
  nextFollowUp?: string | null;
  notes?: string | null;
  /** Meta ad leads only. */
  meta?: { leadId?: string | null; formId?: string | null; formName?: string | null; campaign?: string | null; ad?: string | null; createdAt?: Date | null; needsFirm?: boolean } | null;
  /** A Meta lead may keep a number that doesn't look like a mobile ("Check number"). */
  allowBadMobile?: boolean;
  by?: By;
  requestKey?: string | null;
  at?: Date;
  /** Demo data only (scripts/demo-viraj-enquiries.ts): the salespeople get their sign-in after the load. */
  demoLoad?: boolean;
}

const clean = (v: string | null | undefined, max = 200) => {
  const t = (v ?? "").trim().replace(/\s+/g, " ");
  return t ? t.slice(0, max) : null;
};

/** Adds an enquiry. Refused when the mobile already has an open enquiry. */
export async function createEnquiry(db: DB | Tx, input: EnquiryInput) {
  return db.transaction(async (tx) =>
    once(tx, input.requestKey, "enquiry-create", async () => {
      const name = clean(input.name, 120);
      if (!name) throw new UserFacingError("Please enter the name.");
      const { mobile, valid } = cleanIndianMobile(input.mobile);
      if (!mobile) throw new UserFacingError("Please enter the mobile number.");
      if (!valid && !input.allowBadMobile) throw new UserFacingError("The mobile number should have 10 digits, starting with 6, 7, 8 or 9.");
      const [firm] = await tx.select().from(firms).where(eq(firms.id, input.firmId));
      if (!firm) throw new UserFacingError("Please choose the firm.");
      // One open enquiry per mobile (the advisory lock makes two saves at once wait for each other).
      await tx.execute(sql`select pg_advisory_xact_lock(4242311, ${Number.parseInt(mobile.slice(-9) || "0", 10)})`);
      const dup = await openEnquiryForMobile(tx, mobile);
      if (dup) throw new DuplicateEnquiryError({ id: dup.id, leadNo: dup.leadNo, name: dup.name }, mobile);
      const sources = await tx.select().from(crmSources);
      const source = sources.find((s) => s.id === input.source || s.name.toLowerCase() === input.source.toLowerCase());
      if (!source) throw new UserFacingError("Please choose where the enquiry came from.");
      const stages = await stagesInOrder(tx);
      const first = stages.find((s) => s.type === "OPEN");
      if (!first) throw new UserFacingError("Please add an open stage in Settings > Enquiries first.");
      const productIds = [...new Set(input.productIds ?? [])];
      if (productIds.length) {
        const found = await tx.select({ id: invItems.id }).from(invItems).where(inArray(invItems.id, productIds));
        if (found.length !== productIds.length) throw new UserFacingError("One of the products could not be found. Please refresh the page.");
      }
      if (input.assignedTo && !input.demoLoad) {
        const ok = (await assignableFor(tx, firm.id)).some((a) => a.teamMemberId === input.assignedTo);
        if (!ok) throw new UserFacingError(`That person doesn't sell for ${firm.shortName}.`);
      }
      const follow = input.nextFollowUp || null;
      if (follow && !/^\d{4}-\d{2}-\d{2}$/.test(follow)) throw new UserFacingError("The follow-up date doesn't look right.");
      const [cust] = await tx.select({ id: customers.id, name: customers.companyName }).from(customers).where(and(eq(customers.mobile, mobile), isNull(customers.deletedAt))).limit(1);
      const at = input.at ?? new Date();
      const [set] = await tx.select({ prefix: settings.leadPrefix }).from(settings).where(eq(settings.id, 1));
      const fy = financialYear(new Date(`${todayInIndia(at)}T00:00:00`));
      const seq = await nextLeadSeq(tx, fy);
      const leadNo = formatQuoteNo(set?.prefix ?? "EN", fy, seq);
      const interested = clean(input.interestedText, 300);
      const [row] = await tx
        .insert(leads)
        .values({
          leadNo,
          fy,
          seq,
          title: [name, interested].filter(Boolean).join(" · ").slice(0, 200),
          companyName: name,
          contactName: name,
          phone: mobile,
          mobile,
          city: clean(input.village, 80),
          village: clean(input.village, 80),
          taluka: clean(input.taluka, 80),
          district: clean(input.district, 80),
          interestedText: interested,
          firmId: firm.id,
          customerId: cust?.id ?? null,
          sourceId: source.id,
          stageId: first.id,
          assignedTo: input.assignedTo || null,
          nextFollowUp: follow,
          notes: clean(input.notes, 2000),
          checkNumber: !valid,
          needsFirm: !!input.meta?.needsFirm,
          metaLeadId: input.meta?.leadId ?? null,
          metaFormId: input.meta?.formId ?? null,
          metaFormName: input.meta?.formName ?? null,
          metaCampaign: input.meta?.campaign ?? null,
          metaAd: input.meta?.ad ?? null,
          metaCreatedAt: input.meta?.createdAt ?? null,
          stageChangedAt: at,
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      if (productIds.length) await tx.insert(leadProducts).values(productIds.map((itemId) => ({ leadId: row.id, itemId })));
      await event(tx, row.id, "CREATED", input.meta ? `New enquiry from ${source.name}${input.meta.formName ? ` (${input.meta.formName})` : ""}` : `New enquiry (${source.name}) for ${firm.shortName}`, input.by, at);
      if (cust) await event(tx, row.id, "LINKED", `Existing customer: ${cust.name}`, input.by, at);
      return { id: row.id, leadNo, customerId: cust?.id ?? null };
    }),
  );
}

async function lockEnquiry(tx: Tx, id: string) {
  const [l] = await tx.select().from(leads).where(eq(leads.id, id)).for("update");
  if (!l || l.deletedAt) throw new UserFacingError("This enquiry could not be found.");
  return l;
}

/** Moves to another stage. Lost needs a reason ("Other" needs a note). */
export async function moveEnquiry(db: DB | Tx, id: string, toStageId: string, opts: { lostReasonId?: string | null; lostNote?: string | null; by?: By; requestKey?: string | null } = {}) {
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "enquiry-move", async () => {
      const [to] = await tx.select().from(crmStages).where(eq(crmStages.id, toStageId));
      if (to?.type === "LOST" && opts.lostReasonId) {
        const [r] = await tx.select().from(crmLostReasons).where(eq(crmLostReasons.id, opts.lostReasonId));
        if (r?.name === LOST_REASON_NEEDS_NOTE && !clean(opts.lostNote)) throw new UserFacingError("Please write a short note for “Other”.");
      }
      const r = await moveLead(tx, id, toStageId, { lostReasonId: opts.lostReasonId, lostNote: opts.lostNote });
      if (r.changed) await tx.update(leads).set({ updatedAt: new Date() }).where(eq(leads.id, id));
      return { id, changed: r.changed, toType: r.toType, toName: r.toName };
    }),
  );
}

/** Assigns to a salesperson of the enquiry's firm, or unassigns (null). */
export async function assignEnquiry(db: DB | Tx, id: string, teamMemberId: string | null, opts: { by?: By } = {}) {
  return db.transaction(async (tx) => {
    const l = await lockEnquiry(tx, id);
    if (l.assignedTo === teamMemberId) return { id, changed: false };
    let who = "nobody";
    if (teamMemberId) {
      const a = (await assignableFor(tx, l.firmId!)).find((x) => x.teamMemberId === teamMemberId);
      if (!a) throw new UserFacingError("That person doesn't sell for this enquiry's firm.");
      who = a.name;
    }
    await tx.update(leads).set({ assignedTo: teamMemberId, updatedAt: new Date() }).where(eq(leads.id, id));
    await event(tx, id, "ASSIGNED", teamMemberId ? `Assigned to ${who}` : "Unassigned", opts.by);
    return { id, changed: true };
  });
}

/** After a call: Answered, No answer or Call later, an optional note, and the next follow-up date. */
export async function logCall(db: DB | Tx, id: string, c: { outcome: CallOutcome; note?: string | null; nextFollowUp?: string | null }, opts: { by?: By; requestKey?: string | null } = {}) {
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "enquiry-call", async () => {
      await lockEnquiry(tx, id);
      if (!["Answered", "No answer", "Call later"].includes(c.outcome)) throw new UserFacingError("Please choose how the call went.");
      const next = c.nextFollowUp || null;
      if (next && !/^\d{4}-\d{2}-\d{2}$/.test(next)) throw new UserFacingError("The follow-up date doesn't look right.");
      await tx.update(leads).set({ nextFollowUp: next, updatedAt: new Date() }).where(eq(leads.id, id));
      const note = clean(c.note, 500);
      await event(tx, id, "CALL", `Call: ${c.outcome}${note ? `. ${note}` : ""}${next ? `. Next follow-up ${formatDate(next)}` : ""}`, opts.by);
      return { id };
    }),
  );
}

export async function setFollowUp(db: DB | Tx, id: string, date: string | null, opts: { by?: By } = {}) {
  return db.transaction(async (tx) => {
    const l = await lockEnquiry(tx, id);
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new UserFacingError("The follow-up date doesn't look right.");
    if (l.nextFollowUp === date) return { id };
    await tx.update(leads).set({ nextFollowUp: date, updatedAt: new Date() }).where(eq(leads.id, id));
    await event(tx, id, "FOLLOW_UP", date ? `Next follow-up ${formatDate(date)}` : "Follow-up cleared", opts.by);
    return { id };
  });
}

export async function addEnquiryNote(db: DB | Tx, id: string, note: string, opts: { by?: By } = {}) {
  const t = clean(note, 1000);
  if (!t) throw new UserFacingError("Please write the note.");
  return db.transaction(async (tx) => {
    await lockEnquiry(tx, id);
    await tx.update(leads).set({ updatedAt: new Date() }).where(eq(leads.id, id));
    await event(tx, id, "NOTE", t, opts.by);
    return { id };
  });
}

/** Changes the enquiry's own details (name, mobile, village, products, firm). The mobile rule still applies. */
export async function updateEnquiry(db: DB | Tx, id: string, v: Omit<EnquiryInput, "source" | "meta" | "requestKey"> & { source?: string }, opts: { by?: By } = {}) {
  return db.transaction(async (tx) => {
    const l = await lockEnquiry(tx, id);
    const name = clean(v.name, 120);
    if (!name) throw new UserFacingError("Please enter the name.");
    const { mobile, valid } = cleanIndianMobile(v.mobile);
    if (!valid && !(l.checkNumber && mobile === l.mobile)) throw new UserFacingError("The mobile number should have 10 digits, starting with 6, 7, 8 or 9.");
    if (mobile !== l.mobile) {
      const dup = await openEnquiryForMobile(tx, mobile);
      if (dup && dup.id !== id) throw new DuplicateEnquiryError({ id: dup.id, leadNo: dup.leadNo, name: dup.name }, mobile);
    }
    const [firm] = await tx.select().from(firms).where(eq(firms.id, v.firmId));
    if (!firm) throw new UserFacingError("Please choose the firm.");
    const changes: string[] = [];
    if (name !== l.contactName) changes.push(`name to ${name}`);
    if (mobile !== l.mobile) changes.push(`mobile to ${mobile}`);
    if (firm.id !== l.firmId) changes.push(`firm to ${firm.shortName}`);
    const [cust] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.mobile, mobile), isNull(customers.deletedAt))).limit(1);
    const interested = clean(v.interestedText, 300);
    await tx
      .update(leads)
      .set({
        contactName: name,
        companyName: name,
        title: [name, interested].filter(Boolean).join(" · ").slice(0, 200),
        mobile,
        phone: mobile,
        checkNumber: !valid,
        village: clean(v.village, 80),
        city: clean(v.village, 80),
        taluka: clean(v.taluka, 80),
        district: clean(v.district, 80),
        interestedText: interested,
        firmId: firm.id,
        needsFirm: false,
        customerId: cust?.id ?? l.customerId,
        notes: clean(v.notes, 2000),
        updatedAt: new Date(),
      })
      .where(eq(leads.id, id));
    if (v.productIds) {
      await tx.delete(leadProducts).where(eq(leadProducts.leadId, id));
      const ids = [...new Set(v.productIds)];
      if (ids.length) await tx.insert(leadProducts).values(ids.map((itemId) => ({ leadId: id, itemId })));
    }
    await event(tx, id, "EDITED", changes.length ? `Changed ${changes.join(", ")}` : "Details changed", opts.by);
    return { id };
  });
}

/** "Take" an unassigned enquiry of their firm (a salesperson). */
export async function takeEnquiry(db: DB | Tx, id: string, by: Required<Pick<By, "teamMemberId">> & By) {
  return db.transaction(async (tx) => {
    const l = await lockEnquiry(tx, id);
    if (l.assignedTo) throw new UserFacingError(l.assignedTo === by.teamMemberId ? "This enquiry is already yours." : "Someone else has already taken this enquiry.");
    await tx.update(leads).set({ assignedTo: by.teamMemberId, updatedAt: new Date() }).where(eq(leads.id, id));
    await event(tx, id, "ASSIGNED", `Taken by ${by.name ?? "a salesperson"}`, by);
    return { id };
  });
}

/** Won with this sale (from "Make the sale", or "Mark the enquiry as Won?" after a sale). Safe to call twice. */
export async function markWonWithSale(tx: DB | Tx, leadId: string, saleId: string, by?: By) {
  return tx.transaction(async (t) => {
    const l = await lockEnquiry(t, leadId);
    const [sale] = await t.select({ id: sales.id, invoiceNo: sales.invoiceNo, customerId: sales.customerId }).from(sales).where(eq(sales.id, saleId));
    if (!sale) throw new UserFacingError("That sale could not be found.");
    if (l.saleId === saleId) return { id: leadId, changed: false };
    const stages = await stagesInOrder(t);
    const won = stages.find((s) => s.type === "WON");
    if (!won) throw new UserFacingError("There is no Won stage. Please add one in Settings > Enquiries.");
    if (l.stageId !== won.id) await moveLead(t, leadId, won.id, { message: `Won: sold with invoice ${sale.invoiceNo}` });
    await t.update(leads).set({ saleId, customerId: sale.customerId ?? l.customerId, updatedAt: new Date() }).where(eq(leads.id, leadId));
    await event(t, leadId, "SALE", `Linked to bill ${sale.invoiceNo}`, by);
    return { id: leadId, changed: true };
  });
}

/** Open enquiries whose mobile matches this customer (for "Mark the enquiry for <name> as Won?"). */
export async function openEnquiryForCustomer(db: DB | Tx, customerId: string) {
  const [c] = await db.select({ mobile: customers.mobile }).from(customers).where(eq(customers.id, customerId));
  if (!c?.mobile) return null;
  const e = await openEnquiryForMobile(db, c.mobile);
  return e ? { id: e.id, leadNo: e.leadNo, name: e.name } : null;
}

