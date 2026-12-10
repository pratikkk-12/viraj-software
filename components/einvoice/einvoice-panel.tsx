"use client";

import { Download, FileCheck2, Keyboard, Loader2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { saveJsonFile } from "@/components/ewaybill/ewaybill-panel";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { downloadEinvFileAction, enterIrnByHandAction, uploadEinvResultAction } from "@/lib/actions/einvoice";
import { RESULT_READER_UNCHECKED, SAMPLE_LABEL, type EinvStatus } from "@/lib/einvoice";
import { formatDate } from "@/lib/format";
import { newRequestKey } from "@/lib/request-key-client";
import { todayInIndia } from "@/lib/tickets";

export interface EinvPanelProps {
  id: string;
  status: EinvStatus;
  statusLabel: string;
  open: boolean;
  docNo: string;
  irn: string | null;
  ackNo: string | null;
  ackDate: string | null;
  hasQr: boolean;
  byHand: boolean;
  sample: boolean;
  cancelReason: string | null;
  withEwb: boolean;
  steps: { fileDownloaded: { at: string; by: string | null } | null; irnAdded: { at: string; by: string | null } | null; cancelled: { at: string; by: string | null } | null };
  problems: string[];
  reportWithin: { daysLeft: number; text: string } | null;
  canManage: boolean;
}

const CHIP: Record<EinvStatus, string> = {
  NEEDED: "bg-amber-100 text-amber-900",
  FILE_DOWNLOADED: "bg-sky-100 text-sky-900",
  DONE: "bg-emerald-100 text-emerald-900",
  CANCELLED: "bg-red-100 text-red-900",
};
const stepText = (s: { at: string; by: string | null } | null) => (s ? `${formatDate(s.at)}${s.by ? ` by ${s.by}` : ""}` : null);

/** Reads a chosen result file (JSON or the site's Excel) and sends it to be matched to its bills. */
export function useResultUpload(onDone: () => void) {
  const [pending, start] = useTransition();
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<string | null>(null);
  const upload = (file: File) =>
    start(async () => {
      setError(null);
      const xlsx = /\.xlsx?$/i.test(file.name);
      let content: string;
      if (xlsx) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let bin = "";
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        content = btoa(bin);
      } else content = await file.text();
      const r = await uploadEinvResultAction({ fileName: file.name, kind: xlsx ? "xlsx" : "json", content }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      const { saved, already, refused } = r.data;
      if (saved.length) toast.success(`E-invoice saved for ${saved.join(", ")}.`);
      if (already.length) toast.info(`Already saved: ${already.join(", ")}.`);
      if (refused.length) setError(`Not saved: ${refused.join(". ")}.`);
      onDone();
    });
  return { pending, error, upload };
}

export function ResultFileButton({ upload, pending }: { upload: (f: File) => void; pending: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept=".json,.xlsx,.xls,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) upload(f);
        }}
      />
      <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={() => ref.current?.click()}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />} Upload result file
      </Button>
    </>
  );
}

