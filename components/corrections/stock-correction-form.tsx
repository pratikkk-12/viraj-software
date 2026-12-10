"use client";

import { Loader2, PackageCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { correctStockAction } from "@/lib/actions/corrections";
import { newRequestKey } from "@/lib/request-key-client";

const REASONS = ["Damaged", "Lost", "Found", "Count difference"] as const;
type Reason = (typeof REASONS)[number];
interface Data {
  firm: { id: string; shortName: string };
  firms: { id: string; shortName: string }[];
  items: { id: string; name: string; hasSerials: boolean }[];
  units: { serialNo: string; itemId: string; lost: boolean }[];
}

/** Stock correction: units marked Lost or Found, or a quantity up or down, always with a reason. */
export function StockCorrectionForm({ data, initial }: { data: Data; initial: { serials: string[]; reason: Reason | null } }) {
  const router = useRouter();
  const firstItem = data.units.find((u) => initial.serials.includes(u.serialNo))?.itemId ?? "";
  const [itemId, setItemId] = useState(firstItem);
  const [reason, setReason] = useState<Reason | null>(initial.reason);
  const [picked, setPicked] = useState<string[]>(initial.serials.filter((s) => data.units.some((u) => u.serialNo === s)));
  const [direction, setDirection] = useState<"ADD" | "REMOVE">("REMOVE");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const item = data.items.find((i) => i.id === itemId);
  const found = reason === "Found";
  const units = data.units.filter((u) => u.itemId === itemId && u.lost === found);
  return (
    <section className="flex max-w-2xl flex-col gap-4 rounded-2xl border bg-card p-4">
      {data.firms.length > 1 ? (
        <Field label="Firm">
          {(p) => (
            <select {...p} className="h-12 rounded-md border bg-background px-3" value={data.firm.id} onChange={(e) => router.push(`/inventory/correct?firm=${e.target.value}`)}>
              {data.firms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.shortName}
                </option>
              ))}
            </select>
          )}
        </Field>
      ) : null}
      <Field label="Product" required>
        {(p) => (
          <select
            {...p}
            className="h-12 rounded-md border bg-background px-3"
            value={itemId}
            onChange={(e) => {
              setItemId(e.target.value);
              setPicked([]);
            }}
          >
            <option value="">Choose…</option>
            {data.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-medium">Reason</legend>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <Button
              key={r}
              type="button"
              variant={reason === r ? "default" : "outline"}
              aria-pressed={reason === r}
              onClick={() => {
                setReason(r);
                if ((r === "Found") !== found) setPicked([]);
                if (r === "Found") setDirection("ADD");
                else if (r === "Lost" || r === "Damaged") setDirection("REMOVE");
              }}
            >
              {r}
            </Button>
          ))}
        </div>
      </fieldset>
      {item?.hasSerials ? (
        <div className="flex flex-col gap-2">
          <p className="font-medium">{found ? "Units marked Lost that were found" : "Units to take out of stock"}</p>
          {units.length ? (
            <div className="flex flex-wrap gap-2">
              {units.map((u) => {
                const on = picked.includes(u.serialNo);
                return (
                  <Button key={u.serialNo} type="button" variant={on ? "default" : "outline"} aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== u.serialNo) : [...picked, u.serialNo])}>
                    {on ? "✓ " : ""}
                    {u.serialNo}
                  </Button>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{found ? "No units of this product are marked Lost here." : "No units of this product are Available here."}</p>
          )}
        </div>
      ) : item ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex gap-2">
            {(["REMOVE", "ADD"] as const).map((d) => (
              <Button key={d} type="button" variant={direction === d ? "default" : "outline"} aria-pressed={direction === d} onClick={() => setDirection(d)}>
                {d === "ADD" ? "More than recorded" : "Less than recorded"}
              </Button>
            ))}
          </div>
          <Field label="Quantity" required className="w-32">
            {(p) => <Input {...p} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />}
          </Field>
        </div>
      ) : null}
      <Field label="Note" optional>
        {(p) => <Input {...p} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        size="lg"
        className="self-start"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            if (!item) return setError("Please choose the product.");
            if (!reason) return setError("Please choose the reason.");
            if (item.hasSerials && !picked.length) return setError("Please pick the units.");
            const r = await correctStockAction({ firmId: data.firm.id, itemId, reason, note, ...(item.hasSerials ? { serials: picked } : { direction, qty }) }, key);
            if (!r.ok) return setError(r.message);
            setKey(newRequestKey());
            toast.success(`Stock corrected (${r.data.docNo})`);
            setPicked([]);
            setQty("");
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <PackageCheck aria-hidden />} Save correction
      </Button>
    </section>
  );
}
