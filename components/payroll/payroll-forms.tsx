"use client";

import { Banknote, HandCoins, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, FormSection } from "@/components/forms/field";
import { newPaymentRow, PaymentRows, rowsProblem, rowsToLines, type PaymentRow } from "@/components/payments/payment-rows";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { giveAdvanceAction, paySalaryAction } from "@/lib/actions/payroll";
import { linesTotal } from "@/lib/payment-modes";
import { monthLabel, salaryNet } from "@/lib/payroll";
import { formatINRShort } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { todayInIndia } from "@/lib/tickets";
import { rupeesToPaise } from "@/lib/trade/calc";

interface Emp {
  id: string;
  name: string;
  firm: string;
  firmId: string;
  job: string;
  salaryPaise: number;
  advancePaise: number;
}
/** Unpaid incentives of an employee (Phase 5): picked to pay with the salary. */
export interface UnpaidIncentive {
  id: string;
  employeeId: string;
  label: string;
  amountPaise: number;
}

function EmployeeSelect({ employees, value, onChange, disabled }: { employees: Emp[]; value: string; onChange: (id: string) => void; disabled?: boolean }) {
  return (
    <Field label="Employee" required>
      {(p) => (
        <select {...p} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
          <option value="">Choose…</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name} ({e.job}, {e.firm})
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

const lastMonth = () => {
  const t = todayInIndia();
  const [y, m] = t.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

/** "Salary": salary − taken back from advance + incentives = net paid, paid with the payment rows (can be split). */
export function SalaryForm({ employees, banks, incentives = [] }: { employees: Emp[]; banks: Record<string, { id: string; label: string }[]>; incentives?: UnpaidIncentive[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [empId, setEmpId] = useState("");
  const emp = employees.find((e) => e.id === empId) ?? null;
  const [month, setMonth] = useState(lastMonth);
  const [date, setDate] = useState(todayInIndia());
  const [salary, setSalary] = useState("");
  const [back, setBack] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [rows, setRows] = useState<PaymentRow[]>(() => [newPaymentRow()]);
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const mine = useMemo(() => incentives.filter((i) => i.employeeId === empId), [incentives, empId]);
  const salaryP = rupeesToPaise(salary) ?? 0;
  const backP = rupeesToPaise(back) ?? 0;
  const incP = mine.filter((i) => picked.includes(i.id)).reduce((a, i) => a + i.amountPaise, 0);
  const net = salaryNet({ salaryPaise: salaryP, advanceBackPaise: backP, incentivesPaise: incP });
  const choose = (id: string) => {
    const e = employees.find((x) => x.id === id);
    setEmpId(id);
    setSalary(e ? String(e.salaryPaise / 100) : "");
    setBack("");
    setPicked([]);
    setRows([newPaymentRow("", banks[e?.firmId ?? ""]?.[0]?.id ?? "")]);
  };
  const save = () =>
    start(async () => {
      setError(null);
      if (!emp) return setError("Please choose the employee.");
      if (rupeesToPaise(salary) == null) return setError("Please enter the salary, e.g. 18000.");
      if (backP > emp.advancePaise) return setError(emp.advancePaise ? `Only ${formatINRShort(emp.advancePaise)} of advance is still to take back.` : `${emp.name} has no advance to take back.`);
      if (net < 0) return setError("The advance taken back can't be more than the salary and incentives.");
      const lines = net > 0 ? rowsToLines(rows) : [];
      const p = net > 0 ? rowsProblem(rows, null) : null;
      if (p) return setError(p);
      if (net > 0 && linesTotal(lines) !== net) return setError(`The payment rows add up to ${formatINRShort(linesTotal(lines))}, but the net paid is ${formatINRShort(net)}.`);
      const r = await paySalaryAction({ employeeId: emp.id, month, date, salaryPaise: salaryP, advanceBackPaise: backP, incentiveIds: picked, payments: lines }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`${monthLabel(month, false)} salary for ${emp.name} saved: net ${formatINRShort(r.data.netPaidPaise)} (${r.data.expenseNo})`);
      router.push("/expenses");
      router.refresh();
    });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <FormSection title="Salary" icon={<Banknote className="size-5" />} description="Saved as approved. One salary per employee per month.">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <EmployeeSelect employees={employees} value={empId} onChange={choose} disabled={pending} />
          </div>
          <Field label="Month" required>
            {(p) => <Input {...p} type="month" value={month} max={todayInIndia().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} />}
          </Field>
          <Field label="Paid on" required>
            {(p) => <Input {...p} type="date" value={date} max={todayInIndia()} onChange={(e) => setDate(e.target.value)} />}
          </Field>
        </div>
      </FormSection>
      {emp ? (
        <FormSection title="Line by line" description={`${emp.name}'s monthly salary is ${formatINRShort(emp.salaryPaise)}. Advance still to take back: ${formatINRShort(emp.advancePaise)}.`}>
          <dl className="flex flex-col gap-3 text-base">
            <div className="grid grid-cols-[1fr_10rem] items-center gap-3">
              <dt>Salary</dt>
              <dd>
                <Input inputMode="decimal" aria-label="Salary" value={salary} disabled={pending} onChange={(e) => setSalary(e.target.value)} className="text-right" />
              </dd>
            </div>
            <div className="grid grid-cols-[1fr_10rem] items-center gap-3">
              <dt>
                minus Take back from advance
                <span className="block text-sm text-muted-foreground">Up to {formatINRShort(emp.advancePaise)}</span>
              </dt>
              <dd>
                <Input inputMode="decimal" aria-label="Take back from advance" value={back} disabled={pending || !emp.advancePaise} placeholder="0" onChange={(e) => setBack(e.target.value)} className="text-right" />
              </dd>
            </div>
            <div className="grid grid-cols-[1fr_10rem] items-start gap-3">
              <dt>
                plus Add incentives
                {mine.length ? (
                  <ul className="mt-1 flex flex-col gap-1 text-sm">
                    {mine.map((i) => (
                      <li key={i.id}>
                        <label className="flex min-h-11 items-center gap-3">
                          <input type="checkbox" className="size-5" checked={picked.includes(i.id)} disabled={pending} onChange={() => setPicked((p) => (p.includes(i.id) ? p.filter((x) => x !== i.id) : [...p, i.id]))} />
                          <span>
                            {i.label} · {formatINRShort(i.amountPaise)}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="block text-sm text-muted-foreground">No unpaid incentives</span>
                )}
              </dt>
              <dd className="pt-2 text-right tabular-nums">{formatINRShort(incP)}</dd>
            </div>
            <div className="grid grid-cols-[1fr_10rem] items-center gap-3 border-t pt-3 text-lg font-semibold">
              <dt>= Net paid</dt>
              <dd className={`text-right tabular-nums ${net < 0 ? "text-destructive" : ""}`}>{formatINRShort(net)}</dd>
            </div>
          </dl>
        </FormSection>
      ) : null}
      {emp && net > 0 ? (
        <FormSection title="Paid by" description="Split it across modes if you need to.">
          <PaymentRows rows={rows} onChange={setRows} totalPaise={net} bankOptions={banks[emp.firmId] ?? []} disabled={pending} paying />
        </FormSection>
      ) : null}
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button size="lg" className="self-start" disabled={pending || !emp} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Banknote aria-hidden />}
        {pending ? "Saving…" : "Save salary"}
      </Button>
    </div>
  );
}

/** "Advance to employee": the employee pays it back from salary. Not an expense. */
export function AdvanceForm({ employees, banks }: { employees: Emp[]; banks: Record<string, { id: string; label: string }[]> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [empId, setEmpId] = useState("");
  const emp = employees.find((e) => e.id === empId) ?? null;
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayInIndia());
  const [reason, setReason] = useState("");
  const [rows, setRows] = useState<PaymentRow[]>(() => [newPaymentRow()]);
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const amountP = rupeesToPaise(amount);
  const save = () =>
    start(async () => {
      setError(null);
      if (!emp) return setError("Please choose the employee.");
      if (!amountP || amountP <= 0) return setError("Please enter the amount of the advance, e.g. 5000.");
      const p = rowsProblem(rows, null);
      if (p) return setError(p);
      const lines = rowsToLines(rows);
      if (linesTotal(lines) !== amountP) return setError(`The payment rows add up to ${formatINRShort(linesTotal(lines))}, but the advance is ${formatINRShort(amountP)}.`);
      const r = await giveAdvanceAction({ employeeId: emp.id, amountPaise: amountP, date, reason, payments: lines }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`Advance to ${emp.name} saved (${r.data.expenseNo})`);
      router.push("/expenses");
      router.refresh();
    });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <FormSection title="Advance to employee" icon={<HandCoins className="size-5" />} description="Not an expense: the employee pays it back from salary. Saved as approved.">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <EmployeeSelect
              employees={employees}
              value={empId}
              disabled={pending}
              onChange={(id) => {
                setEmpId(id);
                setRows([newPaymentRow("", banks[employees.find((e) => e.id === id)?.firmId ?? ""]?.[0]?.id ?? "")]);
              }}
            />
            {emp ? <p className="mt-1 text-sm text-muted-foreground">Advance still to take back: {formatINRShort(emp.advancePaise)}</p> : null}
          </div>
          <Field label="Amount (₹)" required>
            {(p) => <Input {...p} inputMode="decimal" value={amount} disabled={pending} onChange={(e) => setAmount(e.target.value)} />}
          </Field>
          <Field label="Date" required>
            {(p) => <Input {...p} type="date" value={date} max={todayInIndia()} disabled={pending} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <Field label="Reason" required className="sm:col-span-2" helper="Example: Medical, school fees">
            {(p) => <Input {...p} value={reason} maxLength={300} disabled={pending} onChange={(e) => setReason(e.target.value)} />}
          </Field>
        </div>
      </FormSection>
      {emp ? (
        <FormSection title="Paid by">
          <PaymentRows rows={rows} onChange={setRows} totalPaise={amountP ?? null} bankOptions={banks[emp.firmId] ?? []} disabled={pending} paying />
        </FormSection>
      ) : null}
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button size="lg" className="self-start" disabled={pending || !emp} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <HandCoins aria-hidden />}
        {pending ? "Saving…" : "Save advance"}
      </Button>
    </div>
  );
}
