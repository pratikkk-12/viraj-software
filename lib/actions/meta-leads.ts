"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { openEnquiryForMobile } from "@/db/enquiry-writer";
import { catchUp, enquiryFromLead, makeLeadKey, processWaiting, retryWaiting, saveMetaForm, setLeadKeyActive } from "@/db/meta-lead-writer";
import { UserFacingError } from "@/db/quote-writer";
import { leads, metaLeads } from "@/db/schema";
import { allow } from "@/lib/auth/guard";
import type { Permission } from "@/lib/auth/permissions";
import { cleanIndianMobile } from "@/lib/enquiries";
import { getFirmContext } from "@/lib/firm-context";
import { graphApi, metaConnected } from "@/lib/meta-graph";
import { readMetaFile } from "@/lib/meta-import";

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

async function guard<T>(perm: Permission | Permission[], fn: () => Promise<T>): Promise<Result<T>> {
  const g = await allow(perm);
  if (!g.ok) return { ok: false, message: g.message };
  try {
    const data = await fn();
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (e) {
    if (e instanceof UserFacingError) return { ok: false, message: e.message };
    if (e instanceof z.ZodError) return { ok: false, message: e.issues[0]?.message ?? "Please check the details." };
    console.error("meta leads", e);
    return { ok: false, message: "That couldn't be done right now. Please try again." };
  }
}

const IMPORTERS: Permission[] = ["crm.import", "crm.meta_settings"];
export type ImportRow = { rowNo: number; name: string; phone: string; village: string | null; form: string | null; status: "new" | "already" | "check" };

/** What a file would add, row by row, against what is already on the board. */
async function classify(file: File) {
  const { leads: rows, skipped } = await readMetaFile(file);
  const ids = rows.map((r) => r.metaLeadId).filter((x): x is string => !!x);
  const known = new Set<string>();
  if (ids.length) {
    for (const r of await db.select({ id: leads.metaLeadId }).from(leads).where(inArray(leads.metaLeadId, ids))) if (r.id) known.add(r.id);
    for (const r of await db.select({ id: metaLeads.leadgenId }).from(metaLeads).where(and(inArray(metaLeads.leadgenId, ids), eq(metaLeads.status, "DONE")))) known.add(r.id);
  }
  const out: (ImportRow & { lead: (typeof rows)[number] })[] = [];
  for (const r of rows) {
    const m = cleanIndianMobile(r.phone);
    let status: ImportRow["status"] = m.valid ? "new" : "check";
    if (r.metaLeadId && known.has(r.metaLeadId)) status = "already";
    else if (m.valid && (await openEnquiryForMobile(db, m.mobile))) status = "already";
    out.push({ rowNo: r.rowNo, name: r.name, phone: m.mobile || r.phone, village: r.city ?? null, form: r.formName ?? null, status, lead: r });
  }
  return { rows: out, skipped };
}

/** Enquiries > Import from Meta: the preview (nothing is saved). */
export async function previewMetaImportAction(form: FormData): Promise<Result<{ fileName: string; rows: ImportRow[]; skipped: number[] }>> {
  return guard(IMPORTERS, async () => {
    const file = form.get("file") as File;
    const { rows, skipped } = await classify(file);
    return { fileName: file.name, rows: rows.map((r) => ({ rowNo: r.rowNo, name: r.name, phone: r.phone, village: r.village, form: r.form, status: r.status })), skipped };
  });
}

/**
 * Imports the file: new leads become enquiries (firm from the form's setting, else the firm on screen,
 * else Main Branch with "Needs a firm"). Leads already on the board are left alone, so importing the
 * same file again adds nothing.
 */
export async function importMetaFileAction(form: FormData): Promise<Result<{ added: number; already: number; failed: { rowNo: number; message: string }[] }>> {
  return guard(IMPORTERS, async () => {
    const ctx = await getFirmContext();
    const { rows } = await classify(form.get("file") as File);
    let added = 0;
    let already = 0;
    const failed: { rowNo: number; message: string }[] = [];
    for (const r of rows) {
      if (r.status === "already") {
        already++;
        continue;
      }
      try {
        const res = await enquiryFromLead(db, r.lead, "import", { fallbackFirmId: ctx.current?.id ?? null });
        if (res.status === "created") added++;
        else already++;
      } catch (e) {
        failed.push({ rowNo: r.rowNo, message: e instanceof UserFacingError ? e.message : "Could not be added." });
      }
    }
    return { added, already, failed };
  });
}

// ---- Settings > Enquiries > Meta ad leads (Owner) -----------------------------------------------

const MAP_TO = z.enum(["village", "taluka", "district", "interested", "notes"]);

export async function saveMetaFormAction(formId: string, v: { firmId: string | null; turnByTurn: boolean; mapping: Record<string, string> }) {
  return guard("crm.meta_settings", async () => {
    const p = z.object({ firmId: z.string().uuid().nullable(), turnByTurn: z.boolean(), mapping: z.record(z.string().max(200), MAP_TO) }).parse(v);
    await saveMetaForm(db, z.string().min(1).max(100).parse(formId), p);
    return { formId };
  });
}

export async function retryMetaLeadAction(leadgenId: string) {
  return guard("crm.meta_settings", async () => {
    if (!metaConnected()) throw new UserFacingError("Meta isn't connected yet. See docs/META-LEADS-SETUP.md.");
    const r = await processWaiting(db, z.string().regex(/^\d{1,30}$/).parse(leadgenId), graphApi);
    if (!r.ok) throw new UserFacingError(`Still waiting: ${r.error}`);
    return { status: r.result.status };
  });
}

export async function catchUpMetaAction() {
  return guard("crm.meta_settings", async () => {
    if (!metaConnected()) throw new UserFacingError("Meta isn't connected yet. Until then, use Enquiries > Import from Meta, or a connector key below.");
    const retried = await retryWaiting(db, graphApi);
    const caught = await catchUp(db, graphApi);
    return { waitingDone: retried.done, added: caught.added, checked: caught.checked, problems: caught.problems.slice(0, 5) };
  });
}

/** Makes a key for a connector tool. The key is shown once; only its hash is kept. */
export async function makeLeadKeyAction(name: string) {
  return guard("crm.meta_settings", async () => makeLeadKey(db, z.string().max(60).parse(name)));
}

export async function setLeadKeyActiveAction(id: string, isActive: boolean) {
  return guard("crm.meta_settings", async () => {
    await setLeadKeyActive(db, z.string().uuid().parse(id), z.boolean().parse(isActive));
    return { id };
  });
}
