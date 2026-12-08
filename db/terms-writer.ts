/**
 * Terms sets (Settings > Terms) and the terms a new bill gets. Bills copy the lines when they are
 * saved (Save and deliver, Finalise, quotation save), so later changes never change saved bills.
 * Free of Next.js imports so scripts and tests can use it.
 */
import { and, asc, eq, ne } from "drizzle-orm";
import { cleanTermsLines, isTermsDocType, sameLines, type TermsDocType } from "../lib/terms";
import type { DB, Tx } from "./client";
import { UserFacingError } from "./quote-writer";
import { firms, termsSets } from "./schema";

export interface TermsSetInput {
  firmId: string;
  docType: string;
  name: string;
  lines: string[];
  isDefault?: boolean;
  isActive?: boolean;
}

/** What a form sends: another set ("Change"), and/or this bill's own lines ("Edit for this bill"). */
export interface TermsChoice {
  setId?: string | null;
  lines?: string[] | null;
}

function check(v: TermsSetInput) {
  if (!isTermsDocType(v.docType)) throw new UserFacingError("Please choose the document the terms are for.");
  const name = v.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 60) throw new UserFacingError("Please give the terms a short name, e.g. Standard.");
  const c = cleanTermsLines(v.lines);
  if (!c.ok) throw new UserFacingError(c.message);
  if (v.isDefault && v.isActive === false) throw new UserFacingError("Switched-off terms can't be the default.");
  return { firmId: v.firmId, docType: v.docType, name, lines: c.lines, isDefault: !!v.isDefault, isActive: v.isActive ?? true };
}

/** Adds (id null) or changes a terms set. Making it the default takes the mark from the firm's other set. */
export async function saveTermsSet(db: DB, id: string | null, input: TermsSetInput) {
  const v = check(input);
  return db.transaction(async (tx) => {
    const [firm] = await tx.select({ id: firms.id }).from(firms).where(eq(firms.id, v.firmId));
    if (!firm) throw new UserFacingError("That firm could not be found. Please refresh the page.");
    if (id) {
      const [before] = await tx.select().from(termsSets).where(eq(termsSets.id, id)).for("update");
      if (!before) throw new UserFacingError("These terms could not be found. Please refresh the page.");
      if (before.firmId !== v.firmId || before.docType !== v.docType) throw new UserFacingError("Terms can't move to another firm or document. Add a new set instead.");
    }
    if (v.isDefault) await tx.update(termsSets).set({ isDefault: false }).where(and(eq(termsSets.firmId, v.firmId), eq(termsSets.docType, v.docType), id ? ne(termsSets.id, id) : undefined));
    const [row] = id ? await tx.update(termsSets).set(v).where(eq(termsSets.id, id)).returning() : await tx.insert(termsSets).values(v).returning();
    return row;
  });
}

/** Makes a set the default for its firm and document type. */
export async function setDefaultTerms(db: DB, id: string) {
  return db.transaction(async (tx) => {
    const [t] = await tx.select().from(termsSets).where(eq(termsSets.id, id)).for("update");
    if (!t) throw new UserFacingError("These terms could not be found. Please refresh the page.");
    if (!t.isActive) throw new UserFacingError("Switch these terms on before making them the default.");
    await tx.update(termsSets).set({ isDefault: false }).where(and(eq(termsSets.firmId, t.firmId), eq(termsSets.docType, t.docType), ne(termsSets.id, id)));
    const [row] = await tx.update(termsSets).set({ isDefault: true }).where(eq(termsSets.id, id)).returning();
    return row;
  });
}

/** A firm's active sets for one document type, the default first. */
export async function termsSetsFor(conn: DB | Tx, firmId: string, docType: TermsDocType) {
  const rows = await conn.select().from(termsSets).where(and(eq(termsSets.firmId, firmId), eq(termsSets.docType, docType), eq(termsSets.isActive, true))).orderBy(asc(termsSets.name));
  return rows.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

/**
 * The terms a new bill gets: the chosen set (or the firm's default), with this bill's own lines when
 * given. Null when the firm has no terms for this document. The caller checks "Edit for this bill"
 * (terms.edit_on_document) before passing `choice.lines`.
 */
export async function resolveTerms(conn: DB | Tx, firmId: string, docType: TermsDocType, choice?: TermsChoice | null): Promise<{ name: string; lines: string[] } | null> {
  let set = null as (typeof termsSets.$inferSelect) | null;
  if (choice?.setId) {
    if (!/^[0-9a-f-]{36}$/i.test(choice.setId)) throw new UserFacingError("Those terms could not be found. Please refresh the page.");
    [set] = await conn.select().from(termsSets).where(eq(termsSets.id, choice.setId));
    if (!set || set.firmId !== firmId || set.docType !== docType || !set.isActive) throw new UserFacingError("Those terms aren't available for this firm and document. Please choose others.");
  } else {
    set = (await termsSetsFor(conn, firmId, docType)).find((t) => t.isDefault) ?? null;
  }
  if (choice?.lines) {
    const c = cleanTermsLines(choice.lines);
    if (!c.ok) throw new UserFacingError(`Terms: ${c.message}`);
    const changed = !sameLines(c.lines, set?.lines);
    return { name: set ? (changed ? `${set.name} (changed for this bill)` : set.name) : "Terms for this bill", lines: c.lines };
  }
  return set ? { name: set.name, lines: [...set.lines] } : null;
}

/** The columns a bill stores its terms in. */
export function termsColumns(t: { name: string; lines: string[] } | null) {
  return { termsName: t?.name ?? null, termsLines: t?.lines ?? null };
}
