"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { addEnquiryNote, assignEnquiry, changeEnquiryFirm, createEnquiry, doneFollowUp, DuplicateEnquiryError, markWonWithSale, moveEnquiry, planFollowUp, setEnquiryPriority, takeEnquiry, updateEnquiry } from "@/db/enquiry-writer";
import { UserFacingError } from "@/db/quote-writer";
import { createRetailCustomer, customerByMobile } from "@/db/sale-writer";
import { crmActivities, leadProducts, leads, sales } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { allow } from "@/lib/auth/guard";
import { actingFirm, assertFirmAccess } from "@/lib/firm-context";
import { mayOpenEnquiry } from "@/lib/enquiries-data";

type Result<T> = { ok: true; data: T } | { ok: false; message: string; duplicate?: { id: string; leadNo: string; name: string } };

function fail(e: unknown): { ok: false; message: string; duplicate?: { id: string; leadNo: string; name: string } } {
  if (e instanceof DuplicateEnquiryError) return { ok: false, message: e.message, duplicate: e.existing };
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error("enquiry", e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was saved twice. Press Retry to try again." };
}

const id = z.string().uuid();
const key = z.string().min(8).max(80);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish();

/** The signed-in person may act on this enquiry (in their scope), with this permission. */
async function gate(perm: "crm.edit" | "crm.assign", enquiryId: string) {
  const g = await allow(perm);
  if (!g.ok) return g;
  const eid = id.safeParse(enquiryId);
  if (!eid.success || !(await mayOpenEnquiry(g.me, eid.data))) return { ok: false as const, message: "This enquiry could not be found, or it isn't one of yours." };
  return { ...g, id: eid.data };
}

const by = (me: { name: string; teamMemberId: string }) => ({ name: me.name, teamMemberId: me.teamMemberId });

const enquirySchema = z.object({
  name: z.string().max(120),
  mobile: z.string().max(20),
  village: z.string().max(80).nullish(),
  taluka: z.string().max(80).nullish(),
  district: z.string().max(80).nullish(),
  productIds: z.array(id).max(20).optional(),
  interestedText: z.string().max(300).nullish(),
  source: z.string().max(60),
  assignedTo: id.nullish(),
  nextFollowUp: date,
  notes: z.string().max(2000).nullish(),
  stageId: id.nullish(),
  requestKey: key,
});
export type EnquiryFormInput = z.input<typeof enquirySchema>;

/** Add an enquiry for the firm on screen. A salesperson's own enquiry is assigned to them. */
export async function createEnquiryAction(input: EnquiryFormInput): Promise<Result<{ id: string; leadNo: string; repeat?: boolean }>> {
  const g = await allow("crm.edit");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const v = enquirySchema.parse(input);
    const firm = await actingFirm();
    // Only people who may assign choose who; everyone else's enquiry is theirs.
    const assignedTo = can(g.me, "crm.assign") ? (v.assignedTo ?? null) : g.me.teamMemberId;
    const r = await createEnquiry(db, { ...v, firmId: firm.id, assignedTo, by: by(g.me) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, leadNo: r.leadNo, repeat: r.repeat } };
  } catch (e) {
    return fail(e);
  }
}

export async function updateEnquiryAction(enquiryId: string, input: Omit<EnquiryFormInput, "requestKey" | "source" | "assignedTo" | "nextFollowUp" | "stageId">): Promise<Result<{ id: string }>> {
  const g = await gate("crm.edit", enquiryId);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const v = enquirySchema.omit({ requestKey: true, source: true, assignedTo: true, nextFollowUp: true, stageId: true }).parse(input);
    const [l] = await db.select({ firmId: leads.firmId }).from(leads).where(eq(leads.id, g.id));
    await updateEnquiry(db, g.id, { ...v, firmId: l.firmId! }, { by: by(g.me) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: g.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function moveEnquiryAction(enquiryId: string, stageId: string, lost: { reasonId?: string | null; note?: string | null } | null, requestKey: string): Promise<Result<{ changed: boolean; toType: string }>> {
  const g = await gate("crm.edit", enquiryId);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const r = await moveEnquiry(db, g.id, id.parse(stageId), { lostReasonId: lost?.reasonId ? id.parse(lost.reasonId) : null, lostNote: z.string().max(500).nullish().parse(lost?.note), by: by(g.me), requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { changed: r.changed, toType: r.toType } };
  } catch (e) {
    return fail(e);
  }
}

export async function assignEnquiryAction(enquiryId: string, teamMemberId: string | null): Promise<Result<{ changed: boolean }>> {
  const g = await gate("crm.assign", enquiryId);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const r = await assignEnquiry(db, g.id, teamMemberId ? id.parse(teamMemberId) : null, { by: by(g.me) });
    revalidatePath("/", "layout");
    return { ok: true, data: { changed: r.changed } };
  } catch (e) {
    return fail(e);
  }
}

/** A salesperson takes an unassigned enquiry of their firm. */
export async function takeEnquiryAction(enquiryId: string): Promise<Result<{ id: string }>> {
  const g = await gate("crm.edit", enquiryId);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await takeEnquiry(db, g.id, by(g.me));
    revalidatePath("/", "layout");
    return { ok: true, data: { id: g.id } };
  } catch (e) {
    return fail(e);
  }
}

const followUp = z.object({
  type: z.enum(["CALL", "VISIT_FARM", "DEMO", "SHOWROOM"], { message: "Please choose the type of follow-up." }),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Please choose the date."),
  time: z.string().max(8).nullish(),
  assignedTo: id.nullish(),
  note: z.string().max(500).nullish(),
});

/** Plans a follow-up (Call, Visit to farm, Demo, Showroom visit). Someone else only with crm.assign. */
export async function planFollowUpAction(enquiryId: string, f: z.input<typeof followUp>, requestKey: string): Promise<Result<{ id: string }>> {
  const g = await gate("crm.edit", enquiryId);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const v = followUp.parse(f);
    const assignedTo = can(g.me, "crm.assign") ? v.assignedTo : undefined;
    const r = await planFollowUp(db, g.id, { ...v, assignedTo }, { by: by(g.me), requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id } };
  } catch (e) {
    return fail(e);
  }
}

