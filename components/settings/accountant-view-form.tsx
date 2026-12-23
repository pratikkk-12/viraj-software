"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setAccountantCostPctAction } from "@/lib/actions/accountant-view";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const pctText = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, "")}%`;

/** Settings > Accountant view: the % and the list of changes. */
export function AccountantViewForm({ initial }: { initial: { pct: number; changes: { id: number; oldPct: number; newPct: number; byName: string; at: string }[] } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [pct, setPct] = useState(String(initial.pct));
  const [error, setError] = useState<string | null>(null);
  const save = () =>
    start(async () => {
      setError(null);
      const r = await setAccountantCostPctAction(pct);
      if (!r.ok) return setError(r.message);
      toast.success(r.data.changed ? `Saved: ${pctText(Number(r.data.pct))}` : "No change");
      router.refresh();
    });
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <form
        className="flex flex-col gap-3 rounded-2xl border bg-card p-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Label htmlFor="acc-pct" className="text-base">
          Add this % to costs in the Accountant&apos;s login
        </Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input id="acc-pct" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} className="h-12 w-32 text-lg" aria-describedby="acc-help" />
          <span className="text-lg">%</span>
          <Button type="submit" size="lg" className="h-12" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
        <p id="acc-help" className="text-sm text-muted-foreground">
          Only the Accountant login sees this. Real costs stay in the database, on every bill, in GST and e-invoice files, and in the CA login. Changing the % changes every cost the Accountant sees straight away.
        </p>
        <p className="text-sm text-muted-foreground">Any number from 0 to 50, decimals allowed. 0 shows the real costs.</p>
        {error ? (
          <p className="text-sm font-medium text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </form>
      <section className="rounded-2xl border bg-card p-4">
        <h2 className="mb-2 font-semibold">Changes</h2>
        {initial.changes.length ? (
          <ul className="flex flex-col divide-y text-sm">
            {initial.changes.map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2">
                <span>
                  {pctText(c.oldPct)} → <strong>{pctText(c.newPct)}</strong>
                </span>
                <span className="text-muted-foreground">
                  {c.byName} · {when(c.at)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Not changed yet. It starts at 10%.</p>
        )}
      </section>
    </div>
  );
}
