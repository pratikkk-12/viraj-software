"use client";

import { Award, Banknote, Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useUrlFilters } from "@/components/common/filter-bar";
import { Field, FormSection } from "@/components/forms/field";
import { newPaymentRow, PaymentRows, rowsProblem, rowsToLines, type PaymentRow } from "@/components/payments/payment-rows";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addIncentiveAction, payOutPointsAction, savePointValueAction, saveIncentiveRuleAction, saveVisitPointsAction } from "@/lib/actions/incentives";
import { pointsText, suggestedPaise } from "@/lib/incentives";
import { linesTotal } from "@/lib/payment-modes";
import { formatINRShort } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { todayInIndia } from "@/lib/tickets";
import { rupeesToPaise } from "@/lib/trade/calc";

const SELECT = "h-11 rounded-xl border bg-card px-3 text-base";
const whole = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);

/** Whose points to show (kept in the address bar). */
export function EmployeeFilter({ employees, value }: { employees: { id: string; name: string; firm: string }[]; value: string }) {
  const { set, pending } = useUrlFilters();
  return (
    <label className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
      Employee:
      <select value={value} disabled={pending} onChange={(e) => set("employee", e.target.value || null)} className={SELECT}>
        <option value="">Everyone</option>
        {employees.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name} ({e.firm})
          </option>
        ))}
      </select>
    </label>
  );
}

