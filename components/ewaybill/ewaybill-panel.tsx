"use client";

import { Download, FileCheck2, Loader2, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cancelEwbAction, downloadEwbFileAction, enterEwbNumberAction, markEwbNotNeededAction, saveEwbDetailsAction } from "@/lib/actions/ewaybill";
import type { EwbStatus } from "@/lib/ewaybill-rules";
import { TRANSPORT_MODES } from "@/lib/ewaybill-rules";
import { formatDate } from "@/lib/format";
import { newRequestKey } from "@/lib/request-key-client";
import { addDays, todayInIndia } from "@/lib/tickets";

/** What the panel needs (lib/ewaybill-data ewbPanel). */
export type EwbPanelProps =
  | { needed: false; reason: string }
  | {
      needed: true;
      status: EwbStatus;
      statusLabel: string;
      reason: string;
      open: boolean;
      details: { distanceKm: number | null; transMode: string; vehicleNo: string | null; transporterName: string | null; transporterId: string | null; transDocNo: string | null; transDocDate: string | null };
      ewbNo: string | null;
      madeOn: string | null;
      validTill: string | null;
      cancelReason: string | null;
      notNeededReason: string | null;
      cancelledNos: { ewbNo: string; madeOn: string | null; cancelledAt: string; reason: string; by: string | null }[];
      steps: Record<"fileDownloaded" | "numberEntered" | "cancelled" | "markedNotNeeded", { at: string; by: string | null } | null>;
      problems: string[];
      tooOld: string | null;
      validityDays: number | null;
      blocksDispatch: boolean;
      canManage: boolean;
      canNotNeeded: boolean;
    };

const CHIP: Record<EwbStatus, string> = {
  NEEDED: "bg-amber-100 text-amber-900",
  FILE_DOWNLOADED: "bg-sky-100 text-sky-900",
  MADE: "bg-emerald-100 text-emerald-900",
  CANCELLED: "bg-red-100 text-red-900",
  NOT_NEEDED: "bg-muted text-muted-foreground",
};

