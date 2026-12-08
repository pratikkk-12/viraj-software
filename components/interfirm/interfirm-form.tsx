"use client";

import { initialTerms, TermsPicker, type TermsValue } from "@/components/terms/terms-picker";
import { CheckCircle2, Loader2, Plus, ScanLine, Send, ShieldCheck, Trash2, Truck, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, FormSection } from "@/components/forms/field";
import { ScanBox } from "@/components/scan/scan-box";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { finaliseInterfirmAction } from "@/lib/actions/interfirm";
import { checkUnitForSaleAction } from "@/lib/actions/scan";
import { isIntraState } from "@/lib/firms";
import { formatINR } from "@/lib/pricing";
import { newRequestKey } from "@/lib/request-key-client";
import { rupeesToPaise, tradeLine, tradeTotals } from "@/lib/trade/calc";
import type { getInterfirmFormData } from "@/lib/interfirm-data";

type Data = Awaited<ReturnType<typeof getInterfirmFormData>>;
type Line = { key: string; itemId: string; serials: string[]; qty: string; rate: string; discount: string; gstPct: string };
const newLine = (itemId = ""): Line => ({ key: Math.random().toString(36).slice(2), itemId, serials: [], qty: "1", rate: "", discount: "", gstPct: "" });

/**
 * New interfirm sale: the seller is the firm on screen. Scan the units being sold (only Available
 * units of this firm are accepted), or add quantity products. Then Finalise, or Finalise and dispatch.
 */
