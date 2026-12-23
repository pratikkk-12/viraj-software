"use client";

import { FileText, Loader2, Save, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, FormSection } from "@/components/forms/field";
import { CustomerPicker, type PickedCustomer } from "@/components/sales/customer-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createSubsidyCaseAction, searchBillsForCaseAction, startCaseFromBillAction } from "@/lib/actions/subsidy";
import { formatDate } from "@/lib/format";
import { newRequestKey } from "@/lib/request-key-client";
import { STATUS_LABEL, type SubsidyStatus } from "@/lib/subsidy";
import { todayInIndia } from "@/lib/tickets";
import { rupeesToPaise } from "@/lib/trade/calc";
import { cn } from "@/lib/utils";

const SELECT = "h-11 w-full rounded-xl border bg-card px-3 text-base";
const LATER: SubsidyStatus[] = ["BILLED", "DOCS_SUBMITTED", "RECEIVED", "CLOSED"];

type Data = { firm: { id: string; name: string } | null; items: { id: string; name: string; hasSerials: boolean }[]; schemes: string[] };

/** New case: a new application, or "Start case from an old bill". */
export function NewSubsidyCase({ data, startTab }: { data: Data; startTab: "new" | "bill" }) {
  const [tab, setTab] = useState(startTab);
  return (
    <div className="flex flex-col gap-6">
      <div role="tablist" aria-label="How to start the case" className="grid grid-cols-2 gap-2 sm:flex">
        {(
          [
            ["new", "New application"],
            ["bill", "Start case from an old bill"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn("min-h-11 rounded-full border px-4 text-sm font-medium", tab === k ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40")}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "new" ? <NewApplication data={data} /> : <FromOldBill schemes={data.schemes} />}
    </div>
  );
}

function SchemeList({ schemes }: { schemes: string[] }) {
  return (
    <datalist id="subsidy-schemes">
      {[...new Set(["MahaDBT farm machinery", ...schemes])].map((s) => (
        <option key={s} value={s} />
      ))}
    </datalist>
  );
}

function NewApplication({ data }: { data: Data }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const machines = data.items.filter((i) => i.hasSerials);
  const [itemId, setItemId] = useState(machines[0]?.id ?? data.items[0]?.id ?? "");
  const [scheme, setScheme] = useState(data.schemes[0] ?? "MahaDBT farm machinery");
  const [appNo, setAppNo] = useState("");
  const [applied, setApplied] = useState(todayInIndia());
  const [approved, setApproved] = useState("");
  const [note, setNote] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  if (!data.firm) return <p className="rounded-2xl border bg-amber-50 p-4 text-amber-900">You&apos;re looking at all firms. Choose the firm at the top of the screen first: the case is numbered in that firm&apos;s series.</p>;
  const save = () => {
    setError(null);
    if (!customer) return setError("Please choose the farmer.");
    if (!itemId) return setError("Please choose the machine.");
    const approvedPaise = approved.trim() ? rupeesToPaise(approved) : null;
    if (approved.trim() && approvedPaise == null) return setError("The subsidy amount approved doesn't look right.");
    start(async () => {
      const r = await createSubsidyCaseAction({ customerId: customer.id, itemId, scheme, applicationNo: appNo || null, appliedOn: applied, approvedPaise, note: note || null }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`Subsidy case ${r.data.caseNo} added. Take the booking amount on the case, then link it.`);
      router.push(`/subsidy/${r.data.id}`);
    });
  };
  return (
    <div className="flex flex-col gap-6">
      <FormSection title="Farmer and machine" description={`A new case in ${data.firm.name}'s series. The bill is made later with Make the sale, once the case is Approved.`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Farmer" required className="sm:col-span-2">
            {() => <CustomerPicker value={customer} onChange={setCustomer} />}
          </Field>
          <Field label="Machine" required>
            {(p) => (
              <select {...p} value={itemId} disabled={pending} onChange={(e) => setItemId(e.target.value)} className={SELECT}>
                {data.items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      </FormSection>
      <FormSection title="Application">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Scheme name" required helper="For example MahaDBT farm machinery">
            {(p) => <Input {...p} list="subsidy-schemes" value={scheme} maxLength={120} disabled={pending} onChange={(e) => setScheme(e.target.value)} />}
          </Field>
          <SchemeList schemes={data.schemes} />
          <Field label="Application number" optional>
            {(p) => <Input {...p} value={appNo} maxLength={60} disabled={pending} onChange={(e) => setAppNo(e.target.value)} />}
          </Field>
          <Field label="Date applied" required>
            {(p) => <Input {...p} type="date" value={applied} max={todayInIndia()} disabled={pending} onChange={(e) => setApplied(e.target.value)} />}
          </Field>
          <Field label="Subsidy amount approved (₹)" optional helper="Fill in when it is approved">
            {(p) => <Input {...p} inputMode="decimal" value={approved} disabled={pending} onChange={(e) => setApproved(e.target.value)} />}
          </Field>
          <Field label="Note" optional className="sm:col-span-2">
            {(p) => <Textarea {...p} value={note} maxLength={2000} disabled={pending} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        </div>
      </FormSection>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button size="lg" className="self-start" disabled={pending} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
        {pending ? "Saving…" : "Save case"}
      </Button>
    </div>
  );
}

type BillHit = { saleId: string; invoiceNo: string; date: string; firm: string; farmer: string; village: string | null; unitId: string; serialNo: string; machine: string };

function FromOldBill({ schemes }: { schemes: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<BillHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<BillHit | null>(null);
  const [scheme, setScheme] = useState(schemes[0] ?? "MahaDBT farm machinery");
  const [appNo, setAppNo] = useState("");
  const [applied, setApplied] = useState("");
  const [status, setStatus] = useState<SubsidyStatus>("BILLED");
  const [approvedOn, setApprovedOn] = useState("");
  const [approved, setApproved] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  // The bill search: looked up 300 ms after typing stops; an older answer never replaces a newer one.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const asked = useRef(0);
  const find = (v: string) => {
    setQ(v);
    if (timer.current) clearTimeout(timer.current);
    const text = v.trim();
    const n = ++asked.current;
    if (text.length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(() => {
      void searchBillsForCaseAction(text).then((r) => {
        if (n !== asked.current) return;
        setSearching(false);
        setHits(r.ok ? r.data : []);
        if (!r.ok) setError(r.message);
      });
    }, 300);
  };
  const save = () => {
    setError(null);
    if (!picked) return setError("Please pick the bill and its machine.");
    const approvedPaise = approved.trim() ? rupeesToPaise(approved) : null;
    if (approved.trim() && approvedPaise == null) return setError("The subsidy amount approved doesn't look right.");
    start(async () => {
      const r = await startCaseFromBillAction({ saleId: picked.saleId, unitId: picked.unitId, scheme, applicationNo: appNo || null, appliedOn: applied || null, status, approvedOn: approvedOn || null, approvedPaise }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`Subsidy case ${r.data.caseNo} started from bill ${picked.invoiceNo}.`);
      router.push(`/subsidy/${r.data.id}`);
    });
  };
  return (
    <div className="flex flex-col gap-6">
      <FormSection title="The bill" description="For machines already sold: the case takes the farmer, machine, serial and bill date from the bill. Nothing about the bill changes.">
        {picked ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-secondary/50 p-4">
            <div className="flex flex-col">
              <span className="font-semibold">
                {picked.invoiceNo} · {formatDate(picked.date)} · {picked.firm}
              </span>
              <span className="text-sm text-muted-foreground">
                {picked.farmer}
                {picked.village ? `, ${picked.village}` : ""} · {picked.machine} <span className="font-mono">{picked.serialNo}</span>
              </span>
            </div>
            <Button variant="outline" onClick={() => setPicked(null)} disabled={pending}>
              Choose another
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input aria-label="Find the bill" type="search" value={q} onChange={(e) => find(e.target.value)} placeholder="Bill no., serial, farmer or mobile" className="h-12 pl-11 text-base" />
            </div>
            {searching ? <p className="text-sm text-muted-foreground">Looking…</p> : null}
            {!searching && q.trim().length >= 2 && !hits.length ? <p className="text-sm text-muted-foreground">No bill with a machine that has no case yet.</p> : null}
            <ul className="flex flex-col gap-2">
              {hits.map((h) => (
                <li key={h.unitId}>
                  <button type="button" onClick={() => setPicked(h)} className="flex w-full items-start gap-3 rounded-2xl border bg-card p-3 text-left hover:border-primary/40">
                    <FileText className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                    <span className="flex flex-col">
                      <span className="font-medium">
                        {h.invoiceNo} · {formatDate(h.date)} · {h.firm}
                      </span>
                      <span className="text-sm text-muted-foreground">
                        {h.farmer}
                        {h.village ? `, ${h.village}` : ""} · {h.machine} <span className="font-mono">{h.serialNo}</span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </FormSection>
      <FormSection title="Where the case stands">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Scheme name" required>
            {(p) => <Input {...p} list="subsidy-schemes" value={scheme} maxLength={120} disabled={pending} onChange={(e) => setScheme(e.target.value)} />}
          </Field>
          <SchemeList schemes={schemes} />
          <Field label="Application number" optional>
            {(p) => <Input {...p} value={appNo} maxLength={60} disabled={pending} onChange={(e) => setAppNo(e.target.value)} />}
          </Field>
          <Field label="Date applied" optional helper="Empty: the bill date">
            {(p) => <Input {...p} type="date" value={applied} max={todayInIndia()} disabled={pending} onChange={(e) => setApplied(e.target.value)} />}
          </Field>
          <Field label="Approved on" optional>
            {(p) => <Input {...p} type="date" value={approvedOn} max={todayInIndia()} disabled={pending} onChange={(e) => setApprovedOn(e.target.value)} />}
          </Field>
          <Field label="Status now" required>
            {(p) => (
              <select {...p} value={status} disabled={pending} onChange={(e) => setStatus(e.target.value as SubsidyStatus)} className={SELECT}>
                {LATER.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Subsidy amount approved (₹)" optional>
            {(p) => <Input {...p} inputMode="decimal" value={approved} disabled={pending} onChange={(e) => setApproved(e.target.value)} />}
          </Field>
        </div>
      </FormSection>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button size="lg" className="self-start" disabled={pending || !picked} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
        {pending ? "Saving…" : "Start case from this bill"}
      </Button>
    </div>
  );
}
