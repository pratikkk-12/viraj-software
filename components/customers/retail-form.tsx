"use client";

import { Loader2, Save } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, FormSection } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { INDIAN_STATES } from "@/lib/india";
import { customerByMobileAction, saveRetailCustomerAction, type RetailCustomerFormInput } from "@/lib/actions/sales";

/** Add or change a retail customer (farmer or business). The mobile is the main search key and must be unique. */
export function RetailCustomerForm({ id, initial }: { id: string | null; initial: RetailCustomerFormInput }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [dup, setDup] = useState<{ id: string; name: string; village: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof RetailCustomerFormInput, x: string) => setV((o) => ({ ...o, [k]: x }));
  return (
    <div className="flex flex-col gap-6">
      <FormSection title="Customer" description="Customers are shared by all firms.">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Field label="Name" required className="md:col-span-2">
            {(p) => <Input {...p} value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={120} />}
          </Field>
          <Field label="Mobile" required helper="10 digits. The main search key.">
            {(p) => (
              <Input
                {...p}
                type="tel"
                inputMode="numeric"
                value={v.mobile}
                maxLength={14}
                onChange={(e) => set("mobile", e.target.value)}
                onBlur={async (e) => {
                  if (e.target.value.replace(/\D/g, "").length < 10) return setDup(null);
                  const r = await customerByMobileAction(e.target.value);
                  setDup(r.ok && r.data && r.data.id !== id ? r.data : null);
                }}
              />
            )}
          </Field>
          <Field label="Type">
            {(p) => (
              <select {...p} value={v.type} onChange={(e) => set("type", e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                <option value="FARMER">Farmer</option>
                <option value="BUSINESS">Business</option>
              </select>
            )}
          </Field>
          <Field label="Village" optional>
            {(p) => <Input {...p} value={v.village ?? ""} onChange={(e) => set("village", e.target.value)} maxLength={80} />}
          </Field>
          <Field label="Taluka" optional>
            {(p) => <Input {...p} value={v.taluka ?? ""} onChange={(e) => set("taluka", e.target.value)} maxLength={80} />}
          </Field>
          <Field label="District" optional>
            {(p) => <Input {...p} value={v.district ?? ""} onChange={(e) => set("district", e.target.value)} maxLength={80} />}
          </Field>
          <Field label="GSTIN" optional helper="Only for businesses registered under GST">
            {(p) => <Input {...p} className="font-mono uppercase" value={v.gstin ?? ""} onChange={(e) => set("gstin", e.target.value.toUpperCase())} maxLength={15} />}
          </Field>
          <Field label="State" helper={v.gstin && v.gstin.length === 15 ? "Taken from the GSTIN" : undefined}>
            {(p) => (
              <select {...p} value={v.gstin && /^\d{2}/.test(v.gstin) && v.gstin.length === 15 ? v.gstin.slice(0, 2) : (v.stateCode ?? "27")} disabled={!!v.gstin && v.gstin.length === 15} onChange={(e) => set("stateCode", e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="PIN code" optional helper="Needed when a bill needs an e-way bill">
            {(p) => <Input {...p} inputMode="numeric" value={v.pincode ?? ""} onChange={(e) => set("pincode", e.target.value.replace(/\D/g, "").slice(0, 6))} maxLength={6} />}
          </Field>
          <Field label="Address" optional className="md:col-span-2">
            {(p) => <Textarea {...p} rows={2} value={v.address ?? ""} onChange={(e) => set("address", e.target.value)} maxLength={300} />}
          </Field>
        </div>
      </FormSection>
      {dup ? (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900">
          <Link href={`/customers/${dup.id}`} className="font-semibold underline">
            {dup.name}
            {dup.village ? ` (${dup.village})` : ""}
          </Link>{" "}
          already has this mobile. Link repeat purchases to a verified customer record: open that customer instead.
        </p>
      ) : null}
      {error ? <p className="font-medium text-destructive" role="alert">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button
          disabled={pending || !!dup}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await saveRetailCustomerAction(id, v);
              if (!r.ok) return setError(r.message);
              toast.success(id ? "Customer saved" : `${r.data.name} added`);
              router.push(`/customers/${r.data.id}`);
              router.refresh();
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
          {pending ? "Saving…" : id ? "Save customer" : "Add customer"}
        </Button>
      </div>
    </div>
  );
}
