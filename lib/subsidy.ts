/**
 * Subsidy cases: statuses, labels, documents and numbers. Pure (no database, no Next.js), so pages,
 * writers, scripts and tests share one list.
 */

export const SUBSIDY_STATUSES = ["APPLIED", "APPROVED", "BILLED", "DOCS_SUBMITTED", "RECEIVED", "CLOSED", "REJECTED"] as const;
export type SubsidyStatus = (typeof SUBSIDY_STATUSES)[number];

export const STATUS_LABEL: Record<SubsidyStatus, string> = {
  APPLIED: "Applied",
  APPROVED: "Approved",
  BILLED: "Machine billed",
  DOCS_SUBMITTED: "Documents submitted",
  RECEIVED: "Subsidy received by farmer",
  CLOSED: "Closed",
  REJECTED: "Rejected",
};

/** Short words for chips on phones. */
export const STATUS_SHORT: Record<SubsidyStatus, string> = {
  APPLIED: "Applied",
  APPROVED: "Approved",
  BILLED: "Billed",
  DOCS_SUBMITTED: "Docs submitted",
  RECEIVED: "Subsidy received",
  CLOSED: "Closed",
  REJECTED: "Rejected",
};

/** Chip colours (Tailwind classes), calm: only Rejected and Approved-not-billed stand out. */
export const STATUS_TONE: Record<SubsidyStatus, string> = {
  APPLIED: "bg-secondary text-secondary-foreground",
  APPROVED: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  BILLED: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  DOCS_SUBMITTED: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  RECEIVED: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  CLOSED: "bg-muted text-muted-foreground",
  REJECTED: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
};

/** The date column each status sets (Applied's date is the application date). */
export const STATUS_DATE: Partial<Record<SubsidyStatus, "approvedOn" | "billedOn" | "docsSubmittedOn" | "receivedOn" | "closedOn" | "rejectedOn">> = {
  APPROVED: "approvedOn",
  BILLED: "billedOn",
  DOCS_SUBMITTED: "docsSubmittedOn",
  RECEIVED: "receivedOn",
  CLOSED: "closedOn",
  REJECTED: "rejectedOn",
};

/** Statuses that need the real bill linked first. */
export const NEEDS_BILL: readonly SubsidyStatus[] = ["BILLED", "DOCS_SUBMITTED", "RECEIVED"];

/** Still in progress (counts for "Waiting more than 30 days"). */
export const OPEN_STATUSES: readonly SubsidyStatus[] = ["APPLIED", "APPROVED", "BILLED", "DOCS_SUBMITTED", "RECEIVED"];

export const isSubsidyStatus = (v: unknown): v is SubsidyStatus => typeof v === "string" && (SUBSIDY_STATUSES as readonly string[]).includes(v);

export const DOC_TYPES = ["APPROVAL", "BILL", "BANK", "PHOTO", "OTHER"] as const;
export type SubsidyDocType = (typeof DOC_TYPES)[number];
export const DOC_LABEL: Record<SubsidyDocType, string> = {
  APPROVAL: "Approval letter",
  BILL: "Bill copy",
  BANK: "Farmer's bank proof",
  PHOTO: "Photo",
  OTHER: "Other document",
};
export const isDocType = (v: unknown): v is SubsidyDocType => typeof v === "string" && (DOC_TYPES as readonly string[]).includes(v);

/** A case number in the firm's own series: MB/SUB/26-27/0001 (fy "2026-27"). */
export const subsidyNo = (firmCode: string, fy: string, seq: number) => `${firmCode}/SUB/${fy.slice(2, 4)}-${fy.slice(-2)}/${String(seq).padStart(4, "0")}`;

/** Whole days between two dates (YYYY-MM-DD), never below 0. */
export function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86_400_000)) : 0;
}

/** Billed, received (all modes), refunded and balance for the money box. Balance = billed − received + refunded. */
export function moneyBox(billedPaise: number, receivedPaise: number, refundedPaise: number) {
  return { billedPaise, receivedPaise, refundedPaise, balancePaise: billedPaise - receivedPaise + refundedPaise };
}
