"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { dispatchInterfirmSale, finaliseInterfirmSale, receiveShipment, retryInterfirmLink } from "@/db/interfirm-writer";
import { UserFacingError } from "@/db/quote-writer";
import { sales } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { allow, denyMessage } from "@/lib/auth/guard";
import { termsChoiceSchema } from "@/lib/validation/terms";
import { actingFirm, assertFirmAccess } from "@/lib/firm-context";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was posted twice. Press Retry to try again." };
}

const key = z.string().min(8).max(80);
const dispatchSchema = z.object({ vehicleNo: z.string().max(20).nullish(), driverName: z.string().max(60).nullish(), deliveryNo: z.string().max(40).nullish() });
const finaliseSchema = z.object({
  buyerFirmId: z.string().uuid({ message: "Please choose the firm you are selling to." }),
  note: z.string().max(1000).nullish(),
  requestKey: key,
  dispatch: dispatchSchema.nullish(),
  terms: termsChoiceSchema.nullish(),
  lines: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        serials: z.array(z.string().max(60)).max(200).optional(),
        qty: z.string().max(20).optional(),
        ratePaise: z.number().int().min(0).max(1e12),
        discountPaise: z.number().int().min(0).max(1e12).optional(),
        gstPct: z.string().max(6).nullish(),
      }),
    )
    .min(1, { message: "Please add at least one product." })
    .max(50),
});
export type InterfirmFormInput = z.input<typeof finaliseSchema>;

/** "Finalise" (or "Finalise and dispatch"): the seller is the firm on screen. */
export async function finaliseInterfirmAction(input: InterfirmFormInput): Promise<Result<{ id: string; invoiceNo: string; linked: boolean; purchaseNo: string | null; dispatched: boolean; ewayBillNeeded: boolean; repeat?: boolean }>> {
  const g = await allow("interfirm.bill");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const v = finaliseSchema.parse(input);
    // "Edit for this bill" needs its own permission (checked here, not just by hiding the button).
    if (v.terms?.lines && !can(g.me, "terms.edit_on_document")) return { ok: false, message: denyMessage("terms.edit_on_document") };
    const seller = await actingFirm();
    const r = await finaliseInterfirmSale(db, { ...v, lines: v.lines.map((l) => ({ ...l, gstPct: l.gstPct || null })), sellerFirmId: seller.id, by: { userId: g.me.id, name: g.me.name, teamMemberId: g.me.teamMemberId } });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, invoiceNo: r.invoiceNo, linked: r.linked, purchaseNo: r.purchaseNo, dispatched: r.dispatched, ewayBillNeeded: !!r.ewayBillNeeded, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "interfirm finalise");
  }
}

async function sellerCheck(saleId: string) {
  const [s] = await db.select({ firmId: sales.firmId, buyer: sales.buyerFirmId }).from(sales).where(eq(sales.id, saleId));
  if (!s) throw new UserFacingError("This interfirm sale could not be found.");
  await assertFirmAccess(s.firmId, "this interfirm sale");
  return s;
}

export async function dispatchInterfirmAction(saleId: string, d: z.input<typeof dispatchSchema>, requestKey: string): Promise<Result<{ deliveryNo: string; repeat?: boolean }>> {
  const g = await allow("interfirm.bill");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const id = z.string().uuid().parse(saleId);
    await sellerCheck(id);
    const r = await dispatchInterfirmSale(db, id, dispatchSchema.parse(d ?? {}), { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { deliveryNo: r.deliveryNo, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "interfirm dispatch");
  }
}

/** "Linking failed: retry": posts only the missing linked purchase. */
export async function retryInterfirmLinkAction(saleId: string, requestKey: string): Promise<Result<{ purchaseNo: string }>> {
  const g = await allow("interfirm.bill");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const id = z.string().uuid().parse(saleId);
    await sellerCheck(id);
    const r = await retryInterfirmLink(db, id, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { purchaseNo: r.purchaseNo } };
  } catch (e) {
    return fail(e, "interfirm link");
  }
}

/** Receive stock (buyer firm, the firm on screen): units scanned or ticked, quantities confirmed. */
export async function receiveShipmentAction(input: { saleId: string; serials?: string[]; qty?: { saleLineId: number; qty: string }[]; requestKey: string }): Promise<Result<{ message: string; got: number; sent: number; already: string[]; received: number; repeat?: boolean }>> {
  const g = await allow("stock.receive");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const v = z
      .object({ saleId: z.string().uuid(), serials: z.array(z.string().max(300)).max(200).optional(), qty: z.array(z.object({ saleLineId: z.number().int(), qty: z.string().max(20) })).max(50).optional(), requestKey: key })
      .parse(input);
    const firm = await actingFirm();
    const r = await receiveShipment(db, { ...v, serials: v.serials?.map((x) => x.match(/\/u\/([^/?#\s]+)/i)?.[1] ?? x), firmId: firm.id, by: { userId: g.me.id, name: g.me.name } });
    revalidatePath("/", "layout");
    return { ok: true, data: { message: r.message, got: r.got, sent: r.sent, already: r.already, received: r.received, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "interfirm receive");
  }
}
