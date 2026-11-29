"use client";

import { Loader2, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { recordSalePaymentAction } from "@/lib/actions/sales";
import { formatINR } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { rupeesToPaise } from "@/lib/trade/calc";

/** Money received later for this sale: cash, UPI or bank (never more than what is left). */
export function PaymentPanel({ saleId, leftPaise }: { saleId: string; leftPaise: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<"CASH" | "UPI" | "BANK">("CASH");
  const [amount, setAmount] = useState(String(leftPaise / 100));
  const [ref, setRef] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Wallet className="size-5 text-primary" aria-hidden /> Record a payment
      </h2>
      <p className="text-sm text-muted-foreground">{formatINR(leftPaise)} left to pay.</p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Field label="How">
          {(p) => (
            <select {...p} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="h-11 rounded-xl border bg-card px-3 text-base">
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK">Bank transfer</option>
            </select>
          )}
        </Field>
        <Field label="Amount (₹)" required>
          {(p) => <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
        </Field>
        {mode !== "CASH" ? (
          <Field label={mode === "UPI" ? "UPI reference" : "UTR / reference"} required>
            {(p) => <Input {...p} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} />}
          </Field>
        ) : null}
      </div>
      {error ? <p className="font-medium text-destructive" role="alert">{error}</p> : null}
      <Button
        className="self-start"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const paise = rupeesToPaise(amount);
            if (!paise) return setError("Please enter the amount received.");
            const r = await recordSalePaymentAction(saleId, { mode, amountPaise: paise, reference: ref || null }, key);
            if (!r.ok) return setError(r.message);
            setKey(newRequestKey());
            toast.success("Payment recorded");
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Wallet aria-hidden />}
        {pending ? "Saving…" : error ? "Retry" : "Record payment"}
      </Button>
    </section>
  );
}
