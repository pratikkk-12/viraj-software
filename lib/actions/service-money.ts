"use server";

/** Parts used (Free or Customer pays), the paid service bill, and claims to the maker. Checked on the server. */
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { UserFacingError } from "@/db/quote-writer";
import { serviceVisitParts, serviceVisits, warrantyClaims } from "@/db/schema";
import { makeClaim, makeServiceBill, moveClaim, setPartPays } from "@/db/service-parts-writer";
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

async function visitFirm(visitId: string) {
  const [v] = await db.select({ firmId: serviceVisits.firmId }).from(serviceVisits).where(eq(serviceVisits.id, uuid.parse(visitId)));
  if (!v) throw new UserFacingError("This visit could not be found.");
  await assertFirmAccess(v.firmId, "this visit");
}

/** Branch manager, Owner or Accounts: Free (warranty) ↔ Customer pays, with a reason. */
export async function setPartPaysAction(partId: number, pays: "FREE" | "CUSTOMER", reason: string): Promise<Result<null>> {
  const g = await allow("service.bill");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const [p] = await db.select({ visitId: serviceVisitParts.visitId }).from(serviceVisitParts).where(eq(serviceVisitParts.id, z.number().int().parse(partId)));
    if (!p) throw new UserFacingError("This part could not be found.");
    await visitFirm(p.visitId);
    await setPartPays(db, partId, z.enum(["FREE", "CUSTOMER"]).parse(pays), z.string().max(300).parse(reason), { by: { userId: g.me.id, name: g.me.name } });
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e, "part pays");
  }
}

const billSchema = z.object({ serviceChargePaise: z.number().int().min(0).nullish(), payments: paymentRowsSchema.max(10).nullish() });

/** "Make service bill" (service.bill). */
export async function makeServiceBillAction(visitId: string, v: z.input<typeof billSchema>, requestKey: string): Promise<Result<{ id: string; invoiceNo: string }>> {
  const g = await allow("service.bill");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await visitFirm(visitId);
    const r = await makeServiceBill(db, visitId, billSchema.parse(v), { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, invoiceNo: r.invoiceNo } };
  } catch (e) {
    return fail(e, "service bill");
  }
}

/** "Make claim" to the maker (warranty.claims). */
export async function makeClaimAction(visitId: string, requestKey: string): Promise<Result<{ id: string; claimNo: string }>> {
  const g = await allow("warranty.claims");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await visitFirm(visitId);
    const r = await makeClaim(db, visitId, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: r };
  } catch (e) {
    return fail(e, "claim");
  }
}

/** Claim: Mark sent, or Settled with the credit from the maker (warranty.claims). */
export async function moveClaimAction(claimId: string, to: "SENT" | "SETTLED", v: { creditPaise?: number | null; makerCreditNoteNo?: string | null } = {}): Promise<Result<{ claimNo: string }>> {
  const g = await allow("warranty.claims");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const [c] = await db.select({ firmId: warrantyClaims.firmId }).from(warrantyClaims).where(eq(warrantyClaims.id, uuid.parse(claimId)));
    if (!c) throw new UserFacingError("This claim could not be found.");
    await assertFirmAccess(c.firmId, "this claim");
    const r = await moveClaim(db, claimId, z.enum(["SENT", "SETTLED"]).parse(to), { creditPaise: z.number().int().min(0).nullish().parse(v.creditPaise), makerCreditNoteNo: z.string().max(40).nullish().parse(v.makerCreditNoteNo) }, { by: { userId: g.me.id, name: g.me.name } });
    revalidatePath("/", "layout");
    return { ok: true, data: { claimNo: r.claimNo } };
  } catch (e) {
    return fail(e, "claim status");
  }
}
