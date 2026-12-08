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
import { addIncentiveAction, payIncentivesNowAction, saveIncentiveRuleAction, saveServiceVisitAmountAction } from "@/lib/actions/incentives";
import { RULE_KINDS } from "@/lib/incentives";
import { linesTotal } from "@/lib/payment-modes";
import { formatINRShort } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { todayInIndia } from "@/lib/tickets";
import { rupeesToPaise } from "@/lib/trade/calc";

const SELECT = "h-11 rounded-xl border bg-card px-3 text-base";

/** Owner's list: whose incentives to show (kept in the address bar). */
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

/** Added by the owner: employee, amount and a reason. */
export function AddIncentiveForm({ employees }: { employees: { id: string; name: string; firm: string; job: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [emp, setEmp] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayInIndia());
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const save = () =>
    start(async () => {
      setError(null);
      if (!emp) return setError("Please choose the employee.");
      const p = rupeesToPaise(amount);
      if (!p || p <= 0) return setError("Please enter the amount of the incentive, e.g. 1000.");
      const r = await addIncentiveAction({ employeeId: emp, amountPaise: p, date, reason }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success("Incentive saved");
      router.push(`/incentives?employee=${emp}`);
      router.refresh();
    });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <FormSection title="Incentive" icon={<Award className="size-5" />} description="Earned now; paid with the salary or with Pay now.">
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
          <Field label="Amount (₹)" required>
            {(p) => <Input {...p} inputMode="decimal" value={amount} disabled={pending} onChange={(e) => setAmount(e.target.value)} />}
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
        {pending ? "Saving…" : "Save incentive"}
      </Button>
    </div>
  );
}

/** "Pay now": tick earned incentives and pay them with the payment rows. */
export function PayNowForm({ employee, incentives, banks }: { employee: { id: string; name: string }; incentives: { id: string; label: string; amountPaise: number }[]; banks: { id: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<string[]>(() => incentives.map((i) => i.id));
  const [date, setDate] = useState(todayInIndia());
  const total = incentives.filter((i) => picked.includes(i.id)).reduce((a, i) => a + i.amountPaise, 0);
  const [rows, setRows] = useState<PaymentRow[]>(() => [newPaymentRow(total ? String(total / 100) : "", "")]);
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const save = () =>
    start(async () => {
      setError(null);
      if (!picked.length) return setError("Please tick the incentives to pay.");
      const p = rowsProblem(rows, null);
      if (p) return setError(p);
      const lines = rowsToLines(rows);
      if (linesTotal(lines) !== total) return setError(`The payment rows add up to ${formatINRShort(linesTotal(lines))}, but the incentives come to ${formatINRShort(total)}.`);
      const r = await payIncentivesNowAction({ employeeId: employee.id, incentiveIds: picked, date, payments: lines }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`${formatINRShort(r.data.totalPaise)} paid to ${employee.name} (${r.data.expenseNo})`);
      router.push(`/incentives?employee=${employee.id}`);
      router.refresh();
    });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <FormSection title={`Earned by ${employee.name}`} icon={<Award className="size-5" />}>
        <ul className="flex flex-col divide-y rounded-xl border">
          {incentives.map((i) => (
            <li key={i.id}>
              <label className="flex items-center gap-3 p-3 text-sm">
                <input type="checkbox" className="size-6 shrink-0" checked={picked.includes(i.id)} disabled={pending} onChange={() => toggle(i.id)} />
                <span className="flex-1">{i.label}</span>
                <span className="font-semibold tabular-nums">{formatINRShort(i.amountPaise)}</span>
              </label>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-lg font-semibold">To pay: {formatINRShort(total)}</p>
      </FormSection>
      <FormSection title="Paid by" icon={<Banknote className="size-5" />}>
        <div className="flex flex-col gap-4">
          <Field label="Date" required className="max-w-xs">
            {(p) => <Input {...p} type="date" value={date} max={todayInIndia()} disabled={pending} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <PaymentRows rows={rows} onChange={setRows} totalPaise={total} bankOptions={banks} disabled={pending} paying />
        </div>
      </FormSection>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button size="lg" className="self-start" disabled={pending || !picked.length} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Banknote aria-hidden />}
        {pending ? "Saving…" : `Pay ${formatINRShort(total)}`}
      </Button>
    </div>
  );
}

type RuleItem = { id: string; name: string; model: string | null; rule: { kind: string; amountPaise: number; pct: string | null; isActive: boolean; fromDate: string; text: string } | null };

/** One product's rule: fixed per unit or % of the price before GST; on or off, from a date. */
function RuleRow({ item, today }: { item: RuleItem; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState(item.rule?.kind ?? "FIXED");
  const [amount, setAmount] = useState(item.rule?.kind === "FIXED" ? String(item.rule.amountPaise / 100) : "");
  const [pct, setPct] = useState(item.rule?.pct ? String(Number(item.rule.pct)) : "");
  const [on, setOn] = useState(item.rule?.isActive ?? true);
  const [from, setFrom] = useState(item.rule?.fromDate ?? today);
  const [error, setError] = useState<string | null>(null);
  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveIncentiveRuleAction({ itemId: item.id, kind, amountPaise: kind === "FIXED" ? rupeesToPaise(amount) : null, pct: kind === "PCT" ? pct : null, isActive: on, fromDate: from });
      if (!r.ok) return setError(r.message);
      toast.success(`Incentive for ${item.name} saved. Incentives already earned stay as they are.`);
      router.refresh();
    });
  return (
    <li className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{item.name}</span>
        {item.model ? <span className="text-sm text-muted-foreground">{item.model}</span> : null}
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${item.rule?.isActive ? "bg-emerald-100 text-emerald-900" : "bg-muted text-muted-foreground"}`}>{item.rule ? (item.rule.isActive ? item.rule.text : "Off") : "No incentive"}</span>
      </p>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Worked out as">
          {(p) => (
            <select {...p} value={kind} disabled={pending} onChange={(e) => setKind(e.target.value)} className={SELECT}>
              {Object.entries(RULE_KINDS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          )}
        </Field>
        {kind === "FIXED" ? (
          <Field label="₹ per unit">{(p) => <Input {...p} inputMode="decimal" value={amount} disabled={pending} onChange={(e) => setAmount(e.target.value)} />}</Field>
        ) : (
          <Field label="% of the price before GST">{(p) => <Input {...p} inputMode="decimal" value={pct} disabled={pending} onChange={(e) => setPct(e.target.value)} />}</Field>
        )}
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

/** Settings > Incentives. */
export function IncentiveRules({ items, visitPaise, today }: { items: RuleItem[]; visitPaise: number; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [visit, setVisit] = useState(String(visitPaise / 100));
  const [error, setError] = useState<string | null>(null);
  const saveVisit = () =>
    start(async () => {
      setError(null);
      const p = rupeesToPaise(visit);
      if (p == null || p < 0) return setError("Please enter the amount per visit, e.g. 250 (or 0 for none).");
      const r = await saveServiceVisitAmountAction(p);
      if (!r.ok) return setError(r.message);
      toast.success("Service visit incentive saved");
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-6">
      <FormSection title="Service visit" description="What a service man earns for each visit marked done.">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="₹ per completed visit" className="w-48">
            {(p) => <Input {...p} inputMode="decimal" value={visit} disabled={pending} onChange={(e) => setVisit(e.target.value)} />}
          </Field>
          <Button variant="outline" className="h-11" disabled={pending} onClick={saveVisit}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} Save
          </Button>
        </div>
        {error ? (
          <p className="mt-2 text-sm font-medium text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </FormSection>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Per product</h2>
        <p className="text-sm text-muted-foreground">Earned by the person in &ldquo;Sold by&rdquo; on a customer sale, using the rule on the invoice date. Interfirm sales earn no incentive.</p>
        <ul className="flex flex-col gap-3">
          {items.map((it) => (
            <RuleRow key={it.id} item={it} today={today} />
          ))}
        </ul>
      </section>
    </div>
  );
}
