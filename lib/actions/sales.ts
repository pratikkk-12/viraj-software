"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { UserFacingError } from "@/db/quote-writer";
import { createRetailCustomer, customerByMobile, recordSalePayment, saveAndDeliverSale, updateRetailCustomer } from "@/db/sale-writer";
import { sales } from "@/db/schema";
import { allow } from "@/lib/auth/guard";
import { actingFirm, assertFirmAccess } from "@/lib/firm-context";
import { searchRetailCustomers } from "@/lib/sales-data";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was posted twice. Press Retry to try again." };
}

const key = z.string().min(8).max(80);
const payment = z.object({ mode: z.enum(["CASH", "UPI", "BANK", "CHEQUE"]), amountPaise: z.number().int().min(1).max(1e12), reference: z.string().max(60).nullish(), receivedOn: z.string().max(10).optional() });

const saleSchema = z.object({
  customerId: z.string().uuid({ message: "Please choose the customer." }),
  note: z.string().max(1000).nullish(),
  requestKey: key,
  delivery: z.object({ deliveryNo: z.string().max(40).nullish(), deliveryDate: z.string().max(10).nullish(), deliveredBy: z.string().max(60).nullish() }).optional(),
  payment: payment.nullish(),
  lines: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        serials: z.array(z.string().max(60)).max(50).optional(),
        qty: z.string().max(20).optional(),
        ratePaise: z.number().int().min(0).max(1e12),
        discountPaise: z.number().int().min(0).max(1e12).optional(),
        gstPct: z.string().max(6).nullish(),
      }),
    )
    .min(1, { message: "Please add at least one product." })
    .max(30),
});
export type SaleFormInput = z.input<typeof saleSchema>;

/** "Save and deliver": the GST invoice, the delivery, one stock deduction and the warranty, at once. */
export async function saveAndDeliverAction(input: SaleFormInput): Promise<Result<{ id: string; invoiceNo: string; deliveryNo: string; repeat?: boolean }>> {
  const g = await allow("sales.create");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const v = saleSchema.parse(input);
    const firm = await actingFirm();
    const r = await saveAndDeliverSale(db, { ...v, lines: v.lines.map((l) => ({ ...l, gstPct: l.gstPct || null })), payment: v.payment ?? null, firmId: firm.id, by: { userId: g.me.id, name: g.me.name } });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, invoiceNo: r.invoiceNo, deliveryNo: r.deliveryNo, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "sale");
  }
}

export async function recordSalePaymentAction(saleId: string, p: z.input<typeof payment>, requestKey: string): Promise<Result<{ leftPaise: number }>> {
  const g = await allow("sales.create");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const id = z.string().uuid().parse(saleId);
    const [s] = await db.select({ firmId: sales.firmId }).from(sales).where(eq(sales.id, id));
    if (!s) throw new UserFacingError("This sale could not be found.");
    await assertFirmAccess(s.firmId, "this sale");
    const r = await recordSalePayment(db, id, payment.parse(p), { byName: g.me.name, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { leftPaise: r.leftPaise } };
  } catch (e) {
    return fail(e, "sale payment");
  }
}

/** Customer picker: by name, mobile, village, bill number or serial number. */
export async function searchCustomersAction(q: string): Promise<Result<Awaited<ReturnType<typeof searchRetailCustomers>>>> {
  const g = await allow(["sales.create", "customers.view", "warranty.view"]);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    return { ok: true, data: await searchRetailCustomers(z.string().max(80).parse(q ?? ""), 12) };
  } catch (e) {
    return fail(e, "customer search");
  }
}

/** While typing a mobile: is there already a customer with it? ("Link repeat purchases to a verified customer record") */
export async function customerByMobileAction(mobile: string): Promise<Result<{ id: string; name: string; village: string | null } | null>> {
  const g = await allow(["sales.create", "customers.edit"]);
  if (!g.ok) return { ok: false, message: g.message };
  const c = await customerByMobile(db, z.string().max(20).parse(mobile ?? ""));
  return { ok: true, data: c ? { id: c.id, name: c.companyName, village: c.village } : null };
}

const customerSchema = z.object({
  name: z.string().max(120),
  mobile: z.string().max(20),
  village: z.string().max(80).nullish(),
  taluka: z.string().max(80).nullish(),
  district: z.string().max(80).nullish(),
  address: z.string().max(300).nullish(),
  gstin: z.string().max(15).nullish(),
  type: z.enum(["FARMER", "BUSINESS"]),
});
export type RetailCustomerFormInput = z.input<typeof customerSchema>;

export async function saveRetailCustomerAction(id: string | null, v: RetailCustomerFormInput): Promise<Result<{ id: string; name: string; village: string | null; mobile: string | null }>> {
  const g = await allow(["customers.edit", "sales.create"]);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const input = customerSchema.parse(v);
    const row = id ? await updateRetailCustomer(db, z.string().uuid().parse(id), input) : await createRetailCustomer(db, input);
    revalidatePath("/", "layout");
    return { ok: true, data: { id: row.id, name: row.companyName, village: row.village, mobile: row.mobile } };
  } catch (e) {
    return fail(e, "customer");
  }
}