/** Saves the e-way bill file the server built (JSON) to the phone or computer. */
export function saveJsonFile(fileName: string, json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const stepText = (s: { at: string; by: string | null } | null) => (s ? `${formatDate(s.at)}${s.by ? ` by ${s.by}` : ""}` : null);

export function EwbPanel({ saleId, data }: { saleId: string; data: EwbPanelProps }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const d = data.needed ? data.details : null;
  const [km, setKm] = useState(d?.distanceKm ? String(d.distanceKm) : "");
  const [mode, setMode] = useState(d?.transMode ?? "ROAD");
  const [vehicle, setVehicle] = useState(d?.vehicleNo ?? "");
  const [tName, setTName] = useState(d?.transporterName ?? "");
  const [tId, setTId] = useState(d?.transporterId ?? "");
  const [docNo, setDocNo] = useState(d?.transDocNo ?? "");
  const [docDate, setDocDate] = useState(d?.transDocDate ?? "");
  const [ewbNo, setEwbNo] = useState("");
  const [madeOn, setMadeOn] = useState(todayInIndia());
  const [validTill, setValidTill] = useState(addDays(todayInIndia(), data.needed && data.validityDays ? data.validityDays : 1));
  const [key, setKey] = useState(newRequestKey);
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState<"cancel" | "not-needed" | null>(null);

  if (!data.needed) {
    return (
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-4 text-sm">
        <Truck className="size-5 text-muted-foreground" aria-hidden />
        <span className="font-semibold">E-way bill</span>
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">{data.reason}</span>
      </section>
    );
  }

  const run = (fn: () => Promise<{ ok: true } | { ok: false; message: string }>, done: string) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) return setError(r.message);
      toast.success(done);
      setAsking(null);
      setReason("");
      router.refresh();
    });
  const details = () => ({ distanceKm: km ? Number(km) : null, transMode: mode, vehicleNo: vehicle || null, transporterName: tName || null, transporterId: tId || null, transDocNo: docNo || null, transDocDate: docDate || null });
  const download = () =>
    start(async () => {
      setError(null);
      const s = await saveEwbDetailsAction(saleId, details());
      if (!s.ok) return setError(s.message);
      const r = await downloadEwbFileAction([saleId]);
      if (!r.ok) return setError(r.message);
      saveJsonFile(r.data.fileName, r.data.json);
      toast.success("File downloaded. Upload it on the e-way bill site, then enter the number here.");
      router.refresh();
    });
  const enterNumber = () =>
    start(async () => {
      setError(null);
      const r = await enterEwbNumberAction(saleId, { ewbNo, madeOn, validTill }, key);
      if (!r.ok) return setError(r.message);
      setKey(newRequestKey());
      toast.success("E-way bill number saved. It prints on the invoice.");
      router.refresh();
    });

  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Truck className="size-5 text-primary" aria-hidden />
        <h2 className="text-lg font-semibold">E-way bill</h2>
        <span className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${CHIP[data.status]}`}>{data.statusLabel}</span>
      </div>
      <p className="text-muted-foreground">{data.reason}</p>
      {data.ewbNo ? (
        <p className="text-base">
          E-way bill no. <span className="font-semibold tabular-nums">{data.ewbNo}</span>
          {data.madeOn ? ` · made on ${formatDate(data.madeOn)}` : ""}
          {data.validTill ? ` · valid till ${formatDate(data.validTill)}` : ""}
        </p>
      ) : null}
      {data.status === "NOT_NEEDED" ? (
        <p>
          Marked Not needed: {data.notNeededReason}
          {stepText(data.steps.markedNotNeeded) ? <span className="text-muted-foreground"> ({stepText(data.steps.markedNotNeeded)})</span> : null}
        </p>
      ) : null}
      {data.status === "CANCELLED" && data.cancelReason ? <p className="text-red-800">Cancelled on the site: {data.cancelReason}. Enter the new number when it is made.</p> : null}
      {data.blocksDispatch ? <p className="font-medium text-amber-800">Dispatch waits for the e-way bill number.</p> : null}
      {data.open && data.tooOld ? (
        <p className="font-medium text-destructive" role="alert">
          {data.tooOld}
        </p>
      ) : null}
      {data.open && data.problems.length ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900">
          <p className="font-medium">Before the file can be downloaded:</p>
          <ul className="list-disc pl-5">
            {data.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {data.open && data.canManage ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Distance (km)" required helper={data.validityDays ? `Valid about ${data.validityDays} day${data.validityDays === 1 ? "" : "s"} (1 day per 200 km). The site gives the real Valid till.` : "1 day of validity for every 200 km"}>
              {(p) => <Input {...p} inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value.replace(/\D/g, "").slice(0, 4))} />}
            </Field>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Transport
              <select value={mode} onChange={(e) => setMode(e.target.value)} className="h-11 rounded-xl border bg-card px-3 text-base">
                {Object.entries(TRANSPORT_MODES).map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            {mode === "ROAD" ? (
              <Field label="Vehicle number" helper="Example: MH12AB1234">
                {(p) => <Input {...p} value={vehicle} autoCapitalize="characters" onChange={(e) => setVehicle(e.target.value.toUpperCase())} />}
              </Field>
            ) : (
              <>
                <Field label="Transport document number" required>
                  {(p) => <Input {...p} value={docNo} onChange={(e) => setDocNo(e.target.value)} />}
                </Field>
                <Field label="Transport document date" required>
                  {(p) => <Input {...p} type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} />}
                </Field>
              </>
            )}
            <Field label="Transporter name (optional)">{(p) => <Input {...p} value={tName} maxLength={25} onChange={(e) => setTName(e.target.value)} />}</Field>
            <Field label="Transporter ID (optional)" helper="GSTIN or transporter ID">
              {(p) => <Input {...p} value={tId} maxLength={15} autoCapitalize="characters" onChange={(e) => setTId(e.target.value.toUpperCase())} />}
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={() => run(() => saveEwbDetailsAction(saleId, details()), "Transport details saved")}>
              Save details
            </Button>
            <Button type="button" className="h-11" disabled={pending || !!data.tooOld} onClick={download}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />} Download e-way bill file
            </Button>
          </div>
          {stepText(data.steps.fileDownloaded) ? <p className="text-muted-foreground">File downloaded {stepText(data.steps.fileDownloaded)}.</p> : null}

          <div className="flex flex-col gap-3 rounded-xl border bg-secondary/40 p-3">
            <p className="font-medium">After uploading the file on the e-way bill site:</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="E-way bill number" required helper="12 digits">
                {(p) => <Input {...p} inputMode="numeric" value={ewbNo} placeholder="1812 3456 7890" onChange={(e) => setEwbNo(e.target.value.replace(/[^\d ]/g, "").slice(0, 14))} />}
              </Field>
              <Field label="Made on" required>
                {(p) => <Input {...p} type="date" value={madeOn} max={todayInIndia()} onChange={(e) => setMadeOn(e.target.value)} />}
              </Field>
              <Field label="Valid till" required>
                {(p) => <Input {...p} type="date" value={validTill} onChange={(e) => setValidTill(e.target.value)} />}
              </Field>
            </div>
            <Button type="button" className="h-11 self-start" disabled={pending} onClick={enterNumber}>
              <FileCheck2 aria-hidden /> Enter e-way bill number
            </Button>
          </div>
        </>
      ) : null}

      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {data.status === "MADE" && data.canManage ? (
          <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={() => (setError(null), setAsking("cancel"))}>
            Cancelled on the site
          </Button>
        ) : null}
        {data.open && data.canNotNeeded ? (
          <Button type="button" variant="ghost" className="h-11" disabled={pending} onClick={() => (setError(null), setAsking("not-needed"))}>
            Not needed
          </Button>
        ) : null}
      </div>
      {asking ? (
        <div className="flex flex-col gap-2 rounded-xl border p-3">
          <Field label={asking === "cancel" ? "Why was it cancelled on the site?" : "Why isn't an e-way bill needed?"} required>
            {(p) => <Input {...p} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <div className="flex gap-2">
            <Button
              type="button"
              className="h-11"
              disabled={pending}
              onClick={() => (asking === "cancel" ? run(() => cancelEwbAction(saleId, reason), "Marked cancelled. Enter the new number when it is made.") : run(() => markEwbNotNeededAction(saleId, reason), "Marked Not needed"))}
            >
              {asking === "cancel" ? "Mark cancelled" : "Mark Not needed"}
            </Button>
            <Button type="button" variant="ghost" className="h-11" disabled={pending} onClick={() => setAsking(null)}>
              Keep as it is
            </Button>
          </div>
        </div>
      ) : null}

      {data.cancelledNos.length ? (
        <div className="text-muted-foreground">
          <p className="font-medium text-foreground">Cancelled numbers</p>
          <ul>
            {data.cancelledNos.map((c) => (
              <li key={c.ewbNo + c.cancelledAt}>
                {c.ewbNo}: cancelled {formatDate(c.cancelledAt)}
                {c.by ? ` by ${c.by}` : ""} ({c.reason})
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {data.status === "MADE" && stepText(data.steps.numberEntered) ? <p className="text-muted-foreground">Number entered {stepText(data.steps.numberEntered)}.</p> : null}
    </section>
  );
}
