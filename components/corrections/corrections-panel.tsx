"use client";

import { Ban, FileDown, Loader2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { newPaymentRow, PaymentRows, rowsProblem, rowsToLines, type PaymentRow } from "@/components/payments/payment-rows";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cancelBillAction, createNoteAction } from "@/lib/actions/corrections";
import type { Corrections } from "@/lib/corrections-data";
import { formatDate } from "@/lib/format";
import { formatINRShort } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { rupeesToPaise, tradeTotals } from "@/lib/trade/calc";
import { todayInIndia } from "@/lib/tickets";

type Mode = null | "cancel" | "RETURN" | "PRICE_CUT";

/** On a bill: every correction so far (credit notes, refunds, booking amount kept), and Cancel bill / Return or price cut. */
export function CorrectionsPanel({ saleId, invoiceNo, c, bankOptions }: { saleId: string; invoiceNo: string; c: Corrections; bankOptions: { id: string; label: string }[] }) {
  const [mode, setMode] = useState<Mode>(null);
  const anyAction = c.can.cancel || c.can.returnGoods || c.can.priceCut;
  if (!c.notes.length && !c.refunds.length && !c.keptPaise && !anyAction && !c.can.cancelBlock) return null;
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Undo2 className="size-5 text-primary" aria-hidden /> Corrections
      </h2>
      {c.notes.length || c.refunds.length || c.keptPaise ? (
        <ul className="flex flex-col gap-2 text-sm">
          {c.notes.map((n) => (
            <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
              <div>
                <p className="font-semibold">
                  {n.type === "DEBIT" ? "Debit note" : "Credit note"} {n.noteNo} · {n.kindLabel} · {n.type === "DEBIT" ? "+" : "−"}
                  {formatINRShort(n.totalPaise)}
                </p>
                <p className="text-muted-foreground">
                  {n.kind === "RETURN" ? `${n.lines.map((l) => (l.serials.length ? `${l.description}: ${l.serials.join(", ")}` : `${l.qty} × ${l.description}`)).join("; ")}${n.fromTransit ? " (sent back before it reached the other firm)" : ""}. ` : ""}
                  {formatDate(n.noteDate)}
                  {n.by ? ` by ${n.by}` : ""}: {n.reason}
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <a href={`/api/notes/${n.id}/pdf`} target="_blank" rel="noreferrer">
                  <FileDown aria-hidden /> PDF
                </a>
              </Button>
            </li>
          ))}
          {c.refunds.map((r) => (
            <li key={r.id} className="rounded-xl border p-3">
              <p className="font-semibold">
                Refund {r.refundNo} · {formatINRShort(r.totalPaise)}
              </p>
              <p className="text-muted-foreground">
                {formatDate(r.date)}
                {r.by ? ` by ${r.by}` : ""}: {r.reason}
              </p>
            </li>
          ))}
          {c.keptPaise ? <li className="rounded-xl border p-3 font-semibold">{formatINRShort(c.keptPaise)} kept as booking amount for the customer</li> : null}
        </ul>
      ) : null}
      {c.todayLocked ? <p className="text-sm text-muted-foreground">GST is filed up to {c.locked}. Corrections go in an open month.</p> : null}
      {c.interfirmHint ? <p className="text-sm text-muted-foreground">{c.interfirmHint}</p> : null}
      {mode === null ? (
        <div className="flex flex-wrap gap-2">
          {c.can.returnGoods ? (
            <Button variant="outline" size="lg" onClick={() => setMode("RETURN")}>
              <Undo2 aria-hidden /> Return goods
            </Button>
          ) : null}
          {c.can.priceCut ? (
            <Button variant="outline" size="lg" onClick={() => setMode("PRICE_CUT")}>
              Price cut
            </Button>
          ) : null}
          {c.can.cancel ? (
            <Button variant="outline" size="lg" className="text-destructive" onClick={() => setMode("cancel")}>
              <Ban aria-hidden /> Cancel bill
            </Button>
          ) : null}
        </div>
      ) : mode === "cancel" ? (
        <CancelForm saleId={saleId} invoiceNo={invoiceNo} c={c} bankOptions={bankOptions} onClose={() => setMode(null)} />
      ) : (
        <NoteForm saleId={saleId} kind={mode} c={c} bankOptions={bankOptions} onClose={() => setMode(null)} />
      )}
      {c.can.cancelBlock && mode === null ? <p className="text-sm text-muted-foreground">Cancel bill: {c.can.cancelBlock}</p> : null}
    </section>
  );
}

