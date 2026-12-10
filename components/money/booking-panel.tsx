"use client";

import { Loader2, PiggyBank, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { newPaymentRow, PaymentRows, rowsProblem, rowsToLines, type PaymentRow } from "@/components/payments/payment-rows";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { refundBookingAction, takeBookingAction } from "@/lib/actions/money";
import { formatDate } from "@/lib/format";
import { formatINRShort } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";

interface FirmBooking {
  firmId: string;
  firm: string;
  balancePaise: number;
  banks: { id: string; label: string }[];
  entries: { id: string; kind: string; amountPaise: number; date: string; forWhat: string | null; by: string | null }[];
}
const KIND: Record<string, string> = { TAKEN: "Booking amount taken", KEPT_FROM_CANCEL: "Kept from a cancelled bill", KEPT_FROM_RETURN: "Kept from a return", USED: "Used on a bill", REFUND: "Refunded" };

/** On a customer: booking balance per firm, "Take booking amount" and "Refund booking amount". */
export function BookingPanel({ customerId, firms, canTake, canRefund }: { customerId: string; firms: FirmBooking[]; canTake: boolean; canRefund: boolean }) {
  if (!firms.length) return null;
  if (!canTake && firms.every((f) => !f.entries.length)) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <PiggyBank className="size-5 text-primary" aria-hidden /> Booking amount
      </h2>
      {firms.map((f) => (
        <FirmCard key={f.firmId} customerId={customerId} f={f} canTake={canTake} canRefund={canRefund} />
      ))}
    </section>
  );
}

function FirmCard({ customerId, f, canTake, canRefund }: { customerId: string; f: FirmBooking; canTake: boolean; canRefund: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<null | "take" | "refund">(null);
  const [text, setText] = useState("");
  const [rows, setRows] = useState<PaymentRow[]>(() => [newPaymentRow()]);
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => (setMode(null), setText(""), setRows([newPaymentRow()]), setError(null));
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{f.firm}</p>
        <p className="text-xl font-semibold">{formatINRShort(f.balancePaise)}</p>
      </div>
      {f.entries.length ? (
        <ul className="flex flex-col gap-1 text-sm">
          {f.entries.map((e) => (
            <li key={e.id} className="flex justify-between gap-2">
              <span className="text-muted-foreground">
                {formatDate(e.date)} · {KIND[e.kind] ?? e.kind}
                {e.forWhat ? `: ${e.forWhat}` : ""}
              </span>
              <span className="font-medium">
                {e.amountPaise > 0 ? "+" : "−"}
                {formatINRShort(Math.abs(e.amountPaise))}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {mode === null ? (
        <div className="flex flex-wrap gap-2">
          {canTake ? (
            <Button variant="outline" onClick={() => setMode("take")}>
              <PiggyBank aria-hidden /> Take booking amount
            </Button>
          ) : null}
          {canRefund && f.balancePaise > 0 ? (
            <Button variant="outline" onClick={() => setMode("refund")}>
              <Undo2 aria-hidden /> Refund booking amount
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border p-3">
          <Field label={mode === "take" ? "What is it for?" : "Why is it refunded?"} required>
            {(p) => <Input {...p} value={text} maxLength={200} placeholder={mode === "take" ? "Rotavator 7 ft, delivery after harvest" : "Customer changed his mind"} onChange={(e) => setText(e.target.value)} />}
          </Field>
          <PaymentRows rows={rows} onChange={setRows} totalPaise={mode === "refund" ? f.balancePaise : null} bankOptions={f.banks} disabled={pending} paying={mode === "refund"} />
          {error ? (
            <p className="font-medium text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const lines = rowsToLines(rows);
                  if (!lines.length) return setError("Please enter the amount.");
                  const problem = rowsProblem(rows, mode === "refund" ? f.balancePaise : null);
                  if (problem) return setError(problem);
                  const r = mode === "take" ? await takeBookingAction(f.firmId, customerId, text, lines, key) : await refundBookingAction(f.firmId, customerId, text, lines, key);
                  if (!r.ok) return setError(r.message);
                  setKey(newRequestKey());
                  toast.success(`${"receiptNo" in r.data ? `Receipt ${r.data.receiptNo}` : `Refund ${r.data.refundNo}`} saved · booking balance ${formatINRShort(r.data.balancePaise)}`);
                  close();
                  router.refresh();
                })
              }
            >
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {mode === "take" ? "Save booking amount" : "Save refund"}
            </Button>
            <Button variant="ghost" disabled={pending} onClick={close}>
              Back
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
