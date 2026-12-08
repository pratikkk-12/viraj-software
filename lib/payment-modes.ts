/**
 * Payment modes for money received (receipts) and money paid out (salary, advances, incentives).
 * Pure: used by forms, writers, PDFs and tests.
 *
 * To add a mode (e.g. Cheque), add ONE line to PAYMENT_MODES:
 *   CHEQUE: { label: "Cheque", group: "Bank", bank: "required", reference: "required", referenceLabel: "Cheque number" },
 */

export type ModeGroup = "Cash" | "UPI" | "Bank";

interface ModeInfo {
  label: string;
  /** Dashboard grouping: Cash, UPI or Bank. */
  group: ModeGroup;
  /** Which of the firm's bank accounts got the money. */
  bank: "required" | "none";
  reference: "required" | "optional" | "none";
  referenceLabel: string;
}

/** Offered for new entries, in this order. */
export const PAYMENT_MODES = {
  CASH: { label: "Cash", group: "Cash", bank: "none", reference: "none", referenceLabel: "" },
  UPI: { label: "UPI", group: "UPI", bank: "required", reference: "optional", referenceLabel: "UPI reference" },
  RTGS: { label: "RTGS", group: "Bank", bank: "required", reference: "required", referenceLabel: "UTR number" },
  NEFT: { label: "NEFT", group: "Bank", bank: "required", reference: "required", referenceLabel: "UTR number" },
} as const satisfies Record<string, ModeInfo>;

/** Entries moved from before split payments. Shown, never offered for new entries. */
export const OLD_MODES = {
  OLD_BANK: { label: "Bank transfer (old entry)", group: "Bank", bank: "none", reference: "optional", referenceLabel: "Reference" },
  OLD_CHEQUE: { label: "Cheque (old entry)", group: "Bank", bank: "none", reference: "optional", referenceLabel: "Cheque number" },
} as const satisfies Record<string, ModeInfo>;

export type PaymentMode = keyof typeof PAYMENT_MODES;
export type AnyMode = PaymentMode | keyof typeof OLD_MODES;
export const NEW_MODES = Object.keys(PAYMENT_MODES) as PaymentMode[];
export const MODE_GROUPS: ModeGroup[] = ["Cash", "UPI", "Bank"];

const ALL: Record<string, ModeInfo> = { ...PAYMENT_MODES, ...OLD_MODES };

export function modeInfo(mode: string): ModeInfo | null {
  return ALL[mode] ?? null;
}

export function modeLabel(mode: string): string {
  return ALL[mode]?.label ?? mode;
}

export function isNewMode(mode: string): mode is PaymentMode {
  return mode in PAYMENT_MODES;
}

/** One payment row as typed on a form or sent to a writer. */
export interface PaymentLine {
  mode: string;
  amountPaise: number;
  bankAccountId?: string | null;
  reference?: string | null;
}

/** "SBI Current ••4417": what everyone sees of a bank account. Never the full number. */
export function bankLabel(a: { nickname: string; accountNo: string }): string {
  const digits = a.accountNo.replace(/\D/g, "");
  return digits.length >= 4 ? `${a.nickname} ••${digits.slice(-4)}` : a.nickname;
}

/** The plain reason a set of payment rows can't be saved, or null. Checked on the form and again in the writer. */
export function paymentLinesProblem(lines: PaymentLine[]): string | null {
  for (const [n, l] of lines.entries()) {
    const row = lines.length > 1 ? `Payment row ${n + 1}: ` : "";
    if (!isNewMode(l.mode)) return `${row}please choose the payment mode.`;
    const m = PAYMENT_MODES[l.mode];
    if (!Number.isInteger(l.amountPaise) || l.amountPaise <= 0) return `${row}please enter the amount.`;
    if (m.bank === "required" && !l.bankAccountId) return `${row}please choose which bank account got the ${m.label} payment.`;
    if (m.bank === "none" && l.bankAccountId) return `${row}${m.label} doesn't go into a bank account. Remove the bank account.`;
    if (m.reference === "required" && !l.reference?.trim()) return `${row}please enter the ${m.referenceLabel} for ${m.label}.`;
    if (m.reference === "none" && l.reference?.trim()) return `${row}${m.label} has no reference number.`;
    if ((l.reference ?? "").trim().length > 60) return `${row}the reference is too long (60 characters at most).`;
  }
  return null;
}

/** Sum in paise (integers, so exact). */
export function linesTotal(lines: Pick<PaymentLine, "amountPaise">[]): number {
  return lines.reduce((a, l) => a + l.amountPaise, 0);
}
