"use client";

import { Loader2, Plus, ScanLine, Trash2, Truck, Wallet, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { useCan, useMe } from "@/components/auth/permissions-provider";
import { Field, FormSection } from "@/components/forms/field";
import { ScanBox } from "@/components/scan/scan-box";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveAndDeliverAction } from "@/lib/actions/sales";
import { markEnquiryWonForSaleAction } from "@/lib/actions/enquiries";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { bookingBalanceAction } from "@/lib/actions/money";
import { checkUnitForSaleAction } from "@/lib/actions/scan";
import { formatINR } from "@/lib/pricing";
import { isIntraState, stateFromGstin } from "@/lib/firms";
import { newRequestKey } from "@/lib/request-key-client";
import { todayInIndia } from "@/lib/tickets";
import { rupeesToPaise, tradeLine, tradeTotals } from "@/lib/trade/calc";
import type { getSaleFormData } from "@/lib/sales-data";
import { CustomerPicker, type PickedCustomer } from "./customer-picker";
import { initialTerms, TermsPicker, type TermsValue } from "@/components/terms/terms-picker";
import { newPaymentRow, PaymentRows, rowsProblem, rowsToLines, type PaymentRow } from "@/components/payments/payment-rows";

type Data = Awaited<ReturnType<typeof getSaleFormData>>;
type Line = { key: string; itemId: string; serials: string[]; qty: string; rate: string; discount: string; gstPct: string };
const newLine = (itemId = "", rate = ""): Line => ({ key: Math.random().toString(36).slice(2), itemId, serials: [], qty: "1", rate, discount: "", gstPct: "" });
const rupees = (paise: number | null | undefined) => (paise != null ? String(paise / 100) : "");

/**
 * New sale (the firm on screen): customer, then products (scan the unit for products with serial
 * numbers), selling price, discount and GST. "Save and deliver" makes the GST invoice, the delivery,
 * one stock deduction and the warranty. The salesperson sees only the customer, product,
 * available serial numbers and selling prices.
 */
