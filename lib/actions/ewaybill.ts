"use server";

import { eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { loadEwbBills } from "@/db/ewaybill-bill";
import { cancelEwb, enterEwbNumber, markEwbFileDownloaded, markEwbNotNeeded, saveEwbDetails, saveEwbLimits } from "@/db/ewaybill-writer";
import { UserFacingError } from "@/db/quote-writer";
import { ewayBills, sales } from "@/db/schema";
import { allow } from "@/lib/auth/guard";
import { ewbBillProblems, ewbFile } from "@/lib/ewaybill-file";
import { OPEN_STATUSES, tooOldProblem, type EwbStatus } from "@/lib/ewaybill-rules";
import { assertFirmAccess } from "@/lib/firm-context";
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

/** The bill's selling firm must be one the person may use. */
async function billCheck(saleId: string) {
  const [s] = await db.select({ firmId: sales.firmId }).from(sales).where(eq(sales.id, uuid.parse(saleId)));
  if (!s) throw new UserFacingError("This bill could not be found.");
  await assertFirmAccess(s.firmId, "this bill");
  return s;
}

const detailsSchema = z.object({
  distanceKm: z.number().int().nullish(),
  transMode: z.string().max(10).nullish(),
  vehicleNo: z.string().max(20).nullish(),
  transporterName: z.string().max(60).nullish(),
  transporterId: z.string().max(20).nullish(),
  transDocNo: z.string().max(20).nullish(),
  transDocDate: z.string().max(10).nullish(),
});

/** Distance, vehicle and transporter for the file. */
export async function saveEwbDetailsAction(saleId: string, v: z.input<typeof detailsSchema>): Promise<Result<null>> {
  const g = await allow("ewaybill.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await billCheck(saleId);
    await saveEwbDetails(db, saleId, detailsSchema.parse(v), { by: { name: g.me.name } });
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e, "e-way bill details");
  }
}

/**
 * "Download e-way bill file": one file for one or more bills, to upload on the government site.
 * Everything is checked first; nothing is downloaded while any bill has a problem.
 */
export async function downloadEwbFileAction(saleIds: string[]): Promise<Result<{ fileName: string; json: string; count: number }>> {
  const g = await allow("ewaybill.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const ids = [...new Set(z.array(uuid).min(1, "Tick at least one bill.").max(100).parse(saleIds))];
    const rows = await db.select({ saleId: ewayBills.saleId, firmId: ewayBills.firmId, status: ewayBills.status }).from(ewayBills).where(inArray(ewayBills.saleId, ids));
    for (const id of ids) {
      const r = rows.find((x) => x.saleId === id);
      if (!r) throw new UserFacingError("One of the bills doesn't need an e-way bill.");
      await assertFirmAccess(r.firmId, "one of the bills");
      if (!OPEN_STATUSES.includes(r.status as EwbStatus)) throw new UserFacingError("One of the bills already has an e-way bill number or is marked Not needed.");
    }
    const bills = await loadEwbBills(db, ids);
    const today = todayInIndia();
    const problems = bills.flatMap((b) => {
      const p = [tooOldProblem(b.invoiceDate, today), ...ewbBillProblems(b)].filter(Boolean);
      return p.length ? [`${b.invoiceNo}: ${p.join("; ")}`] : [];
    });
    if (problems.length) return { ok: false, message: `Please fix these first. ${problems.join(". ")}.` };
    await markEwbFileDownloaded(db, ids, { by: { name: g.me.name } });
    revalidatePath("/", "layout");
    const name = bills.length === 1 ? bills[0].invoiceNo.replaceAll("/", "-") : `${bills.length}-bills`;
    return { ok: true, data: { fileName: `E-way-bill-${name}-${today}.json`, json: JSON.stringify(ewbFile(bills), null, 2), count: bills.length } };
  } catch (e) {
    return fail(e, "e-way bill file");
  }
}

const numberSchema = z.object({ ewbNo: z.string().max(20), madeOn: z.string().max(10), validTill: z.string().max(10) });

/** "Enter e-way bill number": saved once per request key (a double click saves once). */
export async function enterEwbNumberAction(saleId: string, v: z.input<typeof numberSchema>, requestKey: string): Promise<Result<{ ewbNo: string; repeat?: boolean }>> {
  const g = await allow("ewaybill.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await billCheck(saleId);
    const r = await enterEwbNumber(db, saleId, numberSchema.parse(v), { by: { name: g.me.name }, requestKey: key.parse(requestKey) });
    revalidatePath("/", "layout");
    return { ok: true, data: { ewbNo: r.ewbNo, repeat: r.repeat } };
  } catch (e) {
    return fail(e, "e-way bill number");
  }
}

/** "Cancelled on the site", with a reason. */
export async function cancelEwbAction(saleId: string, reason: string): Promise<Result<null>> {
  const g = await allow("ewaybill.manage");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await billCheck(saleId);
    await cancelEwb(db, saleId, z.string().max(300).parse(reason), { by: { name: g.me.name } });
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e, "e-way bill cancel");
  }
}

/** "Not needed", with a reason: Owner and Accounts only. */
export async function markEwbNotNeededAction(saleId: string, reason: string): Promise<Result<null>> {
  const g = await allow("ewaybill.not_needed");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    await billCheck(saleId);
    await markEwbNotNeeded(db, saleId, z.string().max(300).parse(reason), { by: { name: g.me.name } });
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e, "e-way bill not needed");
  }
}

const limitsSchema = z.object({ interStateRupees: z.number().int().min(1).max(1e10), states: z.array(z.object({ stateCode: z.string().regex(/^\d{2}$/), rupees: z.number().int().min(1).max(1e10) })).max(40) });

/** Settings > E-way bill: the limits (whole rupees). */
export async function saveEwbLimitsAction(v: z.input<typeof limitsSchema>): Promise<Result<null>> {
  const g = await allow("settings.edit");
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const p = limitsSchema.parse(v);
    if (new Set(p.states.map((s) => s.stateCode)).size !== p.states.length) throw new UserFacingError("A state is on the list twice.");
    await saveEwbLimits(db, { interStatePaise: p.interStateRupees * 100, stateLimits: Object.fromEntries(p.states.map((s) => [s.stateCode, s.rupees * 100])) });
    revalidatePath("/", "layout");
    return { ok: true, data: null };
  } catch (e) {
    return fail(e, "e-way bill limits");
  }
}