/** Points added by the owner: employee, points and a reason. */
export function AddIncentiveForm({ employees }: { employees: { id: string; name: string; firm: string; job: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [emp, setEmp] = useState("");
  const [points, setPoints] = useState("");
  const [date, setDate] = useState(todayInIndia());
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const save = () =>
    start(async () => {
      setError(null);
      if (!emp) return setError("Please choose the employee.");
      const n = whole(points);
      if (!n) return setError("Please enter the points as a whole number, e.g. 1000.");
      const r = await addIncentiveAction({ employeeId: emp, points: n, date, reason }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`${pointsText(n)} added`);
      router.push(`/incentives?employee=${emp}`);
      router.refresh();
    });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <FormSection title="Points" icon={<Award className="size-5" />} description="Added to the employee's points balance now.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Employee" required className="sm:col-span-2">
            {(p) => (
              <select {...p} value={emp} disabled={pending} onChange={(e) => setEmp(e.target.value)} className={SELECT}>
                <option value="">Choose</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} · {e.job} · {e.firm}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Points" required>
            {(p) => <Input {...p} inputMode="numeric" value={points} disabled={pending} onChange={(e) => setPoints(e.target.value)} />}
          </Field>
          <Field label="Date" required>
            {(p) => <Input {...p} type="date" value={date} max={todayInIndia()} disabled={pending} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <Field label="Reason" required className="sm:col-span-2" helper="Example: Closed the 10-rotavator deal with Patil Farms">
            {(p) => <Input {...p} value={reason} maxLength={300} disabled={pending} onChange={(e) => setReason(e.target.value)} />}
          </Field>
        </div>
      </FormSection>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button size="lg" className="self-start" disabled={pending} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Award aria-hidden />}
        {pending ? "Saving…" : "Save points"}
      </Button>
    </div>
  );
}

/** "Pay out points": how many (up to the balance); the rupees are suggested from the value of 1 point and can be changed. */
export function PayOutForm({ employee, valuePaise, banks }: { employee: { id: string; name: string; balance: number }; valuePaise: number; banks: { id: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [points, setPoints] = useState(String(employee.balance));
  const [rupees, setRupees] = useState(String(suggestedPaise(employee.balance, valuePaise) / 100));
  const [date, setDate] = useState(todayInIndia());
  const amount = rupeesToPaise(rupees) ?? 0;
  const [rows, setRows] = useState<PaymentRow[]>(() => [newPaymentRow(rupees, "")]);
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const n = whole(points);
  const save = () =>
    start(async () => {
      setError(null);
      if (!n) return setError("Please enter how many points to pay out, as a whole number.");
      if (n > employee.balance) return setError(`${employee.name} has only ${pointsText(employee.balance)} to pay out.`);
      if (amount <= 0) return setError("Please enter the rupees to pay for these points.");
      const p = rowsProblem(rows, null);
      if (p) return setError(p);
      const lines = rowsToLines(rows);
      if (linesTotal(lines) !== amount) return setError(`The payment rows add up to ${formatINRShort(linesTotal(lines))}, but the amount to pay is ${formatINRShort(amount)}.`);
      const r = await payOutPointsAction({ employeeId: employee.id, points: n, amountPaise: amount, date, payments: lines }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`${pointsText(r.data.points)} paid out to ${employee.name}: ${formatINRShort(r.data.amountPaise)} (${r.data.expenseNo})`);
      router.push(`/incentives?employee=${employee.id}`);
      router.refresh();
    });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <FormSection title={employee.name} icon={<Award className="size-5" />} description="Paid-out points can't be undone.">
        <p className="mb-4">
          Points balance: <span className="text-3xl font-bold tabular-nums">{employee.balance.toLocaleString("en-IN")}</span>
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Points to pay out" required helper={`Up to ${pointsText(employee.balance)}`}>
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                value={points}
                disabled={pending}
                onChange={(e) => {
                  setPoints(e.target.value);
                  const v = whole(e.target.value);
                  const r = v ? String(suggestedPaise(v, valuePaise) / 100) : "";
                  setRupees(r);
                  setRows((rs) => (rs.length === 1 ? [{ ...rs[0], amount: r }] : rs));
                }}
              />
            )}
          </Field>
          <Field label="Rupees to pay (₹)" required helper={`Suggested ${formatINRShort(suggestedPaise(n ?? 0, valuePaise))} (1 point = ${formatINRShort(valuePaise)})`}>
            {(p) => <Input {...p} inputMode="decimal" value={rupees} disabled={pending} onChange={(e) => setRupees(e.target.value)} />}
          </Field>
          <Field label="Date" required>
            {(p) => <Input {...p} type="date" value={date} max={todayInIndia()} disabled={pending} onChange={(e) => setDate(e.target.value)} />}
          </Field>
        </div>
      </FormSection>
      <FormSection title="Paid by" icon={<Banknote className="size-5" />} description="Or add the points to a salary in Pay salary.">
        <PaymentRows rows={rows} onChange={setRows} totalPaise={amount} bankOptions={banks} disabled={pending} paying />
      </FormSection>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button size="lg" className="self-start" disabled={pending} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Banknote aria-hidden />}
        {pending ? "Saving…" : `Pay out ${n ? pointsText(n) : "points"}`}
      </Button>
    </div>
  );
}

type RuleItem = { id: string; name: string; model: string | null; rule: { points: number; isActive: boolean; fromDate: string; text: string } | null };

