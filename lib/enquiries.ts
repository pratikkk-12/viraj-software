/**
 * Enquiries board (dealers): pure rules, used by the board, the writers, Meta leads and tests.
 */
import type { StageColor, StageType } from "./crm/stages";
import { addDays } from "./tickets";

/** Exactly 5 stages for a farm machinery dealer. Won and Lost are always the last two. */
export const DEALER_STAGES: { name: string; type: StageType; probability: number; color: StageColor }[] = [
  { name: "New enquiry", type: "OPEN", probability: 10, color: "grey" },
  { name: "Contacted", type: "OPEN", probability: 30, color: "blue" },
  { name: "Negotiation", type: "OPEN", probability: 60, color: "amber" },
  { name: "Won", type: "WON", probability: 100, color: "green" },
  { name: "Lost", type: "LOST", probability: 0, color: "red" },
];

export const DEALER_SOURCES = ["Walk-in", "Phone call", "Meta ad", "Reference", "Mela or exhibition", "Other"];
export const META_SOURCE = "Meta ad";

export const DEALER_LOST_REASONS = ["Price too high", "Bought elsewhere", "Not interested now", "No answer", "Loan or finance not approved", "Other"];
/** "Other" needs a note. */
export const LOST_REASON_NEEDS_NOTE = "Other";

/**
 * An Indian mobile as people and Meta write it: "+91 98765 43210", "919876543210", "09876543210"
 * all become "9876543210". When it still isn't a valid mobile, it is kept as typed (digits only)
 * with valid: false ("Check number").
 */
export function cleanIndianMobile(raw: string | null | undefined): { mobile: string; valid: boolean } {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  else if (d.length === 13 && d.startsWith("091")) d = d.slice(3);
  return { mobile: d, valid: /^[6-9]\d{9}$/.test(d) };
}

/** "Next follow-up" quick choices after a call. */
export const FOLLOW_UP_CHOICES = [
  { key: "tomorrow", label: "Tomorrow", days: 1 },
  { key: "3days", label: "In 3 days", days: 3 },
  { key: "week", label: "Next week", days: 7 },
] as const;
export const followUpDate = (key: string, today: string) => {
  const c = FOLLOW_UP_CHOICES.find((x) => x.key === key);
  return c ? addDays(today, c.days) : null;
};

/** The quick outcomes after a call. */
export const CALL_OUTCOMES = ["Answered", "No answer", "Call later"] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

/** Whole days between two India dates (or an ISO time and today). */
export function daysSince(fromIso: string, today: string): number {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${today}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/** Where a Meta form's answer can go. */
export const MAPPING_TARGETS = { village: "Village", taluka: "Taluka", district: "District", interested: "Interested in", notes: "Notes" } as const;
export type MappingTarget = keyof typeof MAPPING_TARGETS;

/** Standard Meta form fields (not the form's own questions). */
export const META_NAME_FIELDS = ["full_name", "first_name", "last_name", "name"];
export const META_PHONE_FIELDS = ["phone_number", "phone", "mobile", "mobile_number", "whatsapp_number"];
export const META_CITY_FIELDS = ["city"];

/** A Meta question's key as it should be matched (lower case, underscores). */
export const questionKey = (q: string) =>
  q
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, "_")
    .replace(/^_+|_+$/g, "");

/** Follow-up types for dealers (planned activities). */
export const FOLLOW_UP_TYPES = { CALL: "Call", VISIT_FARM: "Visit to farm", DEMO: "Demo", SHOWROOM: "Showroom visit" } as const;
export type FollowUpType = keyof typeof FOLLOW_UP_TYPES;

/** An enquiry number in the firm's own series: MB/EN/26-27/0001 (fy "2026-27"). */
export const enquiryNo = (firmCode: string, fy: string, seq: number) => `${firmCode}/EN/${fy.slice(2, 4)}-${fy.slice(-2)}/${String(seq).padStart(4, "0")}`;

/** Initials for the assigned person ("Rahul More" -> "RM"). */
export const initials = (name: string | null | undefined) =>
  (name ?? "")
    .split(/\s+/)
    .filter((w) => /^[A-Za-z\u0900-\u097f]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** "Details missing": village, product or assigned person missing. */
export const detailsMissing = (c: { village: string | null; product: string | null; assignedName: string | null }) => !c.village || !c.product || !c.assignedName;

/** Board filters and sorts (from the address). */
export const ENQUIRY_SORTS = { priority: "Priority", followup: "Next follow-up", newest: "Newest", changed: "Last change" } as const;
export type EnquirySort = keyof typeof ENQUIRY_SORTS;
export const FOLLOW_UP_FILTERS = { overdue: "Overdue", today: "Today", week: "This week", none: "None planned" } as const;
export type FollowUpFilter = keyof typeof FOLLOW_UP_FILTERS;
export const DATE_FILTERS = { today: "Today", week: "This week", month: "This month", pick: "Pick dates" } as const;
export type DateFilter = keyof typeof DATE_FILTERS;

/** A WhatsApp chat link for an Indian mobile. */
export const whatsappLink = (mobile: string) => `https://wa.me/91${mobile.replace(/\D/g, "").slice(-10)}`;