function MoneyChoice({ amountPaise, money, setMoney, rows, setRows, bankOptions, disabled, what }: { amountPaise: number; money: "REFUND" | "BOOKING" | null; setMoney: (m: "REFUND" | "BOOKING") => void; rows: PaymentRow[]; setRows: (r: PaymentRow[]) => void; bankOptions: { id: string; label: string }[]; disabled: boolean; what: string }) {
  return (
    <fieldset className="flex flex-col gap-2 rounded-xl border p-3">
      <legend className="px-1 font-medium">
        {formatINRShort(amountPaise)} {what}. What happens to it?
      </legend>
      <div className="flex flex-wrap gap-2">
        {(["REFUND", "BOOKING"] as const).map((m) => (
          <Button key={m} type="button" variant={money === m ? "default" : "outline"} aria-pressed={money === m} onClick={() => setMoney(m)} disabled={disabled}>
            {m === "REFUND" ? "Refund" : "Keep as booking amount"}
          </Button>
        ))}
      </div>
      {money === "REFUND" ? <PaymentRows rows={rows} onChange={setRows} totalPaise={amountPaise} bankOptions={bankOptions} disabled={disabled} paying /> : null}
    </fieldset>
  );
}

function useSave() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  return { router, pending, start, key, setKey, error, setError };
}

