"use client";

import { AlertTriangle, CheckCircle2, Link2, Loader2, RefreshCw, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dispatchInterfirmAction, retryInterfirmLinkAction } from "@/lib/actions/interfirm";
import { newRequestKey } from "@/lib/request-key-client";

/** "Linked: both firms match" or "Linking failed: retry". */
export function LinkChip({ saleId, status, error, canRetry }: { saleId: string; status: "OK" | "FAILED" | null; error: string | null; canRetry: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [key] = useState(newRequestKey);
  if (status === "OK")
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-sm font-medium text-emerald-800" data-testid="link-chip">
        <Link2 className="size-4" aria-hidden /> Linked: both firms match
      </span>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-2" data-testid="link-chip">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-sm font-medium text-red-700" title={error ?? undefined}>
        <AlertTriangle className="size-4" aria-hidden /> Linking failed
      </span>
      {canRetry ? (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await retryInterfirmLinkAction(saleId, key);
              if (!r.ok) return void toast.error(r.message);
              toast.success(`Linked purchase ${r.data.purchaseNo} made`);
              router.refresh();
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />} Retry
        </Button>
      ) : null}
    </span>
  );
}

/** Dispatch: units move from the seller's Available to In transit for the buyer. */
export function DispatchPanel({ saleId, buyer }: { saleId: string; buyer: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [vehicleNo, setVehicleNo] = useState("");
  const [driverName, setDriverName] = useState("");
  const [deliveryNo, setDeliveryNo] = useState("");
  const [key] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="flex flex-col gap-4 rounded-2xl border bg-card p-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Truck className="size-5 text-primary" aria-hidden /> Dispatch to {buyer}
      </h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Field label="Vehicle no." optional>
          {(p) => <Input {...p} value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value.toUpperCase())} maxLength={20} placeholder="MH 42 AB 1234" />}
        </Field>
        <Field label="Driver name" optional>
          {(p) => <Input {...p} value={driverName} onChange={(e) => setDriverName(e.target.value)} maxLength={60} />}
        </Field>
        <Field label="Delivery note no." optional helper="Empty: the next number">
          {(p) => <Input {...p} value={deliveryNo} onChange={(e) => setDeliveryNo(e.target.value)} maxLength={40} />}
        </Field>
      </div>
      {error ? <p className="font-medium text-destructive" role="alert">{error}</p> : null}
      <Button
        className="self-start"
        size="lg"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await dispatchInterfirmAction(saleId, { vehicleNo, driverName, deliveryNo }, key);
            if (!r.ok) return setError(r.message);
            toast.success(`Dispatched (${r.data.deliveryNo})`);
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Truck aria-hidden />}
        {pending ? "Saving…" : error ? "Retry" : "Dispatch"}
      </Button>
    </section>
  );
}

/** Paid, Part paid or Unpaid (never colour alone: the word is the chip). */
export function PayChip({ status }: { status: "Paid" | "Part paid" | "Unpaid" }) {
  const cls = status === "Paid" ? "bg-emerald-100 text-emerald-900" : status === "Part paid" ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-900";
  return <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${cls}`}>{status}</span>;
}

export function ReceivedChip({ got, sent }: { got: number; sent: number }) {
  const done = got >= sent;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm font-medium ${done ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-sky-200 bg-sky-50 text-sky-800"}`}>
      {done ? <CheckCircle2 className="size-4" aria-hidden /> : <Truck className="size-4" aria-hidden />}
      {got} of {sent} received
    </span>
  );
}
