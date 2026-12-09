"use client";

import { Loader2, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { newPaymentRow, PaymentRows, rowsProblem, rowsToLines, type PaymentRow } from "@/components/payments/payment-rows";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { receiveCranePaymentAction } from "@/lib/actions/crane";
import { receivePaymentAction } from "@/lib/actions/receipts";
import { formatINRShort } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { todayInIndia } from "@/lib/tickets";

/** "Receive payment" on a bill (or a crane job) with a balance due: the same payment rows as Save and deliver. */
export function PaymentPanel({ saleId, craneJobId, leftPaise, bankOptions }: { saleId?: string; craneJobId?: string; leftPaise: number; bankOptions: { id: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [rows, setRows] = useState<PaymentRow[]>(() => [newPaymentRow()]);
  const [receivedOn, setReceivedOn] = useState(todayInIndia());
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Wallet className="size-5 text-primary" aria-hidden /> Receive payment
      </h2>
      <p className="text-sm text-muted-foreground">Balance due {formatINRShort(leftPaise)}.</p>
      <PaymentRows rows={rows} onChange={setRows} totalPaise={leftPaise} bankOptions={bankOptions} disabled={pending} />
      <Field label="Received on" required className="sm:max-w-xs">
        {(p) => <Input {...p} type="date" value={receivedOn} max={todayInIndia()} onChange={(e) => setReceivedOn(e.target.value)} />}
      </Field>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        size="lg"
        className="self-start"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const lines = rowsToLines(rows);
            if (!lines.length) return setError("Please enter the amount received.");
            const problem = rowsProblem(rows, leftPaise);
            if (problem) return setError(problem);
            const r = craneJobId ? await receiveCranePaymentAction(craneJobId, lines, key, receivedOn) : await receivePaymentAction(saleId!, lines, key, receivedOn);
            if (!r.ok) return setError(r.message);
            setKey(newRequestKey());
            setRows([newPaymentRow()]);
            toast.success(`Receipt ${r.data.receiptNo} saved${r.data.duePaise > 0 ? ` · Balance due ${formatINRShort(r.data.duePaise)}` : " · Fully paid"}`);
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Wallet aria-hidden />}
        {pending ? "Saving…" : error ? "Retry" : "Save receipt"}
      </Button>
    </section>
  );
}