/** Marks a follow-up done: Answered, No answer or Call later, and a note. */
export async function doneFollowUpAction(activityId: string, r: { result: string; note?: string | null }, requestKey: string): Promise<Result<{ id: string; leadId: string }>> {
  const aid = id.safeParse(activityId);
  const [a] = aid.success ? await db.select({ leadId: crmActivities.leadId }).from(crmActivities).where(eq(crmActivities.id, aid.data)) : [];
  const g = await gate("crm.edit", a?.leadId ?? "");
  if (!g.ok) return { ok: false, message: g.message.replace("enquiry", "follow-up") };
  try {
    const v = z.object({ result: z.enum(["Answered", "No answer", "Call later"], { message: "Please choose how it went." }), note: z.string().max(500).nullish() }).parse(r);
    const done = await doneFollowUp(db, aid.data!, v, { by: by(g.me), requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: done };
  } catch (e) {
    return fail(e);
  }
}

/** Priority stars, 0 to 3. */
export async function setEnquiryPriorityAction(enquiryId: string, priority: number): Promise<Result<{ id: string }>> {
  const g = await gate("crm.edit", enquiryId);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await setEnquiryPriority(db, g.id, z.number().int().min(0).max(3).parse(priority), { by: by(g.me) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: g.id } };
  } catch (e) {
    return fail(e);
  }
}

/** Moves the enquiry to another firm (Branch manager for their firms, Owner for any). */
export async function changeEnquiryFirmAction(enquiryId: string, firmId: string): Promise<Result<{ id: string }>> {
  const g = await gate("crm.assign", enquiryId);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const fid = id.parse(firmId);
    await assertFirmAccess(fid, "that firm");
    await changeEnquiryFirm(db, g.id, fid, { by: by(g.me) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: g.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function addEnquiryNoteAction(enquiryId: string, note: string, requestKey: string): Promise<Result<{ id: string }>> {
  const g = await gate("crm.edit", enquiryId);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await addEnquiryNote(db, g.id, z.string().max(1000).parse(note), { by: by(g.me), requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: g.id } };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Won: "Make the sale". Finds the customer by mobile, or adds them (the normal duplicate check),
 * and answers with the Save and deliver address, filled in with the customer and product.
 */
export async function makeSaleFromEnquiryAction(enquiryId: string): Promise<Result<{ href: string }>> {
  const s = await allow("sales.create");
  if (!s.ok) return { ok: false, message: s.message };
  const g = await gate("crm.edit", enquiryId);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const [l] = await db.select().from(leads).where(eq(leads.id, g.id));
    if (l.saleId) throw new UserFacingError("This enquiry already has a sale.");
    if (!l.mobile || l.checkNumber) throw new UserFacingError("Please correct the mobile number first (it is needed for the customer).");
    await assertFirmAccess(l.firmId!, "this enquiry");
    const cust = (await customerByMobile(db, l.mobile)) ?? (await createRetailCustomer(db, { name: l.contactName, mobile: l.mobile, village: l.village, taluka: l.taluka, district: l.district, type: "FARMER" }));
    if (!l.customerId) await db.update(leads).set({ customerId: cust.id }).where(eq(leads.id, l.id));
    const [p] = await db.select({ itemId: leadProducts.itemId }).from(leadProducts).where(eq(leadProducts.leadId, l.id)).limit(1);
    const q = new URLSearchParams({ customer: cust.id, enquiry: l.id, ...(p ? { product: p.itemId } : {}) });
    return { ok: true, data: { href: `/sales/new?${q}` } };
  } catch (e) {
    return fail(e);
  }
}

/** After a sale for a customer with an open enquiry: "Mark the enquiry for <name> as Won?" (yes). */
export async function markEnquiryWonForSaleAction(enquiryId: string, saleId: string): Promise<Result<{ id: string }>> {
  const g = await gate("crm.edit", enquiryId);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const sid = id.parse(saleId);
    const [s] = await db.select({ firmId: sales.firmId }).from(sales).where(eq(sales.id, sid));
    if (!s) throw new UserFacingError("That sale could not be found.");
    await assertFirmAccess(s.firmId, "this sale");
    await markWonWithSale(db, g.id, sid, by(g.me));
    revalidatePath("/", "layout");
    return { ok: true, data: { id: g.id } };
  } catch (e) {
    return fail(e);
  }
}
