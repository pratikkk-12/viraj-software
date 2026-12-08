"use client";

import { Plus, Trash2 } from "lucide-react";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NEW_MODES, PAYMENT_MODES, paymentLinesProblem, type PaymentLine, type PaymentMode } from "@/lib/payment-modes";
import { formatINRShort } from "@/lib/pricing";
import { rupeesToPaise } from "@/lib/trade/calc";
import { cn } from "@/lib/utils";

export interface PaymentRow {
  key: string;
  mode: PaymentMode;
  amount: string;
  bankAccountId: string;
  reference: string;
}

export const newPaymentRow = (amount = "", bankAccountId = ""): PaymentRow => ({ key: Math.random().toString(36).slice(2), mode: "CASH", amount, bankAccountId, reference: "" });

/** Rows with an amount, as sent to the server (paise, integers). */
export function rowsToLines(rows: PaymentRow[]): PaymentLine[] {
  return rows
    .filter((r) => r.amount.trim() !== "")
    .map((r) => ({
      mode: r.mode,
      amountPaise: rupeesToPaise(r.amount) ?? NaN,
      bankAccountId: PAYMENT_MODES[r.mode].bank === "required" ? r.bankAccountId || null : null,
      reference: PAYMENT_MODES[r.mode].reference === "none" ? null : r.reference.trim() || null,
    }));
}

/** The plain reason these rows can't be saved (or null). `totalPaise`: the most that may be received. */
export function rowsProblem(rows: PaymentRow[], totalPaise: number | null): string | null {
  const lines = rowsToLines(rows);
  for (const [n, l] of lines.entries()) if (!Number.isInteger(l.amountPaise)) return `${lines.length > 1 ? `Payment row ${n + 1}: ` : ""}the amount doesn't look right (example: 30000 or 30000.50).`;
  const problem = paymentLinesProblem(lines);
  if (problem) return problem;
  const sum = lines.reduce((a, l) => a + l.amountPaise, 0);
  if (totalPaise != null && sum > totalPaise) return `That's more than the bill. Only ${formatINRShort(totalPaise)} is due.`;
  return null;
}

/**
 * Payment rows: one bill paid in parts, by different payment modes. Big mode buttons, the amount,
 * the bank account (not for Cash) and the reference. "Received ₹60,000 · Balance due ₹18,000" updates
 * as you type; "Pay the rest" fills what's left into a row.
 */
export function PaymentRows({
  rows,
  onChange,
  totalPaise,
  bankOptions,
  disabled,
  paying,
}: {
  rows: PaymentRow[];
  onChange: (rows: PaymentRow[]) => void;
  /** The most that can be received (the bill total, or what is still due). Null while unknown. */
  totalPaise: number | null;
  bankOptions: { id: string; label: string }[];
  disabled?: boolean;
  /** Money paid out (salary, advance): "Paid ₹X · Left to pay ₹Y" instead of received and balance due. */
  paying?: boolean;
}) {
  const set = (k: string, p: Partial<PaymentRow>) => onChange(rows.map((r) => (r.key === k ? { ...r, ...p } : r)));
  const received = rows.reduce((a, r) => a + (rupeesToPaise(r.amount) ?? 0), 0);
  const due = totalPaise == null ? null : totalPaise - received;
  const firstBank = bankOptions[0]?.id ?? "";
  const payRest = (k: string) => {
    if (totalPaise == null) return;
    const others = rows.filter((r) => r.key !== k).reduce((a, r) => a + (rupeesToPaise(r.amount) ?? 0), 0);
    const rest = Math.max(0, totalPaise - others);
    set(k, { amount: rest ? String(rest / 100) : "" });
  };
  return (
    <div className="flex flex-col gap-3">
      {rows.map((r, n) => {
        const m = PAYMENT_MODES[r.mode];
        return (
          <div key={r.key} className="flex flex-col gap-3 rounded-xl border p-3">
            <div role="radiogroup" aria-label={`Payment mode, row ${n + 1}`} className="grid grid-cols-4 gap-2">
              {NEW_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={r.mode === mode}
                  disabled={disabled}
                  onClick={() => set(r.key, { mode, bankAccountId: PAYMENT_MODES[mode].bank === "required" ? r.bankAccountId || firstBank : "", reference: PAYMENT_MODES[mode].reference === "none" ? "" : r.reference })}
                  className={cn("h-12 rounded-xl border text-base font-semibold transition", r.mode === mode ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary")}
                >
                  {PAYMENT_MODES[mode].label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Amount (₹)" required>
                {(p) => (
                  <div className="flex gap-2">
                    <Input {...p} inputMode="decimal" value={r.amount} disabled={disabled} onChange={(e) => set(r.key, { amount: e.target.value })} className="min-w-0" />
                    {totalPaise != null ? (
                      <Button type="button" variant="outline" className="h-11 shrink-0" disabled={disabled} onClick={() => payRest(r.key)}>
                        Pay the rest
                      </Button>
                    ) : null}
                  </div>
                )}
              </Field>
              {m.bank === "required" ? (
                <Field label="Bank account" required>
                  {(p) => (
                    <select {...p} value={r.bankAccountId} disabled={disabled} onChange={(e) => set(r.key, { bankAccountId: e.target.value })} className="h-11 min-w-0 rounded-xl border bg-card px-3 text-base">
                      <option value="">{bankOptions.length ? "Choose…" : "No bank account yet (Settings > Firms)"}</option>
                      {bankOptions.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              ) : null}
              {m.reference !== "none" ? (
                <Field label={m.referenceLabel} required={m.reference === "required"} optional={m.reference === "optional"}>
                  {(p) => <Input {...p} value={r.reference} disabled={disabled} onChange={(e) => set(r.key, { reference: e.target.value })} maxLength={60} />}
                </Field>
              ) : null}
            </div>
            {rows.length > 1 ? (
              <Button type="button" variant="ghost" size="sm" className="self-end" disabled={disabled} onClick={() => onChange(rows.filter((x) => x.key !== r.key))}>
                <Trash2 aria-hidden /> Remove this row
              </Button>
            ) : null}
          </div>
        );
      })}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="outline" className="h-11 self-start" disabled={disabled || rows.length >= 10} onClick={() => onChange([...rows, newPaymentRow()])}>
          <Plus aria-hidden /> Add another mode
        </Button>
        {totalPaise != null ? (
          <p className={cn("text-base font-medium", due != null && due < 0 ? "text-destructive" : "")} aria-live="polite">
            {paying
              ? `Paid ${formatINRShort(received)} · ${due != null && due <= 0 ? (due === 0 ? "All paid" : `${formatINRShort(-due)} too much`) : `Left to pay ${formatINRShort(due ?? 0)}`}`
              : `Received ${formatINRShort(received)} · ${due != null && due <= 0 ? (due === 0 ? "Fully paid" : `${formatINRShort(-due)} more than due`) : `Balance due ${formatINRShort(due ?? 0)}`}`}
          </p>
        ) : null}
      </div>
    </div>
  );
}
