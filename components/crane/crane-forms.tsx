"use client";

import { Construction, Loader2, Save, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, FormSection } from "@/components/forms/field";
import { FileField } from "@/components/orders/file-field";
import { newPaymentRow, PaymentRows, rowsProblem, rowsToLines, type PaymentRow } from "@/components/payments/payment-rows";
import { CustomerPicker, type PickedCustomer } from "@/components/sales/customer-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveCraneAction, saveCraneJobAction } from "@/lib/actions/crane";
import { CHARGE_BY, craneAmountPaise, QTY_REGEX, type ChargeBy } from "@/lib/crane";
import type { BlobEnv, UploadedFile } from "@/lib/files";
import { formatINRShort } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { todayInIndia } from "@/lib/tickets";
import { rupeesToPaise } from "@/lib/trade/calc";

const SELECT = "h-11 rounded-xl border bg-card px-3 text-base";

interface Crane {
  id: string;
  name: string;
  vehicleNo: string | null;
  firm: string;
  firmId: string;
}

/** New crane job: date, crane, party, place, work, charged by Hours/Days/Fixed, operator, and money received now. */
export function CraneJobForm({ cranes, operators, banks, uploadEnv }: { cranes: Crane[]; operators: { id: string; name: string; firmId: string }[]; banks: Record<string, { id: string; label: string }[]>; uploadEnv: BlobEnv }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [craneId, setCraneId] = useState(cranes[0]?.id ?? "");
  const crane = cranes.find((c) => c.id === craneId) ?? null;
  const [date, setDate] = useState(todayInIndia());
  const [typed, setTyped] = useState(false);
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [partyName, setPartyName] = useState("");
  const [partyMobile, setPartyMobile] = useState("");
  const [place, setPlace] = useState("");
  const [work, setWork] = useState("");
  const [chargeBy, setChargeBy] = useState<ChargeBy>("HOURS");
  const [qty, setQty] = useState("");
  const [rate, setRate] = useState("");
  const [operator, setOperator] = useState(operators.find((o) => o.firmId === cranes[0]?.firmId)?.id ?? "");
  const [notes, setNotes] = useState("");
  const [photo, setPhoto] = useState<UploadedFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<PaymentRow[]>(() => [newPaymentRow()]);
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const rateP = rupeesToPaise(rate);
  const qtyOk = chargeBy === "FIXED" || (QTY_REGEX.test(qty.trim()) && Number(qty) > 0);
  const amount = rateP && rateP > 0 && qtyOk ? craneAmountPaise(chargeBy, qty.trim(), rateP) : null;
  const save = () =>
    start(async () => {
      setError(null);
      if (!crane) return setError("Please choose the crane.");
      if (!typed && !customer) return setError("Please choose the customer, or type the party's name.");
      if (!amount) return setError(chargeBy === "FIXED" ? "Please enter the amount, e.g. 4000." : "Please enter the quantity and the rate.");
      const payLines = rowsToLines(rows);
      if (payLines.length) {
        const p = rowsProblem(rows, amount);
        if (p) return setError(p);
      }
      const r = await saveCraneJobAction(
        { craneId: crane.id, jobDate: date, customerId: typed ? null : customer?.id, partyName: typed ? partyName : null, partyMobile: typed ? partyMobile : null, place, workDone: work, chargeBy, qty: chargeBy === "FIXED" ? null : qty.trim(), ratePaise: rateP!, operatorId: operator || null, notes, photoFileId: photo?.id ?? null, payments: payLines.length ? payLines : null },
        key,
      );
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`Crane job ${r.data.jobNo} saved: ${formatINRShort(r.data.amountPaise)}${r.data.duePaise > 0 ? ` · Balance due ${formatINRShort(r.data.duePaise)}` : " · Fully paid"}`);
      router.push(`/crane/${r.data.id}`);
      router.refresh();
    });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <FormSection title="The job" icon={<Construction className="size-5" />} description="Income tracking, not a GST bill.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Crane" required>
            {(p) => (
              <select
                {...p}
                value={craneId}
                disabled={pending}
                onChange={(e) => {
                  setCraneId(e.target.value);
                  const f = cranes.find((c) => c.id === e.target.value)?.firmId;
                  setOperator(operators.find((o) => o.firmId === f)?.id ?? "");
                  setRows([newPaymentRow()]);
                }}
                className={SELECT}
              >
                {cranes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.vehicleNo ? ` (${c.vehicleNo})` : ""} · {c.firm}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Date" required>
            {(p) => <Input {...p} type="date" value={date} max={todayInIndia()} disabled={pending} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <span className="text-sm font-medium">Party</span>
            {typed ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name" required>
                  {(p) => <Input {...p} value={partyName} maxLength={120} disabled={pending} onChange={(e) => setPartyName(e.target.value)} />}
                </Field>
                <Field label="Mobile" optional>
                  {(p) => <Input {...p} inputMode="tel" value={partyMobile} maxLength={14} disabled={pending} onChange={(e) => setPartyMobile(e.target.value)} />}
                </Field>
              </div>
            ) : (
              <CustomerPicker value={customer} onChange={setCustomer} allowAdd={false} />
            )}
            <Button type="button" variant="link" className="self-start px-0" onClick={() => (setTyped(!typed), setCustomer(null))}>
              {typed ? "Pick a customer instead" : "Not a customer? Type the name and mobile"}
            </Button>
          </div>
          <Field label="Place or village" optional>
            {(p) => <Input {...p} value={place} maxLength={120} disabled={pending} onChange={(e) => setPlace(e.target.value)} />}
          </Field>
          <Field label="Work done" required helper="Example: Lifted borewell pipes">
            {(p) => <Input {...p} value={work} maxLength={500} disabled={pending} onChange={(e) => setWork(e.target.value)} />}
          </Field>
        </div>
      </FormSection>
      <FormSection title="Charge" icon={<Truck className="size-5" />}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Charged by" required>
            {(p) => (
              <select {...p} value={chargeBy} disabled={pending} onChange={(e) => setChargeBy(e.target.value as ChargeBy)} className={SELECT}>
                {Object.entries(CHARGE_BY).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {chargeBy !== "FIXED" ? (
            <Field label={chargeBy === "HOURS" ? "Hours" : "Days"} required>
              {(p) => <Input {...p} inputMode="decimal" value={qty} disabled={pending} onChange={(e) => setQty(e.target.value)} placeholder={chargeBy === "HOURS" ? "3.5" : "2"} />}
            </Field>
          ) : null}
          <Field label={chargeBy === "FIXED" ? "Amount (₹)" : `Rate per ${chargeBy === "HOURS" ? "hour" : "day"} (₹)`} required>
            {(p) => <Input {...p} inputMode="decimal" value={rate} disabled={pending} onChange={(e) => setRate(e.target.value)} />}
          </Field>
        </div>
        <p className="mt-3 text-lg font-semibold">Amount: {amount ? formatINRShort(amount) : "—"}</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Operator" optional>
            {(p) => (
              <select {...p} value={operator} disabled={pending} onChange={(e) => setOperator(e.target.value)} className={SELECT}>
                <option value="">Not given</option>
                {operators
                  .filter((o) => o.firmId === crane?.firmId)
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
              </select>
            )}
          </Field>
          <Field label="Notes" optional>
            {(p) => <Input {...p} value={notes} maxLength={1000} disabled={pending} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
          <Field label="Photo" optional className="sm:col-span-2">
            {(p) => <FileField id={p.id} kind="CRANE" env={uploadEnv} value={photo} onChange={setPhoto} onBusyChange={setBusy} />}
          </Field>
        </div>
      </FormSection>
      <FormSection title="Money received now" description="Leave empty if nothing is paid yet: the balance stays due, and Receive payment is on the job.">
        <PaymentRows rows={rows} onChange={setRows} totalPaise={amount} bankOptions={crane ? (banks[crane.firmId] ?? []) : []} disabled={pending} />
      </FormSection>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button size="lg" className="self-start" disabled={pending || busy} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
        {pending ? "Saving…" : "Save crane job"}
      </Button>
    </div>
  );
}

/** Settings > Cranes: add one, or change one (name, vehicle number, firm, in use). */
export function CraneEditor({ firms, initial }: { firms: { id: string; shortName: string }[]; initial: { id: string | null; name: string; vehicleNo: string; firmId: string; isActive: boolean } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState(initial.name);
  const [vehicleNo, setVehicleNo] = useState(initial.vehicleNo);
  const [firmId, setFirmId] = useState(initial.firmId);
  const [on, setOn] = useState(initial.isActive);
  const [error, setError] = useState<string | null>(null);
  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveCraneAction(initial.id, { name, vehicleNo, firmId, isActive: on });
      if (!r.ok) return setError(r.message);
      toast.success(`${name.trim()} saved`);
      if (!initial.id) {
        setName("");
        setVehicleNo("");
      }
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Name" required>
          {(p) => <Input {...p} value={name} maxLength={60} placeholder="Crane 1" disabled={pending} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Vehicle number" optional>
          {(p) => <Input {...p} value={vehicleNo} maxLength={20} placeholder="MH 42 AB 1234" disabled={pending} onChange={(e) => setVehicleNo(e.target.value)} />}
        </Field>
        <Field label="Firm it belongs to" required>
          {(p) => (
            <select {...p} value={firmId} disabled={pending} onChange={(e) => setFirmId(e.target.value)} className={SELECT}>
              {firms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.shortName}
                </option>
              ))}
            </select>
          )}
        </Field>
        <label className="flex items-center gap-2 self-end pb-2.5 text-sm font-medium">
          <input type="checkbox" className="size-5" checked={on} disabled={pending} onChange={(e) => setOn(e.target.checked)} /> In use
        </label>
      </div>
      {error ? (
        <p className="text-sm font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button variant={initial.id ? "outline" : "default"} className="self-start" disabled={pending} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} {initial.id ? "Save" : "Add crane"}
      </Button>
    </div>
  );
}
