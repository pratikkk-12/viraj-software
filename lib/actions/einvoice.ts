"use server";

import { eq, inArray } from "drizzle-orm";
import ExcelJS from "exceljs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { enterIrnByHand, loadEinvBills, markEinvFileDownloaded, saveEinvResults } from "@/db/einvoice-writer";
import { UserFacingError } from "@/db/quote-writer";
import { einvoices, firms } from "@/db/schema";
import { reportActivity } from "@/lib/auth/actor";
import { allow } from "@/lib/auth/guard";
import { EINV_OPEN, einvBillProblems, einvFile, readResultJson, readResultRows, type EinvStatus } from "@/lib/einvoice";
import { assertFirmAccess, getFirmContext } from "@/lib/firm-context";
import { todayInIndia } from "@/lib/tickets";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof UserFacingError) return { ok: false, message: e.message };
  if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Some details didn't come through. Please try again." };
  console.error(what, e);
  return { ok: false, message: "That couldn't be saved right now. Nothing was saved twice. Please try again." };
}

const uuid = z.string().uuid();
const key = z.string().min(8).max(80);

async function einvCheck(id: string) {
  const [r] = await db.select({ firmId: einvoices.firmId }).from(einvoices).where(eq(einvoices.id, uuid.parse(id)));
  if (!r) throw new UserFacingError("This bill doesn't need an e-invoice.");
  await assertFirmAccess(r.firmId, "this bill");
  return r;
}

/**
 * "Download e-invoice file": one file for one or more bills, to upload on the e-invoice site.
 * Everything is checked first; nothing is downloaded while any bill has a problem.
 */
export async function downloadEinvFileAction(einvoiceIds: string[]): Promise<Result<{ fileName: string; json: string; count: number }>> {
  const g = await allow("einvoice.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const ids = [...new Set(z.array(uuid).min(1, "Tick at least one bill.").max(100).parse(einvoiceIds))];
    const rows = await db.select({ id: einvoices.id, firmId: einvoices.firmId, status: einvoices.status }).from(einvoices).where(inArray(einvoices.id, ids));
    for (const id of ids) {
      const r = rows.find((x) => x.id === id);
      if (!r) throw new UserFacingError("One of the bills doesn't need an e-invoice.");
      await assertFirmAccess(r.firmId, "one of the bills");
      if (!EINV_OPEN.includes(r.status as EinvStatus)) throw new UserFacingError("One of the bills already has an e-invoice or was cancelled.");
    }
    const bills = await loadEinvBills(db, ids);
    const problems = bills.flatMap((b) => {
      const p = einvBillProblems(b);
      return p.length ? [`${b.docNo}: ${p.join("; ")}`] : [];
    });
    if (problems.length) return { ok: false, message: `Please fix these first. ${problems.join(". ")}.` };
    await markEinvFileDownloaded(db, ids, { by: { name: g.me.name } });
    revalidatePath("/", "layout");
    const name = bills.length === 1 ? bills[0].docNo.replaceAll("/", "-") : `${bills.length}-bills`;
    return { ok: true, data: { fileName: `E-invoice-${name}-${todayInIndia()}.json`, json: JSON.stringify(einvFile(bills), null, 2), count: bills.length } };
  } catch (e) {
    return fail(e, "e-invoice file");
  }
}

/** The rows of the site's Excel result (first sheet, first row is the header). */
async function excelRows(base64: string) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(base64, "base64") as unknown as ArrayBuffer);
  } catch {
    throw new UserFacingError("This isn't a result file from the e-invoice site.");
  }
  const out: Record<string, unknown>[] = [];
  for (const ws of wb.worksheets) {
    let header: string[] | null = null;
    ws.eachRow((row) => {
      const vals = (row.values as unknown[]).slice(1).map((c) => (c && typeof c === "object" && "text" in c ? (c as { text: unknown }).text : c && typeof c === "object" && "result" in c ? (c as { result: unknown }).result : c));
      if (!header) {
        if (vals.some((v) => /irn/i.test(String(v ?? "")))) header = vals.map((v) => String(v ?? ""));
        return;
      }
      out.push(Object.fromEntries(header.map((h, i) => [h, vals[i] instanceof Date ? (vals[i] as Date).toISOString().replace("T", " ").slice(0, 19) : vals[i]])));
    });
  }
  return out;
}

const uploadSchema = z.object({ fileName: z.string().max(200), kind: z.enum(["json", "xlsx"]), content: z.string().min(2).max(4_000_000) });

/** "Upload result file": the site's result, matched to each bill by number and date. A double upload saves once. */
export async function uploadEinvResultAction(v: z.input<typeof uploadSchema>, requestKey: string): Promise<Result<{ saved: string[]; already: string[]; refused: string[] }>> {
  const g = await allow("einvoice.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = uploadSchema.parse(v);
    let results;
    try {
      results = p.kind === "json" ? readResultJson(p.content) : readResultRows(await excelRows(p.content));
    } catch (e) {
      if (e instanceof UserFacingError) throw e;
      throw new UserFacingError("This isn't a result file from the e-invoice site.");
    }
    const ctx = await getFirmContext();
    const r = await saveEinvResults(db, results, { by: { name: g.me.name }, requestKey: key.parse(requestKey), firmIds: ctx.firms.map((f) => f.id) });
    revalidatePath("/", "layout");
    return { ok: true, data: { saved: r.saved, already: r.already, refused: r.refused } };
  } catch (e) {
    return fail(e, "e-invoice result");
  }
}

const byHandSchema = z.object({ irn: z.string().max(100), ackNo: z.string().max(30), ackDate: z.string().max(10) });

/** No result file: type the IRN, acknowledgement number and date by hand. */
export async function enterIrnByHandAction(einvoiceId: string, v: z.input<typeof byHandSchema>, requestKey: string): Promise<Result<{ irn: string }>> {
  const g = await allow("einvoice.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await einvCheck(einvoiceId);
    const r = await enterIrnByHand(db, einvoiceId, byHandSchema.parse(v), { by: { name: g.me.name }, requestKey: key.parse(requestKey), today: todayInIndia() });
    revalidatePath("/", "layout");
    return { ok: true, data: { irn: r.irn } };
  } catch (e) {
    return fail(e, "e-invoice IRN");
  }
}

const switchesSchema = z.object({ einvoiceNeeded: z.boolean(), einvoiceReport30: z.boolean() });

/** Settings > Firms: "E-invoice needed" and "Report within 30 days" (Owner, Accounts). Only new bills follow a change. */
export async function saveFirmEinvoiceAction(firmId: string, v: z.input<typeof switchesSchema>): Promise<Result<null>> {
  const g = await allow("gst_lock.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = switchesSchema.parse(v);
    const [f] = await db.select({ id: firms.id, shortName: firms.shortName }).from(firms).where(eq(firms.id, uuid.parse(firmId)));
    if (!f) throw new UserFacingError("This firm could not be found.");
    await db.transaction(async (tx) => {
      await tx.update(firms).set({ einvoiceNeeded: p.einvoiceNeeded, einvoiceReport30: p.einvoiceNeeded && p.einvoiceReport30 }).where(eq(firms.id, f.id));
      await reportActivity(tx, { area: "Settings", action: "e-invoice switches", summary: `${f.shortName}: e-invoice ${p.einvoiceNeeded ? "needed" : "not needed"}${p.einvoiceNeeded && p.einvoiceReport30 ? ", report within 30 days" : ""}`, entityType: "firm", entityId: f.id });
    });
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e, "e-invoice switches");
  }
}
