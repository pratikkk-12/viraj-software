"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { UserFacingError } from "@/db/quote-writer";
import { createVisit, recordVisitResult, saveWorkChoices } from "@/db/service-writer";
import { allow } from "@/lib/auth/guard";
import { actingFirm } from "@/lib/firm-context";
import { visitForUser } from "@/lib/service-access";
import { visitSerialInfo } from "@/lib/service-data";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was saved twice. Please try again." };
}

const uuid = z.string().uuid();
const key = z.string().min(8).max(80);

/** "New visit": what the serial number tells us (customer, product, delivery date, warranty; no prices). */
export async function visitSerialAction(serial: string): Promise<Result<Extract<Awaited<ReturnType<typeof visitSerialInfo>>, { ok: true }>>> {
  const g = await allow("service.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const r = await visitSerialInfo(z.string().trim().min(1, { message: "Please scan or type the serial number." }).max(60).parse(serial));
    return r.ok ? { ok: true, data: r } : { ok: false, message: r.message };
  } catch (e) {
    return fail(e, "visit serial");
  }
}

const visitSchema = z.object({
  serialNo: z.string().max(60).nullish(),
  customerId: uuid.nullish(),
  visitType: z.string().max(30),
  complaint: z.string().max(500),
  employeeId: uuid,
  plannedDate: z.string().max(10),
});

/** New service visit in the firm on screen (service.manage). Saved once per request key. */
export async function createVisitAction(v: z.input<typeof visitSchema>, requestKey: string): Promise<Result<{ id: string; visitNo: string; repeat?: boolean }>> {
  const g = await allow("service.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = visitSchema.parse(v);
    const firm = await actingFirm();
    const r = await createVisit(db, { ...p, firmId: firm.id }, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, visitNo: r.visitNo, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "service visit");
  }
}

const resultSchema = z.object({
  outcome: z.string().max(20),
  workChoiceIds: z.array(uuid).max(30).nullish(),
  notes: z.string().max(1000).nullish(),
  photoFileId: uuid.nullish(),
  voiceFileId: uuid.nullish(),
  parts: z.array(z.object({ itemId: z.string().uuid(), qty: z.number().int().min(1).max(99) })).max(20).nullish(),
});

/**
 * Mark done (or Part needed, Customer not there, Couldn't fix): the service man for his own visit
 * (service.do), or a manager for him (service.manage, in the firms they may use). Done only once.
 */
export async function recordVisitResultAction(id: string, v: z.input<typeof resultSchema>, requestKey: string): Promise<Result<{ visitNo: string; outcome: string; points: number; partsSkipped: string[]; repeat?: boolean }>> {
  const g = await allow(["service.manage", "service.do"]);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    if (!(await visitForUser(g.me, id))) throw new UserFacingError("This visit could not be found.");
    const r = await recordVisitResult(db, id, resultSchema.parse(v), { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { visitNo: r.visitNo, outcome: r.outcome, points: r.points, partsSkipped: r.partsSkipped ?? [], repeat: r.repeat } };
  } catch (e) {
    return fail(e, "visit result");
  }
}

const choicesSchema = z.array(z.object({ id: uuid.nullable(), en: z.string().max(60), mr: z.string().max(60), isActive: z.boolean() })).max(60);

/** Settings > Service: the Mark done work tiles (Owner only). */
export async function saveWorkChoicesAction(list: z.input<typeof choicesSchema>): Promise<Result<null>> {
  const g = await allow("service.settings");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await saveWorkChoices(db, choicesSchema.parse(list));
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e, "work choices");
  }
}
