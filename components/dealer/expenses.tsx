"use client";

import { Check, FileText, Loader2, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { FileField } from "@/components/orders/file-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addExpenseAction, decideExpenseAction } from "@/lib/actions/expenses";
import type { ExpenseRow } from "@/lib/dealer-data";
import type { BlobEnv, UploadedFile } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { formatINR } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { todayInIndia } from "@/lib/tickets";
import { rupeesToPaise } from "@/lib/trade/calc";
import { cn } from "@/lib/utils";

const CATEGORIES = ["Fuel", "Travel", "Repairs", "Office", "Other"] as const;
const STATUS = { PENDING: { t: "Waiting for approval", c: "border-amber-200 bg-amber-50 text-amber-900" }, APPROVED: { t: "Approved", c: "border-emerald-200 bg-emerald-50 text-emerald-800" }, REJECTED: { t: "Rejected", c: "border-red-200 bg-red-50 text-red-700" } } as const;

/** "Add expense" for the firm on screen: date, category, amount, note, optional photo of the bill. */
export function AddExpense({ firm, uploadEnv, cranes = [] }: { firm: string | null; uploadEnv: BlobEnv; cranes?: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(todayInIndia());
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("Fuel");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [crane, setCrane] = useState("");
  const [file, setFile] = useState<UploadedFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button size="lg" onClick={() => setOpen(true)} disabled={!firm} title={firm ? undefined : "Choose one firm at the top of the screen first"}>
        <Plus aria-hidden /> Add expense
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add expense</DialogTitle>
            <DialogDescription>For {firm}. Accounts approve it.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Date" required>
              {(p) => <Input {...p} type="date" value={date} max={todayInIndia()} onChange={(e) => setDate(e.target.value)} />}
            </Field>
            <Field label="Category" required>
              {(p) => (
                <select {...p} value={category} onChange={(e) => setCategory(e.target.value as typeof category)} className="h-11 rounded-xl border bg-card px-3 text-base">
                  {CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Amount (₹)" required className="col-span-2">
              {(p) => <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 450" />}
            </Field>
            <Field label="Note" optional={category !== "Other"} required={category === "Other"} className="col-span-2">
              {(p) => <Textarea {...p} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />}
            </Field>
            {cranes.length ? (
              <Field label="For crane" optional className="col-span-2" helper="Diesel, repairs or operator costs of a crane">
                {(p) => (
                  <select {...p} value={crane} onChange={(e) => setCrane(e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                    <option value="">Not for a crane</option>
                    {cranes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            ) : null}
            <Field label="Photo of the bill" optional className="col-span-2">
              {(p) => <FileField id={p.id} kind="PHOTO" env={uploadEnv} value={file} onChange={setFile} onBusyChange={setBusy} />}
            </Field>
          </div>
          {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={pending || busy}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const paise = rupeesToPaise(amount);
                  if (!paise) return setError("Please enter the amount, e.g. 450.");
                  const r = await addExpenseAction({ expenseDate: date, category, amountPaise: paise, note: note || null, fileId: file?.id ?? null, craneId: crane || null, requestKey: key });
                  if (!r.ok) return setError(r.message);
                  toast.success(`Expense ${r.data.expenseNo} added`);
                  setKey(newRequestKey());
                  setAmount("");
                  setNote("");
                  setFile(null);
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />} {pending ? "Saving…" : error ? "Retry" : "Add expense"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The list, with Approve / Reject for Accounts (a reason is needed to reject). */
export function ExpenseList({ rows, canApprove }: { rows: ExpenseRow[]; canApprove: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [rejecting, setRejecting] = useState<ExpenseRow | null>(null);
  const [reason, setReason] = useState("");
  const decide = (id: string, approve: boolean, why?: string) =>
    start(async () => {
      const r = await decideExpenseAction(id, approve, why);
      if (!r.ok) return void toast.error(r.message);
      toast.success(approve ? "Approved" : "Rejected");
      setRejecting(null);
      setReason("");
      router.refresh();
    });
  return (
    <>
      <ul className="flex flex-col gap-2">
        {rows.map((e) => (
          <li key={e.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-4 sm:flex-row sm:items-center sm:gap-4">
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{e.category}</span>
                <span className="font-mono text-sm text-muted-foreground">{e.expenseNo}</span>
                <span className={cn("rounded-full border px-2 py-0.5 text-xs font-medium", STATUS[e.status].c)}>{STATUS[e.status].t}</span>
              </span>
              <span className="block text-sm text-muted-foreground">
                {formatDate(e.date)} · {e.firm}
                {e.crane ? ` · for ${e.crane}` : ""} · by {e.by ?? "—"}
                {e.note ? ` · ${e.note}` : ""}
                {e.status === "REJECTED" && e.rejectReason ? ` · Reason: ${e.rejectReason}` : ""}
              </span>
            </span>
            {e.fileId ? (
              <a href={`/api/files/${e.fileId}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-sm text-primary underline">
                <FileText className="size-4" aria-hidden /> Bill
              </a>
            ) : null}
            <span className="font-semibold tabular-nums sm:w-28 sm:text-right">{formatINR(e.amountPaise)}</span>
            {canApprove && e.status === "PENDING" ? (
              <span className="flex gap-2">
                <Button size="sm" disabled={pending} onClick={() => decide(e.id, true)}>
                  <Check aria-hidden /> Approve
                </Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => setRejecting(e)}>
                  <X aria-hidden /> Reject
                </Button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <Dialog open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject {rejecting?.expenseNo}</DialogTitle>
            <DialogDescription>Please write why, so the person who added it knows.</DialogDescription>
          </DialogHeader>
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" maxLength={300} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={pending || reason.trim().length < 3} onClick={() => rejecting && decide(rejecting.id, false, reason)}>
              Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
