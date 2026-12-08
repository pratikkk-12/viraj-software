"use client";

import { Loader2, Save, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, FormSection } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveEmployeeAction } from "@/lib/actions/payroll";
import { JOBS } from "@/lib/payroll";
import { rupeesToPaise } from "@/lib/trade/calc";

interface Init {
  firmId: string;
  name: string;
  mobile: string;
  job: string;
  salary: string;
  joinedOn: string;
  isActive: boolean;
  userId: string;
}

/** Settings > Employees: add or change. The salary field only shows with Payroll (and only then is it saved). */
export function EmployeeForm({ id, initial, firms, users, canPay }: { id: string | null; initial: Init; firms: { id: string; shortName: string }[]; users: { id: string; name: string }[]; canPay: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Init>(k: K, x: Init[K]) => setV((o) => ({ ...o, [k]: x }));
  const save = () =>
    start(async () => {
      setError(null);
      const salaryPaise = canPay ? rupeesToPaise(v.salary || "0") : null;
      if (canPay && salaryPaise == null) return setError("Please enter the monthly salary, e.g. 18000.");
      const r = await saveEmployeeAction(id, { firmId: v.firmId, name: v.name, mobile: v.mobile || null, job: v.job, salaryPaise, joinedOn: v.joinedOn || null, isActive: v.isActive, userId: v.userId || null });
      if (!r.ok) return setError(r.message);
      toast.success(id ? "Employee saved" : `${v.name} added`);
      router.push(`/settings/employees/${r.data.id}`);
      router.refresh();
    });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <FormSection title="Employee" icon={<UserRound className="size-5" />}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" required className="sm:col-span-2">
            {(p) => <Input {...p} value={v.name} maxLength={120} onChange={(e) => set("name", e.target.value)} />}
          </Field>
          <Field label="Firm" required>
            {(p) => (
              <select {...p} value={v.firmId} onChange={(e) => set("firmId", e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                {firms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.shortName}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Job" required>
            {(p) => (
              <select {...p} value={v.job} onChange={(e) => set("job", e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                {Object.entries(JOBS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Mobile" optional>
            {(p) => <Input {...p} type="tel" inputMode="numeric" value={v.mobile} maxLength={14} onChange={(e) => set("mobile", e.target.value)} />}
          </Field>
          <Field label="Joined on" optional>
            {(p) => <Input {...p} type="date" value={v.joinedOn} onChange={(e) => set("joinedOn", e.target.value)} />}
          </Field>
          {canPay ? (
            <Field label="Monthly salary (₹)" required helper="Pre-filled on Pay salary; it can be changed there">
              {(p) => <Input {...p} inputMode="decimal" value={v.salary} onChange={(e) => set("salary", e.target.value)} />}
            </Field>
          ) : null}
          <Field label="Signs in as" optional helper="Most service men don't sign in">
            {(p) => (
              <select {...p} value={v.userId} onChange={(e) => set("userId", e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                <option value="">Doesn&apos;t sign in</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <label className="flex min-h-11 items-center gap-3 sm:col-span-2">
            <input type="checkbox" className="size-5" checked={v.isActive} onChange={(e) => set("isActive", e.target.checked)} />
            Active (works here now)
          </label>
        </div>
      </FormSection>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button size="lg" className="self-start" disabled={pending} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
        {pending ? "Saving…" : id ? "Save employee" : "Add employee"}
      </Button>
    </div>
  );
}
