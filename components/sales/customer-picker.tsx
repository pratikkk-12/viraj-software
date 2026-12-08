"use client";

import { Loader2, Search, UserPlus, UserRound } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { customerByMobileAction, saveRetailCustomerAction, searchCustomersAction, type RetailCustomerFormInput } from "@/lib/actions/sales";

export type PickedCustomer = { id: string; name: string; village: string | null; mobile: string | null; gstin?: string | null };

/** Pick the customer by name, mobile, village, bill number or serial; or quick-add one. */
export function CustomerPicker({ value, onChange, allowAdd = true }: { value: PickedCustomer | null; onChange: (c: PickedCustomer | null) => void; allowAdd?: boolean }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<Awaited<ReturnType<typeof searchCustomersAction>> | null>(null);
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) return;
    timer.current = setTimeout(() => start(async () => setList(await searchCustomersAction(q))), 250);
  }, [q]);
  const shown = q.trim().length >= 2 && list?.ok ? list.data : [];

  if (value)
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-secondary p-3">
        <span className="flex items-center gap-2">
          <UserRound className="size-5 text-primary" aria-hidden />
          <span>
            <span className="block font-semibold">{value.name}</span>
            <span className="block text-sm text-muted-foreground">{[value.mobile, value.village].filter(Boolean).join(" · ")}</span>
          </span>
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 rounded-xl border bg-card px-3 focus-within:ring-2 focus-within:ring-ring">
        {pending ? <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden /> : <Search className="size-5 text-muted-foreground" aria-hidden />}
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile, village, bill number or serial" aria-label="Find the customer" className="border-0 shadow-none focus-visible:ring-0" />
      </div>
      {shown.length ? (
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {shown.map((c) => (
            <li key={c.id}>
              <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-secondary" onClick={() => onChange({ id: c.id, name: c.name, village: c.village, mobile: c.mobile, gstin: c.gstin })}>
                <span>
                  <span className="block font-medium">{c.name}</span>
                  <span className="block text-sm text-muted-foreground">{[c.mobile, c.village, c.taluka].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="text-xs text-muted-foreground">{c.purchases ? `${c.purchases} purchase${c.purchases === 1 ? "" : "s"}` : "New"}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : q.trim().length >= 2 && list?.ok && !pending ? (
        <p className="text-sm text-muted-foreground">No customer found.</p>
      ) : null}
      {allowAdd ? (
        <>
          <Button type="button" variant="outline" className="self-start" onClick={() => setAdding(true)}>
            <UserPlus aria-hidden /> New customer
          </Button>
          <QuickAdd open={adding} onOpenChange={setAdding} onSaved={(c) => onChange(c)} />
        </>
      ) : null}
    </div>
  );
}

/** Quick-add a farmer or business. The mobile is checked first: an existing customer is offered instead. */
export function QuickAdd({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: (c: PickedCustomer) => void }) {
  const [v, setV] = useState<RetailCustomerFormInput>({ name: "", mobile: "", village: "", taluka: "", district: "", address: "", gstin: "", type: "FARMER" });
  const [dup, setDup] = useState<{ id: string; name: string; village: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof RetailCustomerFormInput, x: string) => setV((o) => ({ ...o, [k]: x }));
  const checkMobile = async (m: string) => {
    if (m.replace(/\D/g, "").length < 10) return setDup(null);
    const r = await customerByMobileAction(m);
    setDup(r.ok ? r.data : null);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New customer</DialogTitle>
          <DialogDescription>Customers are shared by all firms. The mobile number is the main search key.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Name" required className="sm:col-span-2">
            {(p) => <Input {...p} value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={120} />}
          </Field>
          <Field label="Mobile" required helper="10 digits">
            {(p) => <Input {...p} type="tel" inputMode="numeric" value={v.mobile} onChange={(e) => set("mobile", e.target.value)} onBlur={(e) => void checkMobile(e.target.value)} maxLength={14} />}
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
          <Field label="Type">
            {(p) => (
              <select {...p} value={v.type} onChange={(e) => set("type", e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                <option value="FARMER">Farmer</option>
                <option value="BUSINESS">Business</option>
              </select>
            )}
          </Field>
          <Field label="GSTIN" optional>
            {(p) => <Input {...p} className="font-mono uppercase" value={v.gstin ?? ""} onChange={(e) => set("gstin", e.target.value.toUpperCase())} maxLength={15} />}
          </Field>
        </div>
        {dup ? (
          <div className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <p>
              <strong>{dup.name}</strong>
              {dup.village ? ` (${dup.village})` : ""} already has this mobile. Link repeat purchases to a verified customer record.
            </p>
            <Button
              type="button"
              size="sm"
              className="self-start"
              onClick={() => {
                onSaved({ id: dup.id, name: dup.name, village: dup.village, mobile: v.mobile });
                onOpenChange(false);
              }}
            >
              Use {dup.name}
            </Button>
          </div>
        ) : null}
        {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={pending || !!dup}
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await saveRetailCustomerAction(null, v);
                if (!r.ok) return setError(r.message);
                onSaved(r.data);
                onOpenChange(false);
              })
            }
          >
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <UserPlus aria-hidden />} Add customer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
