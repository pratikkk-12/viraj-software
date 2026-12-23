"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { UserFacingError } from "@/db/quote-writer";
import { sales } from "@/db/schema";
import { addSubsidyDocument, addSubsidyNote, createSubsidyCase, linkSubsidyMoney, moveSubsidyCase, startCaseFromBill, unlinkSubsidyMoney, updateSubsidyCase } from "@/db/subsidy-writer";
import { allow } from "@/lib/auth/guard";
import { actingFirm, assertFirmAccess } from "@/lib/firm-context";
import { DOC_TYPES, SUBSIDY_STATUSES } from "@/lib/subsidy";
import { billsForNewCase, mayOpenSubsidyCase, subsidyLinkable } from "@/lib/subsidy-data";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was saved twice. Please try again." };
}

const uuid = z.string().uuid();
const key = z.string().min(8).max(80);
const date = z.string().max(10).nullish();
const paise = z.number().int().min(0).max(1e11).nullish();
const NOT_FOUND = "This subsidy case could not be found, or it isn't one of your firm's.";

/** A case this person may change (subsidy.manage and the case's firm). */
async function manageCase(id: string) {
  const g = await allow("subsidy.manage");
  if (!g.ok) return { error: g.message } as const;
  const c = await mayOpenSubsidyCase(g.me, uuid.parse(id));
  if (!c) return { error: NOT_FOUND } as const;
  return { me: g.me, c } as const;
}

const newSchema = z.object({
  customerId: uuid,
  itemId: uuid,
  scheme: z.string().max(120),
  applicationNo: z.string().max(60).nullish(),
  appliedOn: date,
  approvedPaise: paise,
  note: z.string().max(2000).nullish(),
});

