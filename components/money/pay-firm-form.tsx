"use client";

import { Loader2, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { payFirmAction } from "@/lib/actions/money";
import { formatDate } from "@/lib/format";
import { NEW_MODES, PAYMENT_MODES, type PaymentMode } from "@/lib/payment-modes";
import { formatINRShort } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { rupeesToPaise } from "@/lib/trade/calc";
import { todayInIndia } from "@/lib/tickets";

type Bank = { id: string; label: string };
interface Payee {
  id: string;
  shortName: string;
  owedPaise: number;
  bills: { id: string; invoiceNo: string; invoiceDate: string; duePaise: number }[];
  banks: Bank[];
}

const sel = "h-12 rounded-md border bg-background px-3";

/** "Pay Main Branch": amount, mode, paid from, paid into, reference, date. Shows which bills it pays (oldest first). */
export function PayFirmForm({ payer, firms }: { payer: { id: string; shortName: string; banks: Bank[] }; firms: Payee[] }) {
  const router = useRouter();
  const owing = firms.filter((f) => f.owedPaise > 0);
  const [payeeId, setPayeeId] = useState(owing[0]?.id ?? firms[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<PaymentMode>("RTGS");
  const [from, setFrom] = useState(payer.banks[0]?.id ?? "");
  const [to, setTo] = useState("");
  const [reference, setReference] = useState("");
  const [date, setDate] = useState(todayInIndia());
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const payee = firms.find((f) => f.id === payeeId);
  const paise = rupeesToPaise(amount) ?? 0;
  const info = PAYMENT_MODES[mode];
  const toBank = to || payee?.banks[0]?.id || "";
  // Which bills it pays, oldest first.
  const covers = (payee?.bills ?? []).map((b, i, all) => {
    const before = all.slice(0, i).reduce((a, x) => a + x.duePaise, 0);
    return { ...b, amt: Math.max(0, Math.min(paise - before, b.duePaise)) };
  });
  const over = payee ? paise - payee.owedPaise : 0;
  return (
    <section className="flex max-w-2xl flex-col gap-4 rounded-2xl border bg-card p-4">
      <p className="text-sm text-muted-foreground">
        Paying from <strong>{payer.shortName}</strong>
      </p>
      <Field label="Pay which firm?" required>
        {(p) => (
          <select {...p} className={sel} value={payeeId} onChange={(e) => (setPayeeId(e.target.value), setTo(""))}>
            {firms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.shortName}
                {f.owedPaise > 0 ? `: owed ${formatINRShort(f.owedPaise)}` : ": nothing owed"}
              </option>
            ))}
          </select>
        )}
      </Field>
      {payee ? (
        <p className="font-semibold">
          {payer.shortName} owes {payee.shortName} {formatINRShort(payee.owedPaise)}
        </p>
      ) : null}
      <Field label="Amount (₹)" required className="sm:max-w-xs">
        {(p) => <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
      </Field>
      {over > 0 ? <p className="font-medium text-destructive">More than owed by {formatINRShort(over)}</p> : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-medium">How was it paid?</legend>
        <div className="flex flex-wrap gap-2">
          {NEW_MODES.map((m) => (
            <Button key={m} type="button" variant={mode === m ? "default" : "outline"} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {PAYMENT_MODES[m].label}
            </Button>
          ))}
        </div>
      </fieldset>
      {info.bank === "required" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`Paid from (${payer.shortName})`} required>
            {(p) => (
              <select {...p} className={sel} value={from} onChange={(e) => setFrom(e.target.value)}>
                {payer.banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={`Paid into (${payee?.shortName ?? ""})`} required>
            {(p) => (
              <select {...p} className={sel} value={toBank} onChange={(e) => setTo(e.target.value)}>
                {(payee?.banks ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      ) : null}
      {info.reference !== "none" ? <Field label={info.referenceLabel} required={info.reference === "required"}>{(p) => <Input {...p} value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />}</Field> : null}
      <Field label="Date" required className="sm:max-w-xs">
        {(p) => <Input {...p} type="date" value={date} max={todayInIndia()} onChange={(e) => setDate(e.target.value)} />}
      </Field>
      {paise > 0 && covers.some((c) => c.amt > 0) ? (
        <div className="rounded-xl border p-3 text-sm">
          <p className="mb-1 font-medium">Pays these bills (oldest first)</p>
          <ul>
            {covers
              .filter((c) => c.amt > 0)
              .map((c) => (
                <li key={c.id} className="flex justify-between gap-2">
                  <span>
                    {c.invoiceNo} · {formatDate(c.invoiceDate)}
                    {c.amt < c.duePaise ? " (part)" : ""}
                  </span>
                  <span>{formatINRShort(c.amt)}</span>
                </li>
              ))}
          </ul>
        </div>
      ) : null}
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        size="lg"
        className="self-start"
        disabled={pending || !payee}
        onClick={() =>
          start(async () => {
            setError(null);
            if (!payee) return;
            const r = await payFirmAction({ payerFirmId: payer.id, payeeFirmId: payee.id, amountPaise: paise, mode, fromBankAccountId: info.bank === "required" ? from || null : null, toBankAccountId: info.bank === "required" ? toBank || null : null, reference: reference || null, date }, key);
            if (!r.ok) return setError(r.message);
            setKey(newRequestKey());
            setAmount("");
            setReference("");
            toast.success(`${r.data.paymentNo} saved · pays ${r.data.bills.join(", ")}${r.data.owedAfterPaise > 0 ? ` · still owed ${formatINRShort(r.data.owedAfterPaise)}` : " · all paid"}`);
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Wallet aria-hidden />} Save payment
      </Button>
    </section>
  );
}
