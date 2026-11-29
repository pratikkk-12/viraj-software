"use client";

import { CheckCircle2, Circle, Loader2, PackageCheck, ScanLine } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ScanBox } from "@/components/scan/scan-box";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { receiveShipmentAction } from "@/lib/actions/interfirm";
import { newRequestKey } from "@/lib/request-key-client";
import { serialFromScan } from "@/lib/serials";
import type { ShipmentForReceive } from "@/lib/interfirm-data";
import { ReceivedChip } from "./interfirm-actions";

const day = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));

/**
 * Receive stock (buyer firm). Each scan receives that unit straight away (it becomes Available);
 * scanning it again says when it was received and changes nothing. Units can also be ticked, and
 * quantity products confirmed. No costs and no vendor details here.
 */
export function ReceiveScreen({ s }: { s: ShipmentForReceive }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [ticked, setTicked] = useState<string[]>([]);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [key, setKey] = useState(newRequestKey);
  const sent = s.lines.reduce((a, l) => a + l.qty, 0);
  const got = s.lines.reduce((a, l) => a + l.received, 0);
  const waiting = s.lines.flatMap((l) => l.units.filter((u) => !u.receivedAt).map((u) => u.serialNo));

  const post = async (body: { serials?: string[]; qty?: { saleLineId: number; qty: string }[] }) => {
    const r = await receiveShipmentAction({ saleId: s.id, ...body, requestKey: key });
    setKey(newRequestKey());
    if (r.ok) router.refresh();
    return r;
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <ReceivedChip got={got} sent={sent} />
        <span className="text-sm text-muted-foreground">
          From {s.from}
          {s.deliveryNo ? ` · Delivery note ${s.deliveryNo}` : ""}
          {s.vehicleNo ? ` · Vehicle ${s.vehicleNo}` : ""}
        </span>
      </div>
      {waiting.length ? (
        <section className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <ScanLine className="size-5 text-primary" aria-hidden /> Scan what arrived
          </h2>
          <ScanBox
            autoFocus
            placeholder="Scan a label or type a serial number, then Enter"
            icon={<ScanLine className="size-5" aria-hidden />}
            onScan={async (text) => {
              const serial = serialFromScan(text);
              const r = await post({ serials: [serial] });
              if (!r.ok) return r;
              if (!r.data.received) return { ok: false, message: r.data.already.join(". ") || `${serial}: nothing changed`, duplicate: true };
              return { ok: true, message: `${serial} received. ${r.data.got} of ${r.data.sent} received.` };
            }}
          />
        </section>
      ) : null}
      <ul className="flex flex-col gap-3">
        {s.lines.map((l) => (
          <li key={l.id} className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                {l.description}
                {l.model ? <span className="font-normal text-muted-foreground"> · {l.model}</span> : null}
              </p>
              <span className="text-sm text-muted-foreground">
                {l.received} of {l.qty} {l.unit} received
              </span>
            </div>
            {l.hasSerials ? (
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {l.units.map((u) => (
                  <li key={u.serialNo}>
                    {u.receivedAt ? (
                      <span className="flex min-h-11 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-emerald-800">
                        <CheckCircle2 className="size-5" aria-hidden />
                        <span className="font-mono font-semibold">{u.serialNo}</span>
                        <span className="text-sm">received {day(u.receivedAt)}</span>
                      </span>
                    ) : (
                      <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3">
                        <input type="checkbox" className="size-5" checked={ticked.includes(u.serialNo)} onChange={(e) => setTicked((t) => (e.target.checked ? [...t, u.serialNo] : t.filter((x) => x !== u.serialNo)))} />
                        <Circle className="size-4 text-sky-600" aria-hidden />
                        <span className="font-mono font-semibold">{u.serialNo}</span>
                        <span className="text-sm text-muted-foreground">In transit</span>
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            ) : l.received < l.qty ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="text-sm" htmlFor={`q${l.id}`}>
                  Arrived now
                </label>
                <Input id={`q${l.id}`} inputMode="decimal" className="w-28" placeholder={String(l.qty - l.received)} value={qty[l.id] ?? ""} onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value }))} />
                <span className="text-sm text-muted-foreground">{l.unit}</span>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {ticked.length || Object.values(qty).some((v) => Number(v) > 0) ? (
        <Button
          size="lg"
          className="self-start"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await post({ serials: ticked, qty: Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([id, v]) => ({ saleLineId: Number(id), qty: v })) });
              if (!r.ok) return void toast.error(r.message);
              toast.success(r.data.message);
              setTicked([]);
              setQty({});
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <PackageCheck aria-hidden />}
          {pending ? "Saving…" : "Receive ticked"}
        </Button>
      ) : null}
    </div>
  );
}
