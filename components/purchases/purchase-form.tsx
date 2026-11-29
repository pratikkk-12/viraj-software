"use client";

import { CheckCircle2, Loader2, Plus, Printer, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { FileField } from "@/components/orders/file-field";
import { Field, FormSection } from "@/components/forms/field";
import { SerialCollector } from "@/components/scan/serial-collector";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createPurchaseAction } from "@/lib/actions/purchases";
import type { BlobEnv, UploadedFile } from "@/lib/files";
import { isIntraState, stateFromGstin } from "@/lib/firms";
import { formatINR } from "@/lib/pricing";
import { rupeesToPaise, tradeLine, tradeTotals } from "@/lib/trade/calc";
import { todayInIndia } from "@/lib/tickets";
import { newRequestKey } from "@/lib/request-key-client";
import type { getPurchaseFormData } from "@/lib/units-data";

type Data = Awaited<ReturnType<typeof getPurchaseFormData>>;
type Line = { key: string; itemId: string; qty: string; rate: string; discount: string; gstPct: string; serials: string[] };

const blank = (): Line => ({ key: Math.random().toString(36).slice(2), itemId: "", qty: "1", rate: "", discount: "", gstPct: "", serials: [] });

/** Supplier purchase: lines with GST and, for products with serial numbers, one serial per unit. */
export function PurchaseForm({ data, uploadEnv }: { data: Data; uploadEnv: BlobEnv }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [supplierId, setSupplierId] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(todayInIndia());
  const [bill, setBill] = useState<UploadedFile | null>(null);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [key, setKey] = useState(newRequestKey);
  const [done, setDone] = useState<{ id: string; purchaseNo: string; units: { serialNo: string }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const item = (id: string) => data.items.find((i) => i.id === id);
  const supplier = data.suppliers.find((s) => s.id === supplierId);
  const intra = isIntraState(data.firm?.stateCode ?? "27", stateFromGstin(supplier?.gstin));
  const set = (k: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)));

  const preview = useMemo(() => {
    try {
      const ready = lines.filter((l) => l.itemId && rupeesToPaise(l.rate) != null && Number(qtyOf(l, item(l.itemId)?.hasSerials)) > 0);
      if (!ready.length) return null;
      return tradeTotals(
        ready.map((l) => ({ qty: qtyOf(l, item(l.itemId)?.hasSerials), ratePaise: rupeesToPaise(l.rate)!, discountPaise: rupeesToPaise(l.discount) ?? 0, gstPct: l.gstPct || item(l.itemId)?.gstPct || "18" })),
        intra,
      );
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, intra]);

  const save = () => {
    setError(null);
    if (!data.firm) return setError("Choose one firm at the top of the screen first.");
    if (!supplierId) return setError("Please choose the supplier.");
    for (const [n, l] of lines.entries()) {
      const it = item(l.itemId);
      if (!it) return setError(`Line ${n + 1}: please choose the product.`);
      if (rupeesToPaise(l.rate) == null) return setError(`Line ${n + 1} (${it.name}): please enter the rate before GST, e.g. 60000.`);
      if (it.hasSerials && !l.serials.length) return setError(`Line ${n + 1} (${it.name}): scan or type one serial number for each unit.`);
    }
    start(async () => {
      const r = await createPurchaseAction({
        supplierId,
        supplierInvoiceNo: invoiceNo,
        supplierInvoiceDate: invoiceDate,
        fileId: bill?.id ?? null,
        note: note || null,
        requestKey: key,
        lines: lines.map((l) => {
          const it = item(l.itemId)!;
          return { itemId: l.itemId, qty: qtyOf(l, it.hasSerials), ratePaise: rupeesToPaise(l.rate)!, discountPaise: rupeesToPaise(l.discount) ?? 0, gstPct: l.gstPct || null, serials: it.hasSerials ? l.serials : undefined };
        }),
      });
      if (!r.ok) return setError(r.message);
      toast.success(`Purchase ${r.data.purchaseNo} saved`);
      setDone(r.data);
      router.refresh();
    });
  };

  if (done) {
    const labels = (size: string) => `/api/labels/units?${new URLSearchParams({ purchase: done.id, size })}`;
    return (
      <div className="flex flex-col gap-4 rounded-2xl border bg-card p-6">
        <p className="flex items-center gap-2 text-lg font-semibold text-emerald-700">
          <CheckCircle2 className="size-6" aria-hidden /> Purchase {done.purchaseNo} saved
        </p>
        <p className="text-muted-foreground">{done.units.length ? `${done.units.length} units are now Available in ${data.firm?.shortName}: ${done.units.map((u) => u.serialNo).join(", ")}.` : `The stock is now Available in ${data.firm?.shortName}.`}</p>
        <div className="flex flex-wrap gap-2">
          {done.units.length ? (
            <>
              <Button asChild>
                <a href={labels("thermal")} target="_blank" rel="noopener">
                  <Printer aria-hidden /> Print labels (50 × 25 mm)
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={labels("a4")} target="_blank" rel="noopener">
                  <Printer aria-hidden /> Print labels (A4 sheet)
                </a>
              </Button>
            </>
          ) : null}
          <Button asChild variant="outline">
            <Link href={`/inventory/purchases/${done.id}`}>Open purchase</Link>
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setDone(null);
              setLines([blank()]);
              setInvoiceNo("");
              setBill(null);
              setNote("");
              setKey(newRequestKey());
            }}
          >
            <Plus aria-hidden /> Another purchase
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <FormSection title="Supplier and invoice" description={data.firm ? `Recorded in ${data.firm.shortName}.` : "Choose one firm at the top of the screen first."}>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Field label="Supplier" required>
            {(p) => (
              <select {...p} value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                <option value="">Choose…</option>
                {data.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Supplier's invoice number" required helper="As printed on their bill">
            {(p) => <Input {...p} value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} maxLength={60} />}
          </Field>
          <Field label="Supplier's invoice date" required>
            {(p) => <Input {...p} type="date" value={invoiceDate} max={todayInIndia()} onChange={(e) => setInvoiceDate(e.target.value)} />}
          </Field>
          <Field label="Bill (photo or PDF)" optional>
            {(p) => <FileField id={p.id} kind="BILL" env={uploadEnv} value={bill} onChange={setBill} onBusyChange={setUploading} />}
          </Field>
        </div>
      </FormSection>

      <FormSection title="Products" description={intra ? "Same state: CGST + SGST." : "Different state: IGST."}>
        <div className="flex flex-col gap-4">
          {lines.map((l, n) => {
            const it = item(l.itemId);
            const t = lineTotal(l, it, intra);
            return (
              <div key={l.key} className="flex flex-col gap-3 rounded-xl border p-3">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-[1fr_6rem_8rem_7rem_5rem]">
                  <Field label={`Product ${n + 1}`} required className="col-span-2 md:col-span-1">
                    {(p) => (
                      <select {...p} value={l.itemId} onChange={(e) => set(l.key, { itemId: e.target.value, gstPct: "", serials: [], rate: item(e.target.value)?.lastRatePaise ? String(item(e.target.value)!.lastRatePaise! / 100) : l.rate })} className="h-11 min-w-0 rounded-xl border bg-card px-3 text-base">
                        <option value="">Choose…</option>
                        {data.items.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.name}
                            {i.model ? ` (${i.model})` : ""}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <Field label="Qty" required>
                    {(p) =>
                      it?.hasSerials ? (
                        <Input {...p} value={String(l.serials.length)} readOnly aria-readonly className="bg-secondary" />
                      ) : (
                        <Input {...p} inputMode="decimal" value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })} />
                      )
                    }
                  </Field>
                  <Field label="Rate (₹)" required helper="Per unit, before GST">
                    {(p) => <Input {...p} inputMode="decimal" value={l.rate} onChange={(e) => set(l.key, { rate: e.target.value })} />}
                  </Field>
                  <Field label="Discount (₹)" optional>
                    {(p) => <Input {...p} inputMode="decimal" value={l.discount} onChange={(e) => set(l.key, { discount: e.target.value })} />}
                  </Field>
                  <Field label="GST %">
                    {(p) => <Input {...p} inputMode="decimal" value={l.gstPct} placeholder={it?.gstPct ? String(Number(it.gstPct)) : "18"} onChange={(e) => set(l.key, { gstPct: e.target.value })} />}
                  </Field>
                </div>
                {it?.hasSerials ? <SerialCollector value={l.serials} onChange={(serials) => set(l.key, { serials })} /> : null}
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">{t ? `Taxable ${formatINR(t.taxablePaise)} + GST ${formatINR(t.cgstPaise + t.sgstPaise + t.igstPaise)} = ${formatINR(t.totalPaise)}` : ""}</span>
                  {lines.length > 1 ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                      <Trash2 aria-hidden /> Remove line
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
          <Button type="button" variant="outline" className="self-start" onClick={() => setLines((ls) => [...ls, blank()])}>
            <Plus aria-hidden /> Add product
          </Button>
        </div>
      </FormSection>

      <FormSection title="Note" description="Anything worth remembering about this delivery.">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} aria-label="Note" />
      </FormSection>

      <div className="sticky bottom-20 z-10 flex flex-col gap-3 rounded-2xl border bg-card/95 p-4 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between md:bottom-4">
        <div className="min-w-0 text-sm">
          {preview ? (
            <p>
              <span className="text-muted-foreground">Taxable</span> {formatINR(preview.taxablePaise)} · <span className="text-muted-foreground">{intra ? "CGST + SGST" : "IGST"}</span> {formatINR(preview.cgstPaise + preview.sgstPaise + preview.igstPaise)} · <strong>Total {formatINR(preview.totalPaise)}</strong>
            </p>
          ) : (
            <p className="text-muted-foreground">Add the products to see the total.</p>
          )}
          {error ? <p className="mt-1 font-medium text-destructive" role="alert">{error}</p> : null}
        </div>
        <Button onClick={save} disabled={pending || uploading} size="lg">
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
          {pending ? "Saving…" : error ? "Retry" : "Save purchase"}
        </Button>
      </div>
    </div>
  );
}

function lineTotal(l: Line, it: Data["items"][number] | undefined, intra: boolean) {
  const rate = rupeesToPaise(l.rate);
  if (!it || rate == null) return null;
  try {
    return tradeLine({ qty: qtyOf(l, it.hasSerials), ratePaise: rate, discountPaise: rupeesToPaise(l.discount) ?? 0, gstPct: l.gstPct || it.gstPct || "18" }, intra);
  } catch {
    return null;
  }
}

function qtyOf(l: Line, hasSerials?: boolean) {
  return hasSerials ? String(l.serials.length) : l.qty.trim();
}