/** One product's points per unit sold; on or off, from a date. */
function RuleRow({ item, today }: { item: RuleItem; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [points, setPoints] = useState(item.rule ? String(item.rule.points) : "");
  const [on, setOn] = useState(item.rule?.isActive ?? true);
  const [from, setFrom] = useState(item.rule?.fromDate ?? today);
  const [error, setError] = useState<string | null>(null);
  const save = () =>
    start(async () => {
      setError(null);
      const n = whole(points || "0");
      if (n == null) return setError("Please enter the points per unit as a whole number, e.g. 500.");
      const r = await saveIncentiveRuleAction({ itemId: item.id, points: n, isActive: on, fromDate: from });
      if (!r.ok) return setError(r.message);
      toast.success(`Points for ${item.name} saved. Points already earned stay as they are.`);
      router.refresh();
    });
  return (
    <li className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{item.name}</span>
        {item.model ? <span className="text-sm text-muted-foreground">{item.model}</span> : null}
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${item.rule?.isActive && item.rule.points ? "bg-emerald-100 text-emerald-900" : "bg-muted text-muted-foreground"}`}>
          {item.rule ? (item.rule.isActive && item.rule.points ? item.rule.text : "Off") : "No points"}
        </span>
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Points per unit">{(p) => <Input {...p} inputMode="numeric" value={points} disabled={pending} onChange={(e) => setPoints(e.target.value)} />}</Field>
        <Field label="From">{(p) => <Input {...p} type="date" value={from} disabled={pending} onChange={(e) => setFrom(e.target.value)} />}</Field>
        <label className="flex items-center gap-2 self-end pb-2.5 text-sm font-medium">
          <input type="checkbox" className="size-5" checked={on} disabled={pending} onChange={(e) => setOn(e.target.checked)} /> On
        </label>
      </div>
      {error ? (
        <p className="text-sm font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button variant="outline" className="self-start" disabled={pending} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} Save
      </Button>
    </li>
  );
}

/** Settings > Points (Owner only). */
export function IncentiveRules({ items, visitPoints, pointValuePaise, today }: { items: RuleItem[]; visitPoints: { type: string; label: string; points: number }[]; pointValuePaise: number; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [visit, setVisit] = useState<Record<string, string>>(() => Object.fromEntries(visitPoints.map((v) => [v.type, String(v.points)])));
  const [value, setValue] = useState(String(pointValuePaise / 100));
  const [error, setError] = useState<string | null>(null);
  const saveVisit = () =>
    start(async () => {
      setError(null);
      const out: Record<string, number> = {};
      for (const v of visitPoints) {
        const n = whole(visit[v.type] ?? "");
        if (n == null) return setError(`Please enter the points for ${v.label} as a whole number (or 0 for none).`);
        out[v.type] = n;
      }
      const r = await saveVisitPointsAction(out);
      if (!r.ok) return setError(r.message);
      toast.success("Points per visit saved. Visits already done keep their points.");
      router.refresh();
    });
  const saveValue = () =>
    start(async () => {
      setError(null);
      const p = rupeesToPaise(value);
      if (!p || p <= 0) return setError("Please enter the value of 1 point in rupees, e.g. 1 or 0.50.");
      const r = await savePointValueAction(p);
      if (!r.ok) return setError(r.message);
      toast.success("Value of 1 point saved");
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-6">
      <FormSection title="Service visits" description="Points a service man earns for each visit marked done, by visit type.">
        <div className="grid gap-3 sm:grid-cols-4">
          {visitPoints.map((v) => (
            <Field key={v.type} label={v.label}>
              {(p) => <Input {...p} inputMode="numeric" value={visit[v.type] ?? ""} disabled={pending} onChange={(e) => setVisit((x) => ({ ...x, [v.type]: e.target.value }))} />}
            </Field>
          ))}
        </div>
        <Button variant="outline" className="mt-3" disabled={pending} onClick={saveVisit}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} Save points per visit
        </Button>
      </FormSection>
      <FormSection title="Value of 1 point" description="Only suggests the rupees when you pay out points. You can change the amount each time.">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Rupees for 1 point" className="w-48">
            {(p) => <Input {...p} inputMode="decimal" value={value} disabled={pending} onChange={(e) => setValue(e.target.value)} />}
          </Field>
          <Button variant="outline" className="h-11" disabled={pending} onClick={saveValue}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} Save
          </Button>
        </div>
      </FormSection>
      {error ? (
        <p className="text-sm font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Per product</h2>
        <p className="text-sm text-muted-foreground">Earned by the person in &ldquo;Sold by&rdquo; on a customer sale, using the rule on the invoice date. Interfirm sales earn no points.</p>
        <ul className="flex flex-col gap-3">
          {items.map((it) => (
            <RuleRow key={it.id} item={it} today={today} />
          ))}
        </ul>
      </section>
    </div>
  );
}