function CancelForm({ saleId, invoiceNo, c, bankOptions, onClose }: { saleId: string; invoiceNo: string; c: Corrections; bankOptions: { id: string; label: string }[]; onClose: () => void }) {
  const f = useSave();
  const [reason, setReason] = useState("");
  const [money, setMoney] = useState<"REFUND" | "BOOKING" | null>(null);
  const [rows, setRows] = useState<PaymentRow[]>(() => [newPaymentRow(String(c.receivedPaise / 100))]);
  const [onSite, setOnSite] = useState(false);
  const received = c.interfirm ? 0 : c.receivedPaise;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-destructive/40 p-3">
      <p className="font-semibold">Cancel bill {invoiceNo}</p>
      <p className="text-sm text-muted-foreground">For a bill that was a mistake. It stays in every list, marked Cancelled, and its number is never used again. {c.interfirm ? "The matching purchase in the other firm is cancelled too." : "The units go back to Available, the stock comes back, the warranty ends and the points are taken back."}</p>
      <Field label="Why is it cancelled?" required>
        {(p) => <Textarea {...p} value={reason} maxLength={300} placeholder="Wrong customer" onChange={(e) => setReason(e.target.value)} />}
      </Field>
      {received > 0 ? <MoneyChoice amountPaise={received} money={money} setMoney={setMoney} rows={rows} setRows={setRows} bankOptions={bankOptions} disabled={f.pending} what="was received on this bill" /> : null}
      {c.einvDone ? (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 size-5" checked={onSite} onChange={(e) => setOnSite(e.target.checked)} />I cancelled it on the e-invoice site
        </label>
      ) : null}
      {f.error ? (
        <p className="font-medium text-destructive" role="alert">
          {f.error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          size="lg"
          variant="destructive"
          disabled={f.pending}
          onClick={() =>
            f.start(async () => {
              f.setError(null);
              if (money === "REFUND") {
                const problem = rowsProblem(rows, received);
                if (problem) return f.setError(problem);
              }
              const r = await cancelBillAction(saleId, { reason, money: received > 0 ? money : null, refundLines: money === "REFUND" ? rowsToLines(rows) : null, einvCancelledOnSite: onSite }, f.key);
              if (!r.ok) return f.setError(r.message);
              f.setKey(newRequestKey());
              toast.success(`Bill ${r.data.invoiceNo} cancelled`);
              onClose();
              f.router.refresh();
            })
          }
        >
          {f.pending ? <Loader2 className="animate-spin" aria-hidden /> : <Ban aria-hidden />}
          {f.pending ? "Cancelling…" : "Cancel bill"}
        </Button>
        <Button size="lg" variant="ghost" disabled={f.pending} onClick={onClose}>
          Back
        </Button>
      </div>
    </div>
  );
}

function NoteForm({ saleId, kind, c, bankOptions, onClose }: { saleId: string; kind: "RETURN" | "PRICE_CUT"; c: Corrections; bankOptions: { id: string; label: string }[]; onClose: () => void }) {
  const f = useSave();
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(todayInIndia());
  const [qty, setQty] = useState<Record<number, string>>({});
  const [picked, setPicked] = useState<Record<number, string[]>>({});
  const [amount, setAmount] = useState<Record<number, string>>({});
  const [money, setMoney] = useState<"REFUND" | "BOOKING" | null>(null);
  const [rows, setRows] = useState<PaymentRow[]>(() => [newPaymentRow()]);
  const lines = kind === "RETURN" ? c.lines.filter((l) => l.returnable > 0) : c.lines.filter((l) => l.cutLeftPaise > 0);
  const chosen = lines
    .map((l) => {
      if (kind === "PRICE_CUT") {
        const a = rupeesToPaise(amount[l.id]) ?? 0;
        return a > 0 ? { l, input: { saleLineId: l.id, amountPaise: a }, calc: { qty: "1", ratePaise: a, discountPaise: 0, gstPct: l.gstPct } } : null;
      }
      const n = l.hasSerials ? (picked[l.id] ?? []).length : Number(qty[l.id] || 0);
      if (!(n > 0)) return null;
      return { l, input: { saleLineId: l.id, qty: String(n), serials: l.hasSerials ? picked[l.id] : null }, calc: { qty: String(n), ratePaise: l.ratePaise, discountPaise: Math.round((l.discountPaise * n) / l.qty), gstPct: l.gstPct } };
    })
    .filter((x) => x !== null);
  const totalPaise = chosen.length ? tradeTotals(chosen.map((x) => x.calc), c.intraState).totalPaise : 0;
  const excess = c.interfirm ? 0 : Math.max(0, totalPaise - Math.max(0, c.duePaise));
  return (
    <div className="flex flex-col gap-3 rounded-xl border p-3">
      <p className="font-semibold">{kind === "RETURN" ? "Return goods (credit note)" : "Price cut (credit note)"}</p>
      <ul className="flex flex-col gap-3">
        {lines.map((l) => (
          <li key={l.id} className="flex flex-col gap-2 rounded-lg border p-3">
            <p className="font-medium">{l.description}</p>
            {kind === "PRICE_CUT" ? (
              <Field label={`Cut before GST (up to ${formatINRShort(l.cutLeftPaise)})`}>{(p) => <Input {...p} inputMode="decimal" value={amount[l.id] ?? ""} onChange={(e) => setAmount({ ...amount, [l.id]: e.target.value })} />}</Field>
            ) : l.hasSerials ? (
              <div className="flex flex-wrap gap-2">
                {l.serialsBack.map((sn) => {
                  const on = (picked[l.id] ?? []).includes(sn);
                  return (
                    <Button key={sn} type="button" variant={on ? "default" : "outline"} aria-pressed={on} onClick={() => setPicked({ ...picked, [l.id]: on ? (picked[l.id] ?? []).filter((x) => x !== sn) : [...(picked[l.id] ?? []), sn] })}>
                      {on ? "✓ " : ""}
                      {sn}
                    </Button>
                  );
                })}
              </div>
            ) : (
              <Field label={`How many come back (up to ${l.returnable} ${l.unit})`}>{(p) => <Input {...p} inputMode="decimal" value={qty[l.id] ?? ""} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />}</Field>
            )}
          </li>
        ))}
      </ul>
      <Field label="Reason" required>
        {(p) => <Textarea {...p} value={reason} maxLength={300} placeholder={kind === "RETURN" ? "Customer returned it" : "Agreed discount"} onChange={(e) => setReason(e.target.value)} />}
      </Field>
      <Field label="Date" required className="sm:max-w-xs">
        {(p) => <Input {...p} type="date" value={date} max={todayInIndia()} onChange={(e) => setDate(e.target.value)} />}
      </Field>
      {totalPaise > 0 ? <p className="font-semibold">Credit note total {formatINRShort(totalPaise)} (with GST)</p> : null}
      {excess > 0 ? <MoneyChoice amountPaise={excess} money={money} setMoney={setMoney} rows={rows} setRows={setRows} bankOptions={bankOptions} disabled={f.pending} what="was paid more than the bill now comes to" /> : null}
      {f.error ? (
        <p className="font-medium text-destructive" role="alert">
          {f.error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          size="lg"
          disabled={f.pending}
          onClick={() =>
            f.start(async () => {
              f.setError(null);
              if (!chosen.length) return f.setError(kind === "RETURN" ? "Please choose what is coming back." : "Please enter the amount on at least one line.");
              if (excess > 0 && money === "REFUND") {
                const problem = rowsProblem(rows, excess);
                if (problem) return f.setError(problem);
              }
              const r = await createNoteAction(saleId, { kind, reason, date, lines: chosen.map((x) => x.input), money: excess > 0 ? money : null, refundLines: excess > 0 && money === "REFUND" ? rowsToLines(rows) : null }, f.key);
              if (!r.ok) return f.setError(r.message);
              f.setKey(newRequestKey());
              toast.success(`Credit note ${r.data.noteNo} saved${r.data.einvoiceNeeded ? " · E-invoice needed" : ""}`);
              onClose();
              f.router.refresh();
            })
          }
        >
          {f.pending ? <Loader2 className="animate-spin" aria-hidden /> : <Undo2 aria-hidden />}
          {f.pending ? "Saving…" : "Save credit note"}
        </Button>
        <Button size="lg" variant="ghost" disabled={f.pending} onClick={onClose}>
          Back
        </Button>
      </div>
    </div>
  );
}
