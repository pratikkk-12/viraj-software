"use client";

import { Download, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ResultFileButton, useResultUpload } from "@/components/einvoice/einvoice-panel";
import { saveJsonFile } from "@/components/ewaybill/ewaybill-panel";
import { Button } from "@/components/ui/button";
import { downloadEinvFileAction } from "@/lib/actions/einvoice";
import { RESULT_READER_UNCHECKED, type EinvStatus } from "@/lib/einvoice";
import { formatDate } from "@/lib/format";
import { formatINRShort } from "@/lib/pricing";

interface Row {
  id: string;
  docNo: string;
  docDate: string;
  kind: string;
  firm: string;
  buyer: string;
  totalPaise: number;
  status: EinvStatus;
  statusLabel: string;
  due: string | null;
  withEwb: boolean;
  problems: string[];
  href: string;
}

/** Tick bills (only those that are ready), download one e-invoice file for all, then upload the site's result file. */
export function EinvToMakeList({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const up = useResultUpload(() => router.refresh());
  const ready = rows.filter((r) => !r.problems.length);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const download = () =>
    start(async () => {
      setError(null);
      const r = await downloadEinvFileAction(picked);
      if (!r.ok) return setError(r.message);
      saveJsonFile(r.data.fileName, r.data.json);
      toast.success(`File for ${r.data.count} bill${r.data.count === 1 ? "" : "s"} downloaded. Upload it on the e-invoice site, then upload the result file here.`);
      setPicked([]);
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-2 z-10 flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3 shadow-sm">
        <Button type="button" className="h-11" disabled={pending || !picked.length} onClick={download}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />} Download e-invoice file{picked.length ? ` (${picked.length})` : ""}
        </Button>
        <ResultFileButton upload={up.upload} pending={up.pending} />
        {ready.length > 1 ? (
          <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={() => setPicked(picked.length === ready.length ? [] : ready.map((r) => r.id))}>
            {picked.length === ready.length ? "Untick all" : `Tick all ready (${ready.length})`}
          </Button>
        ) : null}
        <span className="text-sm text-muted-foreground">
          {rows.length} bill{rows.length === 1 ? "" : "s"}, {ready.length} ready
        </span>
      </div>
      <p className="text-xs text-muted-foreground">{RESULT_READER_UNCHECKED}.</p>
      {error || up.error ? (
        <p className="font-medium text-destructive" role="alert">
          {error ?? up.error}
        </p>
      ) : null}
      <ul className="flex flex-col gap-3">
        {rows.map((r) => {
          const ok = !r.problems.length;
          return (
            <li key={r.id} className="flex gap-3 rounded-2xl border bg-card p-4">
              <input type="checkbox" className="mt-1 size-6 shrink-0" aria-label={`Tick ${r.docNo}`} disabled={!ok || pending} checked={picked.includes(r.id)} onChange={() => toggle(r.id)} />
              <div className="min-w-0 flex-1 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <Link href={r.href} className="text-base font-semibold text-primary underline-offset-2 hover:underline">
                    {r.docNo}
                  </Link>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{r.kind === "INTERFIRM" ? "Interfirm" : "Customer sale"}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.status === "FILE_DOWNLOADED" ? "bg-sky-100 text-sky-900" : "bg-amber-100 text-amber-900"}`}>{r.statusLabel}</span>
                  {r.due ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-900">{r.due}</span> : null}
                  {r.withEwb ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs">With e-way bill</span> : null}
                </p>
                <p>
                  {r.firm} to {r.buyer} · {formatDate(r.docDate)} · {formatINRShort(r.totalPaise)}
                </p>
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