/** A new case from the farmer's application, in the firm on screen. */
export async function createSubsidyCaseAction(v: z.input<typeof newSchema>, requestKey: string): Promise<Result<{ id: string; caseNo: string }>> {
  const g = await allow("subsidy.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = newSchema.parse(v);
    const firm = await actingFirm();
    const r = await createSubsidyCase(db, { ...p, firmId: firm.id }, { by: { name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, caseNo: r.caseNo } };
  } catch (e) {
    return fail(e, "subsidy create");
  }
}

const fromBillSchema = z.object({
  saleId: uuid,
  unitId: uuid,
  scheme: z.string().max(120),
  applicationNo: z.string().max(60).nullish(),
  appliedOn: date,
  status: z.enum(SUBSIDY_STATUSES).optional(),
  approvedOn: date,
  approvedPaise: paise,
  note: z.string().max(2000).nullish(),
});

/** "Start case from an old bill": only a bill of a firm this person may use. The bill is not changed. */
export async function startCaseFromBillAction(v: z.input<typeof fromBillSchema>, requestKey: string): Promise<Result<{ id: string; caseNo: string }>> {
  const g = await allow("subsidy.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = fromBillSchema.parse(v);
    const [s] = await db.select({ firmId: sales.firmId }).from(sales).where(eq(sales.id, p.saleId));
    if (!s) throw new UserFacingError("That bill could not be found.");
    await assertFirmAccess(s.firmId, "this bill");
    const r = await startCaseFromBill(db, p, { by: { name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, caseNo: r.caseNo } };
  } catch (e) {
    return fail(e, "subsidy from bill");
  }
}

/** Bills to start a case from (bill number, serial, farmer or mobile). */
export async function searchBillsForCaseAction(q: string): Promise<Result<Awaited<ReturnType<typeof billsForNewCase>>>> {
  const g = await allow("subsidy.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    return { ok: true, data: await billsForNewCase(z.string().max(60).parse(q ?? "")) };
  } catch (e) {
    return fail(e, "subsidy bills");
  }
}

/** Move the case to a status with its date. Rejected needs a reason. */
export async function moveSubsidyCaseAction(id: string, v: { status: string; date?: string | null; reason?: string | null }, requestKey: string): Promise<Result<{ changed: boolean }>> {
  try {
    const m = await manageCase(id);
    if ("error" in m) return { ok: false, message: m.error! };
    const p = z.object({ status: z.enum(SUBSIDY_STATUSES), date, reason: z.string().max(300).nullish() }).parse(v);
    const r = await moveSubsidyCase(db, m.c.id, p, { by: { name: m.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { changed: r.changed } };
  } catch (e) {
    return fail(e, "subsidy move");
  }
}

const editSchema = z.object({ scheme: z.string().max(120).optional(), applicationNo: z.string().max(60).nullish(), appliedOn: date, approvedPaise: paise, farmerReceivedPaise: paise });

/** Edit details and amounts (logged in the history). */
export async function updateSubsidyCaseAction(id: string, v: z.input<typeof editSchema>): Promise<Result<{ changed: boolean }>> {
  try {
    const m = await manageCase(id);
    if ("error" in m) return { ok: false, message: m.error! };
    const r = await updateSubsidyCase(db, m.c.id, editSchema.parse(v), { by: { name: m.me.name } });
    revalidatePath("/", "layout");
    return { ok: true, data: { changed: r.changed } };
  } catch (e) {
    return fail(e, "subsidy edit");
  }
}

/** What "Link payment" can offer for this case. */
export async function subsidyLinkableAction(id: string): Promise<Result<Awaited<ReturnType<typeof subsidyLinkable>>>> {
  try {
    const m = await manageCase(id);
    if ("error" in m) return { ok: false, message: m.error! };
    return { ok: true, data: await subsidyLinkable(m.c.id) };
  } catch (e) {
    return fail(e, "subsidy linkable");
  }
}

/** Ties an existing receipt, booking amount or refund to the case. Never makes money entries. */
export async function linkSubsidyMoneyAction(id: string, v: { receiptId?: string | null; refundId?: string | null }, requestKey: string): Promise<Result<{ id: number }>> {
  try {
    const m = await manageCase(id);
    if ("error" in m) return { ok: false, message: m.error! };
    const p = z.object({ receiptId: uuid.nullish(), refundId: uuid.nullish() }).parse(v);
    const r = await linkSubsidyMoney(db, m.c.id, p, { by: { name: m.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id } };
  } catch (e) {
    return fail(e, "subsidy link");
  }
}

export async function unlinkSubsidyMoneyAction(id: string, linkId: number): Promise<Result<{ changed: boolean }>> {
  try {
    const m = await manageCase(id);
    if ("error" in m) return { ok: false, message: m.error! };
    const r = await unlinkSubsidyMoney(db, m.c.id, z.number().int().positive().parse(linkId), { by: { name: m.me.name } });
    revalidatePath("/", "layout");
    return { ok: true, data: r };
  } catch (e) {
    return fail(e, "subsidy unlink");
  }
}

/** A document just uploaded (file kind SUBSIDY) goes on the case. */
export async function addSubsidyDocumentAction(id: string, fileId: string, docType: string, requestKey: string): Promise<Result<{ id: number }>> {
  try {
    const m = await manageCase(id);
    if ("error" in m) return { ok: false, message: m.error! };
    const r = await addSubsidyDocument(db, m.c.id, { fileId: uuid.parse(fileId), docType: z.enum(DOC_TYPES).parse(docType) }, { by: { name: m.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id } };
  } catch (e) {
    return fail(e, "subsidy document");
  }
}

export async function addSubsidyNoteAction(id: string, note: string, requestKey: string): Promise<Result<{ id: string }>> {
  try {
    const m = await manageCase(id);
    if ("error" in m) return { ok: false, message: m.error! };
    const r = await addSubsidyNote(db, m.c.id, z.string().max(2000).parse(note), { by: { name: m.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id } };
  } catch (e) {
    return fail(e, "subsidy note");
  }
}

