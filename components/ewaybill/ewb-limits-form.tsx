"use client";

import { Loader2, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, FormSection } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveEwbLimitsAction } from "@/lib/actions/ewaybill";
import { INDIAN_STATES } from "@/lib/india";

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 10);

/** Settings > E-way bill: the limit between states, and each state's own limit within it. */
export function EwbLimitsForm({ interStateRupees, states }: { interStateRupees: number; states: { stateCode: string; rupees: number }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [inter, setInter] = useState(String(interStateRupees));
  const [rows, setRows] = useState(states.map((s) => ({ stateCode: s.stateCode, rupees: String(s.rupees) })));
  const [error, setError] = useState<string | null>(null);
  const save = () =>
    start(async () => {
      setError(null);
      if (rows.some((r) => !r.stateCode || !r.rupees)) return setError("Please choose a state and enter an amount on every line.");
      const r = await saveEwbLimitsAction({ interStateRupees: Number(inter || 0), states: rows.map((x) => ({ stateCode: x.stateCode, rupees: Number(x.rupees) })) });
      if (!r.ok) return setError(r.message);
      toast.success("E-way bill limits saved. They apply to bills saved from now on.");
      router.refresh();
    });
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <FormSection title="Between states" description="An e-way bill is needed when the goods value (taxable value + GST) is more than this and the seller and buyer are in different states.">
        <Field label="Limit between states (₹)" required className="sm:max-w-xs">
          {(p) => <Input {...p} inputMode="numeric" value={inter} onChange={(e) => setInter(digits(e.target.value))} />}
        </Field>
      </FormSection>
      <FormSection title="Within one state" description="Each state sets its own limit for moves inside it. States not listed use the limit between states.">
        <ul className="flex flex-col gap-2">
          {rows.map((r, i) => (
            <li key={i} className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium">
                State
                <select value={r.stateCode} onChange={(e) => setRows(rows.map((x, n) => (n === i ? { ...x, stateCode: e.target.value } : x)))} className="h-11 rounded-xl border bg-card px-3 text-base">
                  <option value="">Choose…</option>
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex w-40 flex-col gap-1 text-sm font-medium">
                Limit (₹)
                <Input inputMode="numeric" value={r.rupees} onChange={(e) => setRows(rows.map((x, n) => (n === i ? { ...x, rupees: digits(e.target.value) } : x)))} />
              </label>
              <Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Remove this state" onClick={() => setRows(rows.filter((_, n) => n !== i))}>
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
        <Button type="button" variant="outline" className="h-11 self-start" onClick={() => setRows([...rows, { stateCode: "", rupees: "50000" }])}>
          <Plus aria-hidden /> Add a state
        </Button>
      </FormSection>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="button" size="lg" className="self-start" disabled={pending} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}
