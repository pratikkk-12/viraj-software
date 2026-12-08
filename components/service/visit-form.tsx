"use client";

import { Loader2, ScanLine, Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, FormSection } from "@/components/forms/field";
import { CustomerPicker, type PickedCustomer } from "@/components/sales/customer-picker";
import { WarrantyParts } from "@/components/service/warranty-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createVisitAction, visitSerialAction } from "@/lib/actions/service";
import { formatDate } from "@/lib/format";
import { VISIT_TYPES } from "@/lib/incentives";
import { newRequestKey } from "@/lib/request-key-client";
import { todayInIndia } from "@/lib/tickets";

type Found = Extract<Awaited<ReturnType<typeof visitSerialAction>>, { ok: true }>["data"];

/** New visit: scan or type the serial (or find the customer), then the visit type, complaint, service man and date. */
export function VisitForm({ firm, serviceMen }: { firm: string; serviceMen: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [serial, setSerial] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [noSerial, setNoSerial] = useState(false);
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [type, setType] = useState("WARRANTY_REPAIR");
  const [complaint, setComplaint] = useState("");
  const [man, setMan] = useState(serviceMen.length === 1 ? serviceMen[0].id : "");
  const [date, setDate] = useState(todayInIndia());
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);

  const look = () =>
    start(async () => {
      setError(null);
      const r = await visitSerialAction(serial);
      if (!r.ok) {
        setFound(null);
        return setError(r.message);
      }
      setFound(r.data);
    });
  const save = () =>
    start(async () => {
      setError(null);
      if (!found && !customer) return setError(noSerial ? "Please choose the customer." : "Please scan or type the serial number, then press Look up.");
      if (!man) return setError("Please choose the service man.");
      const r = await createVisitAction({ serialNo: found?.serial ?? null, customerId: found ? null : customer?.id, visitType: type, complaint, employeeId: man, plannedDate: date }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`Service visit ${r.data.visitNo} saved`);
      router.push(`/service/${r.data.id}`);
      router.refresh();
    });

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <FormSection title="The machine" icon={<ScanLine className="size-5" />} description={`A visit of ${firm}. Scan the label or type the serial number.`}>
        {!noSerial ? (
          <div className="flex flex-col gap-3">
            <div className="flex gap-2">
              <Input value={serial} onChange={(e) => setSerial(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), look())} placeholder="e.g. RT-101" aria-label="Serial number" autoCapitalize="characters" className="h-11" />
              <Button type="button" variant="outline" className="h-11" disabled={pending || !serial.trim()} onClick={look}>
                {pending ? <Loader2 className="animate-spin" aria-hidden /> : null} Look up
              </Button>
            </div>
            {found ? (
              <div className="flex flex-col gap-3 rounded-xl border bg-secondary p-3 text-sm">
                <p>
                  <span className="block text-base font-semibold">{found.customer.name}</span>
                  <span className="text-muted-foreground">{[found.customer.mobile, found.customer.village].filter(Boolean).join(" · ")}</span>
                </p>
                <p>
                  {found.product} · {found.serial}
                  {found.deliveryDate ? ` · delivered ${formatDate(found.deliveryDate)}` : ""}
                  {found.invoiceNo ? ` (${found.invoiceNo})` : ""}
                </p>
                <WarrantyParts parts={found.warranty} />
              </div>
            ) : null}
            <Button type="button" variant="link" className="self-start px-0" onClick={() => (setNoSerial(true), setFound(null))}>
              No serial number? Find the customer instead
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <CustomerPicker value={customer} onChange={setCustomer} allowAdd={false} />
            <Button type="button" variant="link" className="self-start px-0" onClick={() => (setNoSerial(false), setCustomer(null))}>
              Scan the serial number instead
            </Button>
          </div>
        )}
      </FormSection>
      <FormSection title="The visit" icon={<Wrench className="size-5" />}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Visit type" required>
            {(p) => (
              <select {...p} value={type} disabled={pending} onChange={(e) => setType(e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                {Object.entries(VISIT_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Service man" required helper={serviceMen.length ? undefined : "Add a service man in Settings > Employees first"}>
            {(p) => (
              <select {...p} value={man} disabled={pending} onChange={(e) => setMan(e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                <option value="">Choose</option>
                {serviceMen.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Complaint or work to do" required className="sm:col-span-2" helper="Example: Gearbox noise, oil leak">
            {(p) => <Input {...p} value={complaint} maxLength={500} disabled={pending} onChange={(e) => setComplaint(e.target.value)} />}
          </Field>
          <Field label="Planned date" required>
            {(p) => <Input {...p} type="date" value={date} disabled={pending} onChange={(e) => setDate(e.target.value)} />}
          </Field>
        </div>
      </FormSection>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button size="lg" className="self-start" disabled={pending} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Wrench aria-hidden />}
        {pending ? "Saving…" : "Save visit"}
      </Button>
    </div>
  );
}
