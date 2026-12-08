"use client";

import { Download, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveJsonFile } from "@/components/ewaybill/ewaybill-panel";
import { Button } from "@/components/ui/button";
import { downloadEwbFileAction } from "@/lib/actions/ewaybill";
import type { EwbStatus } from "@/lib/ewaybill-rules";
import { formatDate } from "@/lib/format";
import { formatINRShort } from "@/lib/pricing";

interface Row {
  saleId: string;
  invoiceNo: string;
  invoiceDate: string;
  kind: string;
  firm: string;
  buyer: string;
  totalPaise: number;
  status: EwbStatus;
  statusLabel: string;
  reason: string;
  problems: string[];
  href: string;
}

/** Tick bills (only those that are ready) and download one e-way bill file for all of them. */
export function EwbToMakeList({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const ready = rows.filter((r) => !r.problems.length);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const download = () =>
    start(async () => {
      setError(null);
      const r = await downloadEwbFileAction(picked);
      if (!r.ok) return setError(r.message);
      saveJsonFile(r.data.fileName, r.data.json);
      toast.success(`File for ${r.data.count} bill${r.data.count === 1 ? "" : "s"} downloaded. Upload it on the e-way bill site, then enter each number on its bill.`);
      setPicked([]);
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-2 z-10 flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3 shadow-sm">
        <Button type="button" className="h-11" disabled={pending || !picked.length} onClick={download}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />} Download file{picked.length ? ` (${picked.length})` : ""}
        </Button>
        {ready.length > 1 ? (
          <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={() => setPicked(picked.length === ready.length ? [] : ready.map((r) => r.saleId))}>
            {picked.length === ready.length ? "Untick all" : `Tick all ready (${ready.length})`}
          </Button>
        ) : null}
        <span className="text-sm text-muted-foreground">
          {rows.length} bill{rows.length === 1 ? "" : "s"}, {ready.length} ready
        </span>
      </div>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="flex flex-col gap-3">
        {rows.map((r) => {
          const ok = !r.problems.length;
          return (
            <li key={r.saleId} className="flex gap-3 rounded-2xl border bg-card p-4">
              <input type="checkbox" className="mt-1 size-6 shrink-0" aria-label={`Tick ${r.invoiceNo}`} disabled={!ok || pending} checked={picked.includes(r.saleId)} onChange={() => toggle(r.saleId)} />
              <div className="min-w-0 flex-1 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <Link href={r.href} className="text-base font-semibold text-primary underline-offset-2 hover:underline">
                    {r.invoiceNo}
                  </Link>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{r.kind === "INTERFIRM" ? "Interfirm" : "Customer sale"}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.status === "CANCELLED" ? "bg-red-100 text-red-900" : r.status === "FILE_DOWNLOADED" ? "bg-sky-100 text-sky-900" : "bg-amber-100 text-amber-900"}`}>{r.statusLabel}</span>
                </p>
                <p>
                  {r.firm} to {r.buyer} · {formatDate(r.invoiceDate)} · {formatINRShort(r.totalPaise)}
                </p>
                <p className="text-muted-foreground">{r.reason}</p>
                {r.problems.length ? (
                  <ul className="mt-1 list-disc pl-5 text-amber-800">
                    {r.problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
