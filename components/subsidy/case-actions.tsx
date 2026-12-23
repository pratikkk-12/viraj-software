"use client";

import { Link2, Loader2, Pencil, Plus, Unlink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { FileField } from "@/components/orders/file-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addSubsidyDocumentAction, addSubsidyNoteAction, linkSubsidyMoneyAction, moveSubsidyCaseAction, subsidyLinkableAction, unlinkSubsidyMoneyAction, updateSubsidyCaseAction } from "@/lib/actions/subsidy";
import type { BlobEnv, UploadedFile } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { formatINRShort } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { DOC_LABEL, DOC_TYPES, NEEDS_BILL, STATUS_LABEL, STATUS_SHORT, SUBSIDY_STATUSES, type SubsidyDocType, type SubsidyStatus } from "@/lib/subsidy";
import { todayInIndia } from "@/lib/tickets";
import { rupeesToPaise } from "@/lib/trade/calc";
import { cn } from "@/lib/utils";

const SELECT = "h-11 w-full rounded-xl border bg-card px-3 text-base";
const rupeesText = (p: number | null | undefined) => (p == null ? "" : String(p / 100));

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p className="text-sm font-medium text-destructive" role="alert">
      {error}
    </p>
  ) : null;
}

/** Stage chips in one row (wrapping on phones): tap one to move the case, with its date. Rejected asks why. */
export function StatusChips({ caseId, status, billed }: { caseId: string; status: SubsidyStatus; billed: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [to, setTo] = useState<SubsidyStatus | null>(null);
  const [date, setDate] = useState(todayInIndia());
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const blocked = (s: SubsidyStatus) => (NEEDS_BILL.includes(s) && !billed) || ((s === "APPLIED" || s === "APPROVED") && billed);
  const save = () => {
    if (!to) return;
    setError(null);
    start(async () => {
      const r = await moveSubsidyCaseAction(caseId, { status: to, date, reason: to === "REJECTED" ? reason : null }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`Moved to ${STATUS_LABEL[to]}.`);
      setTo(null);
      router.refresh();
    });
  };
  return (
    <>
      <div role="group" aria-label="Move the case" className="flex flex-wrap gap-2">
        {SUBSIDY_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === status}
            disabled={s === status || blocked(s)}
            title={blocked(s) ? (billed ? "The machine is billed" : "Bill the machine first (Make the sale)") : undefined}
            onClick={() => {
              setTo(s);
              setDate(todayInIndia());
              setReason("");
              setError(null);
            }}
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm font-medium transition disabled:cursor-not-allowed",
              s === status ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40 disabled:opacity-40",
            )}
          >
            {STATUS_SHORT[s]}
          </button>
        ))}
      </div>
      <Dialog open={!!to} onOpenChange={(o) => !o && !pending && setTo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move to {to ? STATUS_LABEL[to] : ""}</DialogTitle>
            <DialogDescription>{to === "REJECTED" ? "Write why it was rejected. If a booking amount was taken, refund it below." : "The date this happened. It shows on the case and in its history."}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <Field label="Date" required>
              {(p) => <Input {...p} type="date" value={date} max={todayInIndia()} disabled={pending} onChange={(e) => setDate(e.target.value)} />}
            </Field>
            {to === "REJECTED" ? (
              <Field label="Why was it rejected?" required>
                {(p) => <Textarea {...p} value={reason} maxLength={300} disabled={pending} onChange={(e) => setReason(e.target.value)} />}
              </Field>
            ) : null}
            <ErrorLine error={error} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTo(null)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={save} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** "Edit details": scheme, application number, date applied, and the amounts. */
export function EditCase({ caseId, initial, prices }: { caseId: string; initial: { scheme: string; applicationNo: string | null; appliedOn: string; approvedPaise: number | null; farmerReceivedPaise: number | null }; prices: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [scheme, setScheme] = useState(initial.scheme);
  const [appNo, setAppNo] = useState(initial.applicationNo ?? "");
  const [applied, setApplied] = useState(initial.appliedOn);
  const [approved, setApproved] = useState(rupeesText(initial.approvedPaise));
  const [received, setReceived] = useState(rupeesText(initial.farmerReceivedPaise));
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    setError(null);
    const a = approved.trim() ? rupeesToPaise(approved) : null;
    const b = received.trim() ? rupeesToPaise(received) : null;
    if ((approved.trim() && a == null) || (received.trim() && b == null)) return setError("An amount doesn't look right.");
    start(async () => {
      const r = await updateSubsidyCaseAction(caseId, { scheme, applicationNo: appNo || null, appliedOn: applied, ...(prices ? { approvedPaise: a, farmerReceivedPaise: b } : {}) });
      if (!r.ok) return setError(r.message);
      toast.success(r.data.changed ? "Saved." : "Nothing changed.");
      setOpen(false);
      router.refresh();
    });
  };
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Pencil aria-hidden /> Edit details
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit case details</DialogTitle>
            <DialogDescription>Every change is kept in the case&apos;s history.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Scheme name" required className="sm:col-span-2">
              {(p) => <Input {...p} value={scheme} maxLength={120} disabled={pending} onChange={(e) => setScheme(e.target.value)} />}
            </Field>
            <Field label="Application number" optional>
              {(p) => <Input {...p} value={appNo} maxLength={60} disabled={pending} onChange={(e) => setAppNo(e.target.value)} />}
            </Field>
            <Field label="Date applied" required>
              {(p) => <Input {...p} type="date" value={applied} max={todayInIndia()} disabled={pending} onChange={(e) => setApplied(e.target.value)} />}
            </Field>
            {prices ? (
              <>
                <Field label="Subsidy approved (₹)" optional>
                  {(p) => <Input {...p} inputMode="decimal" value={approved} disabled={pending} onChange={(e) => setApproved(e.target.value)} />}
                </Field>
                <Field label="Farmer says he received (₹)" optional>
                  {(p) => <Input {...p} inputMode="decimal" value={received} disabled={pending} onChange={(e) => setReceived(e.target.value)} />}
                </Field>
              </>
            ) : null}
          </div>
          <ErrorLine error={error} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={save} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

type Linkable = { receipts: { id: string; no: string; date: string; totalPaise: number; isBooking: boolean; invoiceNo: string | null }[]; refunds: { id: string; no: string; date: string; totalPaise: number; reason: string }[] };

/** "Link payment": ties an existing receipt, booking amount or refund of this farmer to the case. Makes no money entry. */
export function LinkPayment({ caseId }: { caseId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [list, setList] = useState<Linkable | null>(null);
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    setOpen(true);
    setError(null);
    setList(null);
    void subsidyLinkableAction(caseId).then((r) => (r.ok ? setList(r.data) : setError(r.message)));
  };
  const link = (v: { receiptId?: string; refundId?: string }, label: string) =>
    start(async () => {
      const r = await linkSubsidyMoneyAction(caseId, v, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success(`${label} linked to the case.`);
      setOpen(false);
      router.refresh();
    });
  const empty = list && !list.receipts.length && !list.refunds.length;
  return (
    <>
      <Button variant="outline" onClick={load}>
        <Link2 aria-hidden /> Link payment
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Link a payment to this case</DialogTitle>
            <DialogDescription>This farmer&apos;s booking amounts, receipts and refunds in this firm that aren&apos;t tied to a case yet. Linking doesn&apos;t change them. Record new money in the usual screens first.</DialogDescription>
          </DialogHeader>
          {!list && !error ? <p className="text-sm text-muted-foreground">Looking…</p> : null}
          {empty ? <p className="text-sm text-muted-foreground">Nothing left to link. Take a booking amount below, or receive payment on the bill, then link it here.</p> : null}
          <ul className="flex flex-col gap-2">
            {list?.receipts.map((r) => (
              <li key={r.id}>
                <button type="button" disabled={pending} onClick={() => link({ receiptId: r.id }, r.no)} className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 rounded-2xl border bg-card p-3 text-left hover:border-primary/40">
                  <span className="flex flex-col">
                    <span className="font-medium">
                      {r.isBooking ? "Booking amount" : "Receipt"} {r.no}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {formatDate(r.date)}
                      {r.invoiceNo ? ` · bill ${r.invoiceNo}` : ""}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">{formatINRShort(r.totalPaise)}</span>
                </button>
              </li>
            ))}
            {list?.refunds.map((r) => (
              <li key={r.id}>
                <button type="button" disabled={pending} onClick={() => link({ refundId: r.id }, r.no)} className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 rounded-2xl border bg-card p-3 text-left hover:border-primary/40">
                  <span className="flex flex-col">
                    <span className="font-medium">Refund {r.no}</span>
                    <span className="text-sm text-muted-foreground">
                      {formatDate(r.date)} · {r.reason}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">−{formatINRShort(r.totalPaise)}</span>
                </button>
              </li>
            ))}
          </ul>
          <ErrorLine error={error} />
        </DialogContent>
      </Dialog>
    </>
  );
}

export function UnlinkPayment({ caseId, linkId, label }: { caseId: string; linkId: number; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      aria-label={`Take ${label} off the case`}
      onClick={() => {
        if (!window.confirm(`Take ${label} off this case? The money itself stays as it is.`)) return;
        start(async () => {
          const r = await unlinkSubsidyMoneyAction(caseId, linkId);
          if (!r.ok) return void toast.error(r.message);
          toast.success(`${label} taken off the case.`);
          router.refresh();
        });
      }}
    >
      <Unlink aria-hidden /> <span className="sr-only sm:not-sr-only">Take off</span>
    </Button>
  );
}

/** Upload a document (approval letter, bill copy, bank proof, photo) and add it to the case. */
export function AddDocument({ caseId, uploadEnv }: { caseId: string; uploadEnv: BlobEnv }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [file, setFile] = useState<UploadedFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState<SubsidyDocType>("APPROVAL");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    if (!file) return setError("Please choose the file first.");
    setError(null);
    start(async () => {
      const r = await addSubsidyDocumentAction(caseId, file.id, type, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      setFile(null);
      toast.success(`${DOC_LABEL[type]} added.`);
      router.refresh();
    });
  };
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-dashed p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What is it?" required>
          {(p) => (
            <select {...p} value={type} disabled={pending} onChange={(e) => setType(e.target.value as SubsidyDocType)} className={SELECT}>
              {DOC_TYPES.map((d) => (
                <option key={d} value={d}>
                  {DOC_LABEL[d]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="File (PDF, JPG or PNG, up to 10 MB)" required>
          {(p) => <FileField id={p.id} kind="SUBSIDY" env={uploadEnv} value={file} onChange={setFile} onBusyChange={setBusy} />}
        </Field>
      </div>
      <ErrorLine error={error} />
      <Button className="self-start" onClick={add} disabled={pending || busy || !file}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />} Add document
      </Button>
    </div>
  );
}

export function AddNote({ caseId }: { caseId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    setError(null);
    start(async () => {
      const r = await addSubsidyNoteAction(caseId, note, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      setNote("");
      router.refresh();
    });
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="subsidy-note" className="sr-only">
        Add a note
      </label>
      <Textarea id="subsidy-note" value={note} maxLength={2000} disabled={pending} placeholder="Add a note, e.g. Called the agriculture office, documents pending" onChange={(e) => setNote(e.target.value)} />
      <ErrorLine error={error} />
      <Button className="self-start" variant="outline" onClick={save} disabled={pending || note.trim().length < 2}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />} Add note
      </Button>
    </div>
  );
}
