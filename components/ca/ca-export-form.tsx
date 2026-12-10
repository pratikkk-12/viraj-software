"use client";

import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { todayInIndia } from "@/lib/tickets";

/** Last month, as the default period. */
function lastMonth() {
  const [y, m] = todayInIndia().split("-").map(Number);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const mm = String(pm).padStart(2, "0");
  return { from: `${py}-${mm}-01`, to: `${py}-${mm}-${last}` };
}

/** Firm (follows the firm picker; "All firms" gives one workbook with a Firm column), period, Download. */
export function CaExportForm({ firms, current }: { firms: { id: string; shortName: string }[]; current: string }) {
  const [firm, setFirm] = useState(current);
  const [period, setPeriod] = useState(lastMonth);
  const ok = period.from && period.to && period.from <= period.to;
  return (
    <section className="flex max-w-2xl flex-col gap-4 rounded-2xl border bg-card p-4">
      <Field label="Firm">
        {(p) => (
          <select {...p} className="h-12 rounded-md border bg-background px-3" value={firm} onChange={(e) => setFirm(e.target.value)}>
            {firms.length > 1 ? <option value="all">All firms</option> : null}
            {firms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.shortName}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="From">{(p) => <Input {...p} type="date" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} />}</Field>
        <Field label="To">{(p) => <Input {...p} type="date" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} />}</Field>
      </div>
      {ok ? (
        <Button asChild size="lg" className="self-start">
          <a href={`/api/ca/export?firm=${firm}&from=${period.from}&to=${period.to}`}>
            <FileSpreadsheet aria-hidden /> Download Excel
          </a>
        </Button>
      ) : (
        <p className="text-sm font-medium text-destructive">The From date must be on or before the To date.</p>
      )}
    </section>
  );
}
