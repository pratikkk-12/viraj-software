"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { createSupplierPurchase } from "@/db/purchase-writer";
import { UserFacingError } from "@/db/quote-writer";
import { allow } from "@/lib/auth/guard";
import { actingFirm } from "@/lib/firm-context";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

const schema = z.object({
  supplierId: z.string().uuid({ message: "Please choose the supplier." }),
  supplierInvoiceNo: z.string().max(60),
  supplierInvoiceDate: z.string().max(10),
  fileId: z.string().uuid().nullish(),
  note: z.string().max(1000).nullish(),
  requestKey: z.string().max(80),
  lines: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        qty: z.string().max(20),
        ratePaise: z.number().int().min(0).max(1e12),
        discountPaise: z.number().int().min(0).max(1e12).optional(),
        gstPct: z.string().max(6).nullish(),
        serials: z.array(z.string().max(60)).max(500).optional(),
      }),
    )
    .min(1, { message: "Please add at least one product." })
    .max(50),
});
export type PurchaseFormInput = z.input<typeof schema>;

export async function createPurchaseAction(input: PurchaseFormInput): Promise<Result<{ id: string; purchaseNo: string; units: { id: string; serialNo: string }[]; repeat?: boolean }>> {
  const g = await allow("purchases.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const v = schema.parse(input);
    const firm = await actingFirm();
    const r = await createSupplierPurchase(db, { ...v, lines: v.lines.map((l) => ({ ...l, gstPct: l.gstPct || null })), firmId: firm.id, by: { userId: g.me.id, name: g.me.name, teamMemberId: g.me.teamMemberId } });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, purchaseNo: r.purchaseNo, units: r.units, repeat: r.repeat } };
  } catch (e) {
    if (e instanceof UserFacingError) return { ok: false, message: e.message };
    if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please check the lines and try again." };
    console.error("purchase", e);
    return { ok: false, message: "We couldn't save the purchase right now. Nothing was saved. Please try again." };
  }
}
