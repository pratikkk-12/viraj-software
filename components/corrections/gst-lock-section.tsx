"use client";

import { Loader2, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { setGstFiledUpToAction } from "@/lib/actions/corrections";
import { monthLabel } from "@/lib/payroll";

/** Settings > Firms: "GST filed up to <month>". Nothing dated in a locked month can be added or corrected. */
export function GstLockSection({ firmId, current, canUnlock }: { firmId: string; current: string | null; canUnlock: boolean }) {
  const router = useRouter();
  const [month, setMonth] = useState(current ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const unlocking = !!current && (!month || month < current);
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Lock className="size-5 text-primary" aria-hidden /> GST filed up to
      </h2>
      <p className="text-sm text-muted-foreground">
        {current ? `Locked up to ${monthLabel(current)}.` : "No month is locked yet."} After a month is locked, nothing dated in it can be added, cancelled or corrected. Fixes go in an open month, with a credit note.
      </p>
      <Field label="GST filed up to (month)" className="sm:max-w-xs">
        {(p) => <Input {...p} type="month" value={month} onChange={(e) => setMonth(e.target.value)} />}
      </Field>
      {unlocking ? (
        canUnlock ? (
          <Field label="Why unlock this month?" required>
            {(p) => <Textarea {...p} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />}
          </Field>
        ) : (
          <p className="text-sm font-medium text-amber-900">Only the Owner can unlock a month whose GST is filed.</p>
        )
      ) : null}
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        className="self-start"
        disabled={pending || (unlocking && !canUnlock) || (month || null) === current}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await setGstFiledUpToAction(firmId, month || null, unlocking ? reason : null);
            if (!r.ok) return setError(r.message);
            setReason("");
            toast.success(month ? `GST filed up to ${monthLabel(month)}` : "No month locked");
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Lock aria-hidden />} Save
      </Button>
    </section>
  );
}