export function SaleForm({ data, startSerial, begin }: { data: Data; startSerial?: string; begin?: { customer?: PickedCustomer | null; productId?: string | null; enquiry?: { id: string; leadNo: string } | null; subsidy?: { id: string; caseNo: string } | null } }) {
  const router = useRouter();
  const me = useMe();
  const canBook = useCan()("bookings.manage");
  const [pending, start] = useTransition();
  const [customer, setCustomer] = useState<PickedCustomer | null>(begin?.customer ?? null);
  // From an enquiry ("Make the sale"): a quantity product is added; a product with serial numbers waits for its unit to be scanned.
  const startItem = begin?.productId ? data.items.find((i) => i.id === begin.productId) : undefined;
  const [lines, setLines] = useState<Line[]>(startItem && !startItem.hasSerials ? [newLine(startItem.id, rupees(startItem.sellingPricePaise))] : []);
  const [askWon, setAskWon] = useState<{ saleId: string; enquiry: { id: string; leadNo: string; name: string } } | null>(null);
  const [deliveryDate, setDeliveryDate] = useState(todayInIndia());
  const [deliveryNo, setDeliveryNo] = useState("");
  const [deliveredBy, setDeliveredBy] = useState(me.name ?? "");
  const [soldBy, setSoldBy] = useState(data.soldByDefault ?? "");
  const [payRows, setPayRows] = useState<PaymentRow[]>(() => [newPaymentRow()]);
  // "Use booking amount ₹X": the customer's booking balance in this firm, looked up when the customer is chosen.
  const [booking, setBooking] = useState<{ customerId: string; balancePaise: number } | null>(null);
  const [useBooking, setUseBooking] = useState(false);
  const subsidyStart = !!begin?.subsidy;
  useEffect(() => {
    if (!customer || !data.firm || !canBook) return;
    let live = true;
    void bookingBalanceAction(data.firm.id, customer.id).then((r) => {
      if (!live) return;
      setBooking(r.ok ? { customerId: customer.id, balancePaise: r.data.balancePaise } : null);
      // A subsidy case: the bill uses the booking amount taken when the farmer applied.
      if (r.ok && r.data.balancePaise > 0 && subsidyStart && customer.id === begin?.customer?.id) setUseBooking(true);
    });
    return () => {
      live = false;
    };
  }, [customer, data.firm, canBook, subsidyStart, begin?.customer?.id]);
  // A subsidy case's bill starts with the firm's "Subsidy" terms, when it has a set by that name.
  const [terms, setTerms] = useState<TermsValue>(() => {
    const sub = begin?.subsidy ? data.terms.sets.find((t) => /subsidy/i.test(t.name)) : undefined;
    return sub ? { setId: sub.id, lines: null } : initialTerms(data.terms.sets);
  });
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const item = (id: string) => data.items.find((i) => i.id === id);
  const set = (k: string, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const serials = lines.flatMap((l) => l.serials);

  const addUnit = async (text: string) => {
    const r = await checkUnitForSaleAction(text, "sale");
    if (!r.ok) return r;
    if (serials.includes(r.unit.serialNo)) return { ok: false, message: `${r.unit.serialNo}: Already scanned`, duplicate: true };
    setLines((ls) => [...ls, { ...newLine(r.unit.itemId, rupees(r.unit.sellingPricePaise)), serials: [r.unit.serialNo] }]);
    return { ok: true, message: r.message };
  };
  const first = useRef(false);
  useEffect(() => {
    if (!startSerial || first.current) return;
    first.current = true;
    void checkUnitForSaleAction(startSerial, "sale").then((r) => (r.ok ? setLines([{ ...newLine(r.unit.itemId, rupees(r.unit.sellingPricePaise)), serials: [r.unit.serialNo] }]) : setError(r.message)));
  }, [startSerial]);

  // Same state: CGST + SGST; a customer with a GSTIN of another state: IGST (worked out again on the server).
  const intra = isIntraState(data.firm?.stateCode ?? "27", stateFromGstin(customer?.gstin) ?? data.firm?.stateCode);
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
    if (!lines.length || lines.some((l) => !lineTotal(l))) return null;
    return tradeTotals(lines.map((l) => ({ qty: qtyOf(l), ratePaise: rupeesToPaise(l.rate)!, discountPaise: rupeesToPaise(l.discount) ?? 0, gstPct: l.gstPct || item(l.itemId)?.gstPct || "18" })), intra);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, intra]);
  const bookingLeft = booking && customer && booking.customerId === customer.id ? booking.balancePaise : 0;
  const bookingUsed = useBooking && totals ? Math.min(bookingLeft, totals.totalPaise) : 0;

  const save = () => {
    setError(null);
    if (!data.firm) return setError("Choose one firm at the top of the screen first.");
    if (!customer) return setError("Please choose the customer (or add a new one).");
    if (!lines.length) return setError("Scan the unit being sold, or add a product.");
    for (const [n, l] of lines.entries()) {
      const it = item(l.itemId);
      if (!it) return setError(`Line ${n + 1}: please choose the product.`);
      if (rupeesToPaise(l.rate) == null) return setError(`Line ${n + 1} (${it.name}): please enter the selling price before GST.`);
    }
    const payProblem = data.canReceive ? rowsProblem(payRows, totals ? totals.totalPaise - bookingUsed : null) : null;
    if (payProblem) return setError(payProblem);
    const payments = data.canReceive ? rowsToLines(payRows) : [];
    start(async () => {
      const r = await saveAndDeliverAction({
        customerId: customer.id,
        enquiryId: begin?.enquiry?.id ?? null,
        subsidyCaseId: begin?.subsidy?.id ?? null,
        requestKey: key,
        delivery: { deliveryDate, deliveryNo: deliveryNo || null, deliveredBy: deliveredBy || null },
        soldByEmployeeId: soldBy || null,
        payments: payments.length ? payments : null,
        useBookingPaise: bookingUsed || null,
        terms: data.terms.sets.length ? terms : null,
        lines: lines.map((l) => {
          const it = item(l.itemId)!;
          return { itemId: l.itemId, serials: it.hasSerials ? l.serials : undefined, qty: it.hasSerials ? undefined : l.qty, ratePaise: rupeesToPaise(l.rate)!, discountPaise: rupeesToPaise(l.discount) ?? 0, gstPct: l.gstPct || null };
        }),
      });
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      setPayRows([newPaymentRow()]);
      toast.success(`Invoice ${r.data.invoiceNo} saved and delivered (${r.data.deliveryNo})${begin?.enquiry ? `. Enquiry ${begin.enquiry.leadNo} is Won.` : ""}${begin?.subsidy ? `. Subsidy case ${begin.subsidy.caseNo} is Machine billed.` : ""}`);
      if (begin?.subsidy) return router.push(`/subsidy/${begin.subsidy.id}`);
      // A customer with an open enquiry: one tap to mark it Won with this bill.
      if (r.data.openEnquiry) return setAskWon({ saleId: r.data.id, enquiry: r.data.openEnquiry });
      router.push(`/sales/${r.data.id}`);
    });
  };

  if (!data.firm) return <p className="rounded-2xl border bg-amber-50 p-4 text-amber-900">You&apos;re looking at all firms. Choose the selling firm at the top of the screen first.</p>;

  return (
    <div className="flex flex-col gap-6">
      {begin?.subsidy ? (
        <p className="rounded-2xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-100" data-testid="from-subsidy">
          Making the sale for subsidy case <strong>{begin.subsidy.caseNo}</strong>. Saving links this bill and serial to the case and moves it to Machine billed.
          {startItem?.hasSerials ? ` Scan the ${startItem.name} being sold.` : ""}
        </p>
      ) : null}
      {begin?.enquiry ? (
        <p className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="from-enquiry">
          Making the sale for enquiry <strong>{begin.enquiry.leadNo}</strong>. Saving marks it Won and links it to this bill.
          {startItem?.hasSerials ? ` Scan the ${startItem.name} being sold.` : ""}
        </p>
      ) : null}
      <AskWonDialog
        ask={askWon}
        onDone={() => {
          const id = askWon?.saleId;
          setAskWon(null);
          if (id) router.push(`/sales/${id}`);
        }}
      />
      <FormSection title="Customer" description="Shared by all firms. Search by name, mobile, village, bill number or serial number.">
        <CustomerPicker value={customer} onChange={setCustomer} />
      </FormSection>

      <FormSection title="Products" description={`Scan the unit being sold. Only units Available in ${data.firm.shortName} are accepted.`} icon={<ScanLine className="size-5" />}>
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
                        <select {...p} value={l.itemId} onChange={(e) => set(l.key, { itemId: e.target.value, rate: rupees(item(e.target.value)?.sellingPricePaise) })} className="h-11 min-w-0 rounded-xl border bg-card px-3 text-base">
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
                  <Field label="Qty">{(p) => (it?.hasSerials ? <Input {...p} readOnly value="1" className="bg-secondary" /> : <Input {...p} inputMode="decimal" value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })} />)}</Field>
                  <Field label="Price (₹)" required helper="Before GST">
                    {(p) => <Input {...p} inputMode="decimal" value={l.rate} onChange={(e) => set(l.key, { rate: e.target.value })} />}
                  </Field>
                  <Field label="Discount (₹)" optional>
                    {(p) => <Input {...p} inputMode="decimal" value={l.discount} onChange={(e) => set(l.key, { discount: e.target.value })} />}
                  </Field>
                  <Field label="GST %">{(p) => <Input {...p} inputMode="decimal" value={l.gstPct} placeholder={it?.gstPct ? String(Number(it.gstPct)) : "18"} onChange={(e) => set(l.key, { gstPct: e.target.value })} />}</Field>
                </div>
                {l.serials.length ? (
                  <p className="flex items-center gap-2 text-sm">
                    <span className="rounded-full border bg-secondary px-2.5 py-0.5 font-mono">{l.serials[0]}</span>
                    <button type="button" className="text-muted-foreground underline" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                      <X className="inline size-3.5" aria-hidden /> Remove
                    </button>
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">{t ? `Taxable ${formatINR(t.taxablePaise)} + GST ${formatINR(t.cgstPaise + t.sgstPaise + t.igstPaise)} = ${formatINR(t.totalPaise)}` : ""}</span>
                  {!l.serials.length ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                      <Trash2 aria-hidden /> Remove
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
          <Button type="button" variant="outline" className="self-start" onClick={() => setLines((ls) => [...ls, newLine()])}>
            <Plus aria-hidden /> Add a quantity product (blades, oil, bolts)
          </Button>
        </div>
      </FormSection>

      <FormSection title="Delivery" description="The warranty starts from the delivery date." icon={<Truck className="size-5" />}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Field label="Delivery date" required>
            {(p) => <Input {...p} type="date" value={deliveryDate} max={todayInIndia()} onChange={(e) => setDeliveryDate(e.target.value)} />}
          </Field>
          <Field label="Delivery note no." optional helper="Empty: the next number">
            {(p) => <Input {...p} value={deliveryNo} onChange={(e) => setDeliveryNo(e.target.value)} maxLength={40} />}
          </Field>
          <Field label="Delivered by" optional>
            {(p) => <Input {...p} value={deliveredBy} onChange={(e) => setDeliveredBy(e.target.value)} maxLength={60} />}
          </Field>
          {data.sellers.length ? (
            <Field label="Sold by" optional helper="Earns the points">
              {(p) => (
                <select {...p} value={soldBy} onChange={(e) => setSoldBy(e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                  <option value="">Nobody</option>
                  {data.sellers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
        </div>
      </FormSection>

      <TermsPicker sets={data.terms.sets} canEdit={data.terms.canEdit} value={terms} onChange={setTerms} disabled={pending} />

      {bookingLeft > 0 && totals ? (
        <label className="flex min-h-14 items-center gap-3 rounded-2xl border bg-card p-4 text-base">
          <input type="checkbox" className="size-6" checked={useBooking} onChange={(e) => setUseBooking(e.target.checked)} />
          <span>
            Use booking amount <strong>{formatINR(Math.min(bookingLeft, totals.totalPaise))}</strong>
            <span className="block text-sm text-muted-foreground">The customer has {formatINR(bookingLeft)} of booking amount in {data.firm.shortName}. It counts as received on this bill.</span>
          </span>
        </label>
      ) : null}

      {data.canReceive ? (
        <FormSection title="Payment received now" description="Optional: one bill can be paid in parts, by different payment modes. Leave the amount empty if nothing is paid now; the full amount stays due." icon={<Wallet className="size-5" />}>
          <PaymentRows rows={payRows} onChange={setPayRows} totalPaise={totals ? totals.totalPaise - bookingUsed : null} bankOptions={data.bankOptions} disabled={pending} />
        </FormSection>
      ) : null}

      <div className="sticky bottom-20 z-10 flex flex-col gap-3 rounded-2xl border bg-card/95 p-4 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between md:bottom-4">
        <div className="min-w-0 text-sm">
          {totals ? (
            <p>
              Taxable {formatINR(totals.taxablePaise)} · GST {formatINR(totals.cgstPaise + totals.sgstPaise + totals.igstPaise)} · <strong>Total {formatINR(totals.totalPaise)}</strong>
            </p>
          ) : (
            <p className="text-muted-foreground">{lines.length ? "Enter the prices to see the total." : "Scan the unit to start."}</p>
          )}
          {error ? (
            <p className="mt-1 font-medium text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <Button size="lg" onClick={save} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Truck aria-hidden />}
          {pending ? "Saving…" : error ? "Retry" : "Save and deliver"}
        </Button>
      </div>
    </div>
  );
}

/** "Mark the enquiry for <name> as Won?" after a sale for a customer with an open enquiry. */
function AskWonDialog({ ask, onDone }: { ask: { saleId: string; enquiry: { id: string; leadNo: string; name: string } } | null; onDone: () => void }) {
  const [pending, start] = useTransition();
  return (
    <Dialog open={!!ask} onOpenChange={(o) => !o && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark the enquiry for {ask?.enquiry.name} as Won?</DialogTitle>
          <DialogDescription>Enquiry {ask?.enquiry.leadNo} is still open for this customer. Yes links it to this bill.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" size="lg" onClick={onDone} disabled={pending}>
            No
          </Button>
          <Button
            size="lg"
            disabled={pending}
            onClick={() =>
              start(async () => {
                if (!ask) return;
                const r = await markEnquiryWonForSaleAction(ask.enquiry.id, ask.saleId);
                if (!r.ok) toast.error(r.message);
                else toast.success(`Enquiry ${ask.enquiry.leadNo} marked Won`);
                onDone();
              })
            }
          >
            Yes, mark it Won
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