/** The bill's E-invoice panel: Needed, File downloaded, Done (IRN) or Cancelled on the site. */
export function EinvoicePanel({ data }: { data: EinvPanelProps }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [byHand, setByHand] = useState(false);
  const [irn, setIrn] = useState("");
  const [ackNo, setAckNo] = useState("");
  const [ackDate, setAckDate] = useState(todayInIndia());
  const [key, setKey] = useState(newRequestKey);
  const up = useResultUpload(() => router.refresh());

  const download = () =>
    start(async () => {
      setError(null);
      const r = await downloadEinvFileAction([data.id]);
      if (!r.ok) return setError(r.message);
      saveJsonFile(r.data.fileName, r.data.json);
      toast.success(`File downloaded. Upload it on the e-invoice site${data.withEwb ? " (it makes the e-way bill too)" : ""}, then upload the result file here.`);
      router.refresh();
    });
  const saveByHand = () =>
    start(async () => {
      setError(null);
      const r = await enterIrnByHandAction(data.id, { irn, ackNo, ackDate }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      setByHand(false);
      toast.success("E-invoice saved. Upload the result file later to add the QR code.");
      router.refresh();
    });

  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <FileCheck2 className="size-5 text-primary" aria-hidden />
        <h2 className="text-lg font-semibold">E-invoice</h2>
        <span className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${CHIP[data.status]}`}>{data.statusLabel}</span>
        {data.reportWithin ? <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-sm font-medium text-red-900">{data.reportWithin.text}</span> : null}
      </div>
      {data.irn ? (
        <div className="flex flex-col gap-1">
          {data.sample ? <p className="font-semibold text-red-700">{SAMPLE_LABEL}</p> : null}
          <p className="break-all">
            E-invoice number (IRN): <span className="font-mono text-xs">{data.irn}</span>
          </p>
          <p>
            Acknowledgement number <span className="font-semibold tabular-nums">{data.ackNo}</span>
            {data.ackDate ? ` · ${formatDate(data.ackDate.slice(0, 10))}` : ""}
          </p>
          {!data.hasQr ? <p className="font-medium text-amber-800">QR code missing, upload the result file</p> : <p className="text-muted-foreground">The IRN and QR code print on the invoice.</p>}
        </div>
      ) : null}
      {data.status === "CANCELLED" ? <p className="text-muted-foreground">Cancelled on the site{data.cancelReason ? `: ${data.cancelReason}` : ""}.</p> : null}
      <ul className="text-muted-foreground">
        {data.steps.fileDownloaded ? <li>File downloaded {stepText(data.steps.fileDownloaded)}</li> : null}
        {data.steps.irnAdded ? <li>IRN added {stepText(data.steps.irnAdded)}{data.byHand ? " (typed by hand)" : ""}</li> : null}
        {data.steps.cancelled ? <li>Cancelled {stepText(data.steps.cancelled)}</li> : null}
      </ul>
      {data.open && data.problems.length ? (
        <ul className="list-disc pl-5 text-amber-800">
          {data.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      {data.canManage && (data.open || (data.status === "DONE" && !data.hasQr)) ? (
        <div className="flex flex-wrap gap-2">
          {data.open ? (
            <Button type="button" className="h-11" disabled={pending || data.problems.length > 0} onClick={download}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />} Download e-invoice file
            </Button>
          ) : null}
          <ResultFileButton upload={up.upload} pending={up.pending} />
          {data.open ? (
            <Button type="button" variant="ghost" className="h-11" onClick={() => setByHand((v) => !v)}>
              <Keyboard aria-hidden /> Type the IRN instead
            </Button>
          ) : null}
        </div>
      ) : null}
      {data.canManage && data.open ? <p className="text-xs text-muted-foreground">{RESULT_READER_UNCHECKED}.{data.withEwb ? " The file also has the transport details, so one upload makes the e-way bill too." : ""}</p> : null}
      {byHand && data.open ? (
        <div className="grid gap-3 rounded-xl border p-3 md:grid-cols-3">
          <Field label="E-invoice number (IRN)" required helper="64 characters" className="md:col-span-3">
            {(p) => <Input {...p} className="font-mono" value={irn} onChange={(e) => setIrn(e.target.value)} maxLength={80} />}
          </Field>
          <Field label="Acknowledgement number" required>
            {(p) => <Input {...p} inputMode="numeric" value={ackNo} onChange={(e) => setAckNo(e.target.value)} maxLength={25} />}
          </Field>
          <Field label="Acknowledgement date" required>
            {(p) => <Input {...p} type="date" value={ackDate} max={todayInIndia()} onChange={(e) => setAckDate(e.target.value)} />}
          </Field>
          <div className="flex items-end">
            <Button type="button" className="h-11 w-full" disabled={pending} onClick={saveByHand}>
              Save IRN
            </Button>
          </div>
        </div>
      ) : null}
      {error || up.error ? (
        <p className="font-medium text-destructive" role="alert">
          {error ?? up.error}
        </p>
      ) : null}
    </section>
  );
}
