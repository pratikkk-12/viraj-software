/** Terms for pages: Settings > Terms (terms.manage) and the Terms section on new bills. */
import "server-only";
import { asc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { firms, termsSets } from "@/db/schema";
import { termsSetsFor } from "@/db/terms-writer";
import { can } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import { need } from "@/lib/auth/guard";
import { TERMS_DOC_TYPE_KEYS, type TermsDocType } from "@/lib/terms";

/** Every firm's terms, grouped by firm and document type. */
export async function listTermsForSettings() {
  await connection();
  await need("terms.manage");
  const [fs, ts] = await Promise.all([
    db.select({ id: firms.id, shortName: firms.shortName, legalName: firms.legalName, isActive: firms.isActive }).from(firms).orderBy(asc(firms.sortOrder), asc(firms.shortName)),
    db.select().from(termsSets).orderBy(asc(termsSets.name)),
  ]);
  return fs.map((f) => ({
    ...f,
    docs: TERMS_DOC_TYPE_KEYS.map((d) => ({ docType: d, sets: ts.filter((t) => t.firmId === f.id && t.docType === d).sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || Number(b.isActive) - Number(a.isActive)) })),
  }));
}
export type TermsSettings = Awaited<ReturnType<typeof listTermsForSettings>>;

/** The Terms section on a new bill: the firm's active sets (default first) and whether lines may be changed. */
export async function termsForForm(me: CurrentUser, firmId: string | null | undefined, docType: TermsDocType) {
  if (!firmId) return { sets: [], canEdit: false };
  const sets = await termsSetsFor(db, firmId, docType);
  return { sets: sets.map((t) => ({ id: t.id, name: t.name, lines: t.lines, isDefault: t.isDefault })), canEdit: can(me, "terms.edit_on_document") };
}
export type TermsForForm = Awaited<ReturnType<typeof termsForForm>>;

/** For a quotation (the primary firm): the same, for the quotation builder. */
export async function quotationTermsForForm() {
  await connection();
  const me = await need(["quotes.edit"]);
  const [primary] = await db.select({ id: firms.id }).from(firms).where(eq(firms.isPrimary, true));
  return termsForForm(me, primary?.id, "QUOTATION");
}
