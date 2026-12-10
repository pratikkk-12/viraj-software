"use client";

import { Loader2, Send, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { moveClaimAction } from "@/lib/actions/service-money";
import { rupeesToPaise } from "@/lib/trade/calc";

/** Draft → Mark sent → Settled (credit from the maker, its credit note number). */
export function ClaimActions({ id, status, costPaise }: { id: string; status: string; costPaise: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [credit, setCredit] = useState(String(costPaise / 100));
  const [cn, setCn] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (status === "SETTLED") return null;
  const go = (to: "SENT" | "SETTLED") =>
    start(async () => {
      setError(null);
      const r = await moveClaimAction(id, to, to === "SETTLED" ? { creditPaise: rupeesToPaise(credit) ?? 0, makerCreditNoteNo: cn || null } : {});
      if (!r.ok) return setError(r.message);
      toast.success(to === "SENT" ? `${r.data.claimNo} marked sent` : `${r.data.claimNo} settled`);
      router.refresh();
    });
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      {status === "DRAFT" ? (
        <Button size="lg" className="self-start" disabled={pending} onClick={() => go("SENT")}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Mark sent to the maker
        </Button>
      ) : null}
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Credit from the maker (₹)" required className="w-48">
          {(f) => <Input {...f} inputMode="decimal" value={credit} onChange={(e) => setCredit(e.target.value)} />}
        </Field>
        <Field label="Maker's credit note no" optional className="w-48">
          {(f) => <Input {...f} value={cn} maxLength={40} onChange={(e) => setCn(e.target.value)} />}
        </Field>
        <Button variant="outline" disabled={pending} onClick={() => go("SETTLED")}>
          <Wallet aria-hidden /> Settled
        </Button>
      </div>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
