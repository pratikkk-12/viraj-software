"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { receiveCranePayment, saveCrane, saveCraneJob } from "@/db/crane-writer";
import { UserFacingError } from "@/db/quote-writer";
import { craneJobs, cranes } from "@/db/schema";
import { allow } from "@/lib/auth/guard";
import { assertFirmAccess } from "@/lib/firm-context";
import { paymentRowsSchema } from "@/lib/validation/payments";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was saved twice. Please try again." };
}

const uuid = z.string().uuid();
const key = z.string().min(8).max(80);

const craneSchema = z.object({ firmId: uuid, name: z.string().max(60), vehicleNo: z.string().max(20).nullish(), isActive: z.boolean().optional() });

/** Settings > Cranes: add or change a crane (crane.manage). */
export async function saveCraneAction(id: string | null, v: z.input<typeof craneSchema>): Promise<Result<{ id: string }>> {
  const g = await allow("crane.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = craneSchema.parse(v);
    await assertFirmAccess(p.firmId, "that firm");
    if (id) {
      const [c] = await db.select({ firmId: cranes.firmId }).from(cranes).where(eq(cranes.id, uuid.parse(id)));
      if (!c) throw new UserFacingError("This crane could not be found.");
      await assertFirmAccess(c.firmId, "this crane");
    }
    const r = await saveCrane(db, id, p);
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id } };
  } catch (e) {
    return fail(e, "crane");
  }
}

const jobSchema = z.object({
  craneId: uuid,
  jobDate: z.string().max(10),
  customerId: uuid.nullish(),
  partyName: z.string().max(120).nullish(),
  partyMobile: z.string().max(20).nullish(),
  place: z.string().max(120).nullish(),
  workDone: z.string().max(500),
  chargeBy: z.string().max(10),
  qty: z.string().max(12).nullish(),
  ratePaise: z.number().int().min(0).max(1e12),
  operatorId: uuid.nullish(),
  notes: z.string().max(1000).nullish(),
  photoFileId: uuid.nullish(),
  payments: paymentRowsSchema.max(10).nullish(),
});

/** New crane job in the crane's firm (crane.manage). Saved once per request key. */
export async function saveCraneJobAction(v: z.input<typeof jobSchema>, requestKey: string): Promise<Result<{ id: string; jobNo: string; amountPaise: number; duePaise: number; repeat?: boolean }>> {
  const g = await allow("crane.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = jobSchema.parse(v);
    const [c] = await db.select({ firmId: cranes.firmId }).from(cranes).where(eq(cranes.id, p.craneId));
    if (!c) throw new UserFacingError("Please choose the crane.");
    await assertFirmAccess(c.firmId, "this crane");
    const r = await saveCraneJob(db, p, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, jobNo: r.jobNo, amountPaise: r.amountPaise, duePaise: r.duePaise, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "crane job");
  }
}

/** "Receive payment" on a crane job (crane.manage). Saved once per request key. */
export async function receiveCranePaymentAction(jobId: string, lines: z.input<typeof paymentRowsSchema>, requestKey: string, receivedOn?: string): Promise<Result<{ receiptNo: string; duePaise: number; repeat?: boolean }>> {
  const g = await allow("crane.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const [j] = await db.select({ firmId: craneJobs.firmId }).from(craneJobs).where(eq(craneJobs.id, uuid.parse(jobId)));
    if (!j) throw new UserFacingError("This crane job could not be found.");
    await assertFirmAccess(j.firmId, "this crane job");
    const r = await receiveCranePayment(db, jobId, { lines: paymentRowsSchema.max(10).parse(lines), receivedOn: z.string().max(10).optional().parse(receivedOn) }, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { receiptNo: r.receiptNo, duePaise: r.duePaise, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "crane payment");
  }
}
