/**
 * Terms (Settings > Terms): numbered lines of plain text per firm and document type, printed on the
 * PDF under the totals. A bill keeps its own copy of the lines from the moment it is saved.
 * Pure: used by forms, writers, PDFs and tests.
 */

export const TERMS_DOC_TYPES = {
  TAX_INVOICE: "Tax invoice",
  INTERFIRM_INVOICE: "Interfirm invoice",
  QUOTATION: "Quotation",
} as const;
export type TermsDocType = keyof typeof TERMS_DOC_TYPES;
export const TERMS_DOC_TYPE_KEYS = Object.keys(TERMS_DOC_TYPES) as TermsDocType[];

export const MAX_TERMS_LINES = 20;
export const MAX_TERMS_LINE = 300;

export function isTermsDocType(v: string): v is TermsDocType {
  return v in TERMS_DOC_TYPES;
}

/** Lines cleaned (trimmed, empty ones dropped), or the plain reason they can't be saved. */
export function cleanTermsLines(lines: readonly string[]): { ok: true; lines: string[] } | { ok: false; message: string } {
  const out = lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!out.length) return { ok: false, message: "Please add at least one line." };
  if (out.length > MAX_TERMS_LINES) return { ok: false, message: `At most ${MAX_TERMS_LINES} lines.` };
  const long = out.findIndex((l) => l.length > MAX_TERMS_LINE);
  if (long >= 0) return { ok: false, message: `Line ${long + 1} is too long (${MAX_TERMS_LINE} characters at most).` };
  return { ok: true, lines: out };
}

/** The same lines in the same order? (to tell a bill's own changes from the set it came from) */
export function sameLines(a: readonly string[] | null | undefined, b: readonly string[] | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((l, i) => l === b[i]);
}

/** "1. Goods once sold…\n2. …" for places that only hold plain text (e.g. the quotation's terms field). */
export function numberedText(lines: readonly string[]): string {
  return lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
}
