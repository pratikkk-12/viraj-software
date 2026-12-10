"use server";

/**
 * Corrections: cancel bill, return or price cut (credit note), extra charge (debit note), stock
 * correction, reverse receipt, and GST filed up to (month lock). (Return to supplier and reverse
 * expense are in the writer; their screens come later.)
 * Every action checks the permission and the firm on the server; the writers lock and save once.
 */
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { cancelBill, correctStock, createNote, reverseReceipt, STOCK_REASONS } from "@/db/correction-writer";
import { UserFacingError } from "@/db/quote-writer";
import { firms, receipts, sales } from "@/db/schema";
import { reportActivity } from "@/lib/auth/actor";
import { can } from "@/lib/auth/can";
import { allow } from "@/lib/auth/guard";
import { assertFirmAccess } from "@/lib/firm-context";
import { MONTH_REGEX, monthLabel } from "@/lib/payroll";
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
const reason = z.string().max(300);
const money = z.enum(["REFUND", "BOOKING"]).nullish();

async function billFirm(saleId: string) {
  const [s] = await db.select({ firmId: sales.firmId, kind: sales.kind }).from(sales).where(eq(sales.id, uuid.parse(saleId)));
  if (!s) throw new UserFacingError("This bill could not be found.");
  await assertFirmAccess(s.firmId, "this bill");
  return s;
}

/** "Cancel bill" (corrections.manage). */
export async function cancelBillAction(saleId: string, v: { reason: string; money?: "REFUND" | "BOOKING" | null; refundLines?: unknown; einvCancelledOnSite?: boolean }, requestKey: string): Promise<Result<{ invoiceNo: string }>> {
  const g = await allow("corrections.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await billFirm(saleId);
    const r = await cancelBill(
      db,
      saleId,
      { reason: reason.parse(v.reason), money: money.parse(v.money), refundLines: v.refundLines ? paymentRowsSchema.max(10).parse(v.refundLines) : null, einvCancelledOnSite: z.boolean().optional().parse(v.einvCancelledOnSite) },
      { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) },
    );
    revalidatePath("/", "layout");
    return { ok: true, data: { invoiceNo: r.invoiceNo } };
  } catch (e) {
    return fail(e, "cancel bill");
  }
}

const noteSchema = z.object({
  kind: z.enum(["RETURN", "PRICE_CUT", "EXTRA"]),
  reason,
  date: z.string().max(10).nullish(),
  lines: z.array(z.object({ saleLineId: z.number().int(), qty: z.string().max(20).nullish(), serials: z.array(z.string().max(60)).max(200).nullish(), amountPaise: z.number().int().nullish() })).min(1).max(100),
  money,
  refundLines: paymentRowsSchema.max(10).nullish(),
});
export type NoteFormInput = z.input<typeof noteSchema>;

/**
 * "Return or price cut" (credit note) and "Extra charge" (debit note). A customer return of goods
 * needs returns.create (Branch managers too); price cuts and extra charges need corrections.manage.
 */
export async function createNoteAction(saleId: string, v: NoteFormInput, requestKey: string): Promise<Result<{ id: string; noteNo: string; einvoiceNeeded: boolean }>> {
  const g = await allow(["returns.create", "corrections.manage"]);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = noteSchema.parse(v);
    const s = await billFirm(saleId);
    const returnOk = p.kind === "RETURN" && s.kind === "RETAIL" && can(g.me, "returns.create");
    if (!returnOk && !can(g.me, "corrections.manage")) throw new UserFacingError("Only the Owner or Accounts can cut prices, add extra charges or correct interfirm bills.");
    const r = await createNote(db, { saleId, ...p }, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { id: r.id, noteNo: r.noteNo, einvoiceNeeded: r.einvoiceNeeded } };
  } catch (e) {
    return fail(e, "credit or debit note");
  }
}

const stockSchema = z.object({
  firmId: uuid,
  itemId: uuid,
  reason: z.enum(STOCK_REASONS),
  note: z.string().max(200).nullish(),
  direction: z.enum(["ADD", "REMOVE"]).optional(),
  qty: z.string().max(20).nullish(),
  serials: z.array(z.string().max(60)).max(200).nullish(),
});
export type StockCorrectionFormInput = z.input<typeof stockSchema>;

/** "Stock correction" (corrections.manage). */
export async function correctStockAction(v: StockCorrectionFormInput, requestKey: string): Promise<Result<{ docNo: string }>> {
  const g = await allow("corrections.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = stockSchema.parse(v);
    await assertFirmAccess(p.firmId, "this firm");
    const r = await correctStock(db, p, { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { docNo: r.docNo } };
  } catch (e) {
    return fail(e, "stock correction");
  }
}

/** "Reverse receipt" (corrections.manage). */
export async function reverseReceiptAction(receiptId: string, why: string, requestKey: string): Promise<Result<{ receiptNo: string }>> {
  const g = await allow("corrections.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const [r] = await db.select({ firmId: receipts.firmId }).from(receipts).where(eq(receipts.id, uuid.parse(receiptId)));
    if (!r) throw new UserFacingError("This receipt could not be found.");
    await assertFirmAccess(r.firmId, "this receipt");
    const out = await reverseReceipt(db, receiptId, reason.parse(why), { by: { userId: g.me.id, name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { receiptNo: out.receiptNo } };
  } catch (e) {
    return fail(e, "reverse receipt");
  }
}

/**
 * Settings > Firms: "GST filed up to <month>" (gst_lock.manage). Moving it back (unlocking a month)
 * needs the Owner (gst_lock.unlock) and a reason, and is logged.
 */
export async function setGstFiledUpToAction(firmId: string, month: string | null, why?: string | null): Promise<Result<null>> {
  const g = await allow("gst_lock.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const m = month ? z.string().regex(MONTH_REGEX, "Please choose the month.").parse(month) : null;
    const [f] = await db.select({ id: firms.id, shortName: firms.shortName, m: firms.gstFiledUpTo }).from(firms).where(eq(firms.id, uuid.parse(firmId)));
    if (!f) throw new UserFacingError("This firm could not be found.");
    await assertFirmAccess(f.id, "this firm");
    if (m === f.m) return { ok: true, data: null };
    const unlock = !!f.m && (!m || m < f.m);
    let note = "";
    if (unlock) {
      if (!can(g.me, "gst_lock.unlock")) throw new UserFacingError("Only the Owner can unlock a month whose GST is filed.");
      note = (why ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
      if (note.length < 3) throw new UserFacingError("Please write why the month is being unlocked.");
    }
    await db.transaction(async (tx) => {
      await tx.update(firms).set({ gstFiledUpTo: m }).where(eq(firms.id, f.id));
      await reportActivity(tx, {
        area: "Settings",
        action: unlock ? "GST month unlocked" : "GST filed up to",
        summary: unlock ? `${f.shortName}: GST filed up to changed from ${monthLabel(f.m!)} to ${m ? monthLabel(m) : "nothing locked"} by ${g.me.name}. Reason: ${note}` : `${f.shortName}: GST filed up to ${monthLabel(m!)} (set by ${g.me.name})`,
        entityType: "firm",
        entityId: f.id,
      });
    });
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e, "GST filed up to");
  }
}
