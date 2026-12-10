"use client";

import { FileText, Loader2, Receipt, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { makeClaimAction, makeServiceBillAction, setPartPaysAction } from "@/lib/actions/service-money";
import { formatINRShort } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { PART_PAYS } from "@/lib/service";
import { rupeesToPaise } from "@/lib/trade/calc";
import type { VisitDetail } from "@/lib/service-data";

/** On a visit: parts used (Free or Customer pays), Make service bill, Make claim. */
export function VisitParts({ visitId, p }: { visitId: string; p: VisitDetail["parts"] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [change, setChange] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [billing, setBilling] = useState(false);
  const [charge, setCharge] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  if (!p.list.length && !p.canBill && !p.bill) return null;
  const run = (fn: () => Promise<{ ok: boolean; message?: string } & Record<string, unknown>>, done: string) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) return setError(r.message ?? "That couldn't be saved.");
      setKey(newRequestKey());
      toast.success(done);
      setChange(null);
      setReason("");
      setBilling(false);
      router.refresh();
    });
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <h2 className="text-lg font-semibold">Parts used</h2>
      {p.list.length ? (
        <ul className="flex flex-col gap-2">
          {p.list.map((x) => (
            <li key={x.id} className="flex flex-col gap-2 rounded-xl border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {x.qty} × {x.name} <span className="text-muted-foreground">({x.mr})</span>
                </span>
                <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${x.pays === "FREE" ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>{PART_PAYS[x.pays]}</span>
              </div>
              {x.changeReason ? (
                <p className="text-sm text-muted-foreground">
                  Changed{x.changedBy ? ` by ${x.changedBy}` : ""}: {x.changeReason}
                </p>
              ) : null}
              {p.canChange ? (
                change === x.id ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <Field label={`Why make it ${x.pays === "FREE" ? "Customer pays" : "Free (warranty)"}?`} required className="min-w-56 flex-1">
                      {(f) => <Input {...f} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />}
                    </Field>
                    <Button disabled={pending} onClick={() => run(() => setPartPaysAction(x.id, x.pays === "FREE" ? "CUSTOMER" : "FREE", reason), "Changed")}>
                      Save
                    </Button>
                    <Button variant="ghost" onClick={() => setChange(null)}>
                      Back
                    </Button>
                  </div>
                ) : (
                  <Button variant="outline" size="sm" className="self-start" onClick={() => setChange(x.id)}>
                    Change to {x.pays === "FREE" ? "Customer pays" : "Free (warranty)"}
                  </Button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No parts used.</p>
      )}
      {p.bill ? (
        <p className="text-sm">
          Service bill{" "}
          <Link href={`/sales/${p.bill.id}`} className="font-mono font-semibold text-primary underline">
            {p.bill.invoiceNo}
          </Link>
          {p.bill.totalPaise != null ? ` · ${formatINRShort(p.bill.totalPaise)}` : ""}
        </p>
      ) : null}
      {p.claim ? (
        <p className="text-sm">
          Claim to the maker{" "}
          <Link href={`/warranty/claims/${p.claim.id}`} className="font-mono font-semibold text-primary underline">
            {p.claim.claimNo}
          </Link>{" "}
          · {p.claim.status === "DRAFT" ? "Draft" : p.claim.status === "SENT" ? "Sent" : "Settled"}
        </p>
      ) : null}
      {billing ? (
        <div className="flex flex-col gap-3 rounded-xl border p-3">
          <p className="text-sm text-muted-foreground">A GST tax invoice for the Customer pays parts at their selling price{p.list.some((x) => x.pays === "CUSTOMER") ? "" : " (none on this visit)"}, plus a service charge if any. The parts were already taken out of stock by the visit.</p>
          <Field label="Service charge before GST (₹)" optional className="sm:max-w-xs">
            {(f) => <Input {...f} inputMode="decimal" value={charge} onChange={(e) => setCharge(e.target.value)} />}
          </Field>
          <div className="flex gap-2">
            <Button disabled={pending} onClick={() => run(() => makeServiceBillAction(visitId, { serviceChargePaise: rupeesToPaise(charge) ?? 0 }, key), "Service bill saved")}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Receipt aria-hidden />} Save service bill
            </Button>
            <Button variant="ghost" onClick={() => setBilling(false)}>
              Back
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {!billing && (p.canBill || p.canClaim) ? (
        <div className="flex flex-wrap gap-2">
          {p.canBill ? (
            <Button variant="outline" onClick={() => setBilling(true)}>
              <FileText aria-hidden /> Make service bill
            </Button>
          ) : null}
          {p.canClaim ? (
            <Button variant="outline" disabled={pending} onClick={() => run(() => makeClaimAction(visitId, key), "Claim saved as Draft")}>
              <ShieldCheck aria-hidden /> Make claim
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
