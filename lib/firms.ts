/**
 * Firms: pure rules (no database), used by forms, writers, PDFs and tests.
 */
import { z } from "zod";
import { GSTIN_REGEX, stateByCode } from "./india";
import { gstinProblem } from "./validation/customer";

export interface FirmLite {
  id: string;
  code: string;
  shortName: string;
  legalName: string;
  gstin: string | null;
  stateCode: string;
  isActive: boolean;
}

/** The state a GSTIN belongs to ("27" for Maharashtra), or null if it doesn't look like one. */
export function stateFromGstin(gstin: string | null | undefined): string | null {
  const g = (gstin ?? "").trim().toUpperCase();
  return GSTIN_REGEX.test(g) ? g.slice(0, 2) : null;
}

/** Same state: CGST + SGST. Different states: IGST. A party without a GSTIN uses its own state. */
export function isIntraState(sellerStateCode: string, buyerStateCode: string | null | undefined): boolean {
  return !buyerStateCode || sellerStateCode === buyerStateCode;
}

const optionalText = z
  .string()
  .trim()
  .max(200)
  .transform((v) => v || null)
  .nullable()
  .optional();

const prefix = z
  .string()
  .trim()
  .min(1, "Please enter a prefix, e.g. MB or MB/PUR.")
  .max(20, "Keep the prefix short (up to 20 letters).")
  .regex(/^[A-Za-z0-9/-]+$/, "Use only letters, numbers, / and -.");

export const firmFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, "Please enter a short code, e.g. MB.")
      .max(6, "Keep the code to 6 letters or fewer.")
      .regex(/^[A-Za-z0-9]+$/, "Use only letters and numbers.")
      .transform((v) => v.toUpperCase()),
    shortName: z.string().trim().min(2, "Please enter the short name, e.g. Branch 2.").max(60),
    legalName: z.string().trim().min(3, "Please enter the legal name as it should print on invoices.").max(200),
    ownerName: optionalText,
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .transform((v) => v || null)
      .nullable()
      .optional(),
    stateCode: z.string().trim().optional(),
    address: z.string().trim().min(5, "Please enter the billing address.").max(400),
    /** For the e-way bill file. */
    pincode: z
      .string()
      .trim()
      .transform((v) => v.replace(/\s/g, "") || null)
      .nullable()
      .optional()
      .refine((v) => !v || /^[1-9][0-9]{5}$/.test(v), "The PIN code has 6 digits, e.g. 413102."),
    phone: optionalText,
    email: z
      .string()
      .trim()
      .transform((v) => v || null)
      .nullable()
      .optional()
      .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "That email doesn't look right."),
    salesPrefix: prefix,
    purchasePrefix: prefix,
    deliveryPrefix: prefix,
    expensePrefix: prefix,
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.gstin) {
      const p = gstinProblem(v.gstin);
      if (p) ctx.addIssue({ code: "custom", path: ["gstin"], message: p });
    } else if (!v.stateCode || !stateByCode(v.stateCode)) {
      ctx.addIssue({ code: "custom", path: ["stateCode"], message: "Please choose the state (or enter the GSTIN)." });
    }
  })
  .transform((v) => ({ ...v, stateCode: stateFromGstin(v.gstin) ?? v.stateCode ?? "27" }));

export type FirmFormInput = z.input<typeof firmFormSchema>;
export type FirmFormValues = z.output<typeof firmFormSchema>;

/** Suggested prefixes for a new firm with this code. */
export function suggestedPrefixes(code: string) {
  const c = code.trim().toUpperCase() || "F1";
  return { salesPrefix: c, purchasePrefix: `${c}/PUR`, deliveryPrefix: `${c}/DN`, expensePrefix: `${c}/EXP` };
}

/** "Firm: Branch 2" label, or the group view. */
export const GROUP_VIEW = "all";
export const groupViewLabel = "All firms (group view)";