export function InterfirmForm({ data, startSerial }: { data: Data; startSerial?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [buyerId, setBuyerId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [withDispatch, setWithDispatch] = useState(false);
  const [vehicleNo, setVehicleNo] = useState("");
  const [driverName, setDriverName] = useState("");
  const [deliveryNo, setDeliveryNo] = useState("");
  const [terms, setTerms] = useState<TermsValue>(() => initialTerms(data.terms.sets));
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const item = (id: string) => data.items.find((i) => i.id === id);
  const buyer = data.buyers.find((b) => b.id === buyerId);
  const intra = isIntraState(data.seller?.stateCode ?? "27", buyer?.stateCode);
  const set = (k: string, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const allSerials = lines.flatMap((l) => l.serials);

  const addUnit = async (text: string) => {
    const r = await checkUnitForSaleAction(text, "interfirm");
    if (!r.ok) return r;
    if (allSerials.includes(r.unit.serialNo)) return { ok: false, message: `${r.unit.serialNo}: Already scanned`, duplicate: true };
    setLines((ls) => {
      const at = ls.find((l) => l.itemId === r.unit.itemId);
      if (at) return ls.map((l) => (l === at ? { ...l, serials: [...l.serials, r.unit.serialNo] } : l));
      return [...ls, { ...newLine(r.unit.itemId), serials: [r.unit.serialNo] }];
    });
    return { ok: true, message: r.message };
  };
  // Opened from a unit's page ("Add to interfirm sale"): that unit is the first line.
  const first = useRef(false);
  useEffect(() => {
    if (!startSerial || first.current) return;
    first.current = true;
    void checkUnitForSaleAction(startSerial, "interfirm").then((r) => {
      if (!r.ok) return setError(r.message);
      setLines([{ ...newLine(r.unit.itemId), serials: [r.unit.serialNo] }]);
    });
  }, [startSerial]);

  const qtyOf = (l: Line) => (item(l.itemId)?.hasSerials ? String(l.serials.length) : l.qty);
  const lineTotal = (l: Line) => {
    const it = item(l.itemId);
    const rate = rupeesToPaise(l.rate);
    if (!it || rate == null || !(Number(qtyOf(l)) > 0)) return null;
    try {
      return tradeLine({ qty: qtyOf(l), ratePaise: rate, discountPaise: rupeesToPaise(l.discount) ?? 0, gstPct: l.gstPct || it.gstPct || "18" }, intra);
    } catch {
      return null;
    }
  };
  const totals = useMemo(() => {
    const ready = lines.map(lineTotal).filter(Boolean);
    if (!ready.length || ready.length !== lines.length) return null;
    try {
      return tradeTotals(lines.map((l) => ({ qty: qtyOf(l), ratePaise: rupeesToPaise(l.rate)!, discountPaise: rupeesToPaise(l.discount) ?? 0, gstPct: l.gstPct || item(l.itemId)?.gstPct || "18" })), intra);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, intra]);

  const save = () => {
    setError(null);
    if (!data.seller) return setError("Choose one firm at the top of the screen first: that firm is the seller.");
    if (!buyerId) return setError("Please choose the firm you are selling to.");
    if (!lines.length) return setError("Scan the units being sold, or add a product.");
    for (const [n, l] of lines.entries()) {
      const it = item(l.itemId);
      if (!it) return setError(`Line ${n + 1}: please choose the product.`);
      if (rupeesToPaise(l.rate) == null) return setError(`Line ${n + 1} (${it.name}): please enter the interfirm rate before GST, e.g. 65000.`);
      if (it.hasSerials && !l.serials.length) return setError(`Line ${n + 1} (${it.name}): scan the units being sold.`);
    }
    start(async () => {
      const r = await finaliseInterfirmAction({
        buyerFirmId: buyerId,
        requestKey: key,
        terms: data.terms.sets.length ? terms : null,
        dispatch: withDispatch ? { vehicleNo, driverName, deliveryNo } : null,
        lines: lines.map((l) => {
          const it = item(l.itemId)!;
          return { itemId: l.itemId, serials: it.hasSerials ? l.serials : undefined, qty: it.hasSerials ? undefined : l.qty, ratePaise: rupeesToPaise(l.rate)!, discountPaise: rupeesToPaise(l.discount) ?? 0, gstPct: l.gstPct || null };
        }),
      });
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      if (withDispatch && !r.data.dispatched && r.data.ewayBillNeeded) toast.warning(`${r.data.invoiceNo} finalised. An e-way bill is needed: add the e-way bill number before dispatch.`, { duration: 10000 });
      else toast.success(`${r.data.invoiceNo} finalised${r.data.dispatched ? " and dispatched" : ""}`);
      router.push(`/interfirm/${r.data.id}`);
    });
  };

  if (!data.seller) return <p className="rounded-2xl border bg-amber-50 p-4 text-amber-900">You&apos;re looking at all firms. Choose the selling firm at the top of the screen first.</p>;

  return (
    <div className="flex flex-col gap-6">
      <FormSection title="Firms" description={`Seller: ${data.seller.shortName}. The matching purchase is created in the buyer firm when you finalise.`}>
        <Field label="Sell to" required>
          {(p) => (
            <select {...p} value={buyerId} onChange={(e) => setBuyerId(e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base md:max-w-sm">
              <option value="">Choose the buyer firm…</option>
              {data.buyers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.shortName}
                </option>
              ))}
            </select>
          )}
        </Field>
        {buyer ? <p className="mt-2 text-sm text-muted-foreground">{intra ? "Same state: CGST + SGST." : "Different states: IGST."}</p> : null}
      </FormSection>

      <FormSection title="Units and products" description={`Scan the units being sold. Only units Available in ${data.seller.shortName} are accepted.`} icon={<ScanLine className="size-5" />}>
        <div className="flex flex-col gap-4">
          <ScanBox onScan={addUnit} placeholder="Scan or type a serial number, then Enter" icon={<ScanLine className="size-5" aria-hidden />} />
          {lines.map((l, n) => {
            const it = item(l.itemId);
            const t = lineTotal(l);
            return (
              <div key={l.key} className="flex flex-col gap-3 rounded-xl border p-3">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-[1fr_5rem_8rem_7rem_5rem]">
                  <Field label={`Product ${n + 1}`} required className="col-span-2 md:col-span-1">
                    {(p) =>
                      it?.hasSerials ? (
                        <Input {...p} readOnly value={`${it.name}${it.model ? ` (${it.model})` : ""}`} className="bg-secondary" />
                      ) : (
                        <select {...p} value={l.itemId} onChange={(e) => set(l.key, { itemId: e.target.value })} className="h-11 min-w-0 rounded-xl border bg-card px-3 text-base">
                          <option value="">Choose…</option>
                          {data.items
                            .filter((i) => !i.hasSerials)
                            .map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.name} ({Number(i.available)} {i.unit} available)
                              </option>
                            ))}
                        </select>
                      )
                    }
                  </Field>
                  <Field label="Qty">{(p) => (it?.hasSerials ? <Input {...p} readOnly value={String(l.serials.length)} className="bg-secondary" /> : <Input {...p} inputMode="decimal" value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })} />)}</Field>
                  <Field label="Rate (₹)" required helper="Interfirm rate, before GST">
                    {(p) => <Input {...p} inputMode="decimal" value={l.rate} onChange={(e) => set(l.key, { rate: e.target.value })} />}
                  </Field>
                  <Field label="Discount (₹)" optional>
                    {(p) => <Input {...p} inputMode="decimal" value={l.discount} onChange={(e) => set(l.key, { discount: e.target.value })} />}
                  </Field>
                  <Field label="GST %">{(p) => <Input {...p} inputMode="decimal" value={l.gstPct} placeholder={it?.gstPct ? String(Number(it.gstPct)) : "18"} onChange={(e) => set(l.key, { gstPct: e.target.value })} />}</Field>
                </div>
                {it?.hasSerials ? (
                  <ul className="flex flex-wrap gap-1.5" aria-label="Units">
                    {l.serials.map((s) => (
                      <li key={s} className="flex items-center gap-1 rounded-full border bg-secondary py-0.5 pr-1 pl-2.5 font-mono text-sm">
                        {s}
                        <button type="button" className="grid size-6 place-items-center rounded-full hover:bg-card" aria-label={`Remove ${s}`} onClick={() => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, serials: x.serials.filter((y) => y !== s) } : x)).filter((x) => !item(x.itemId)?.hasSerials || x.serials.length))}>
                          <X className="size-3.5" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">{t ? `Taxable ${formatINR(t.taxablePaise)} + GST ${formatINR(t.cgstPaise + t.sgstPaise + t.igstPaise)} = ${formatINR(t.totalPaise)}` : ""}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                    <Trash2 aria-hidden /> Remove
                  </Button>
                </div>
              </div>
            );
          })}
          <Button type="button" variant="outline" className="self-start" onClick={() => setLines((ls) => [...ls, newLine()])}>
            <Plus aria-hidden /> Add a quantity product (blades, oil, bolts)
          </Button>
        </div>
      </FormSection>

      <TermsPicker sets={data.terms.sets} canEdit={data.terms.canEdit} value={terms} onChange={setTerms} disabled={pending} />

      <FormSection title="Dispatch" description="Dispatch now, or later from the sale." icon={<Truck className="size-5" />}>
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="size-5" checked={withDispatch} onChange={(e) => setWithDispatch(e.target.checked)} />
          <span className="font-medium">Finalise and dispatch</span>
        </label>
        {withDispatch ? (
          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
            <Field label="Vehicle no." optional>
              {(p) => <Input {...p} value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value.toUpperCase())} maxLength={20} placeholder="MH 42 AB 1234" />}
            </Field>
            <Field label="Driver name" optional>
              {(p) => <Input {...p} value={driverName} onChange={(e) => setDriverName(e.target.value)} maxLength={60} />}
            </Field>
            <Field label="Delivery note no." optional helper="Empty: the next number">
              {(p) => <Input {...p} value={deliveryNo} onChange={(e) => setDeliveryNo(e.target.value)} maxLength={40} />}
            </Field>
          </div>
        ) : null}
      </FormSection>

      <div className="sticky bottom-20 z-10 flex flex-col gap-3 rounded-2xl border bg-card/95 p-4 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between md:bottom-4">
        <div className="min-w-0 text-sm">
          {totals ? (
            <p>
              Taxable {formatINR(totals.taxablePaise)} · GST {formatINR(totals.cgstPaise + totals.sgstPaise + totals.igstPaise)} · <strong>Total {formatINR(totals.totalPaise)}</strong>
            </p>
          ) : (
            <p className="text-muted-foreground">{lines.length ? "Enter the rates to see the total." : "Scan the first unit to start."}</p>
          )}
          {error ? (
            <p className="mt-1 font-medium text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <Button size="lg" onClick={save} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : withDispatch ? <Send aria-hidden /> : <ShieldCheck aria-hidden />}
          {pending ? "Saving…" : error ? "Retry" : withDispatch ? "Finalise and dispatch" : "Finalise"}
        </Button>
      </div>
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <CheckCircle2 className="size-4" aria-hidden /> Finalising locks the invoice and makes the linked purchase in the buyer firm, with the same details. <Link href="/interfirm" className="underline">Back to interfirm sales</Link>
      </p>
    </div>
  );
}
