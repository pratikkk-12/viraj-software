"use client";

import { FileUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  importMetaFileAction,
  previewMetaImportAction,
  type ImportRow,
} from "@/lib/actions/meta-leads";
import { cn } from "@/lib/utils";

const STATUS: Record<ImportRow["status"], { label: string; cls: string }> = {
  new: {
    label: "New",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  already: {
    label: "Already on the board",
    cls: "bg-secondary text-muted-foreground",
  },
  check: {
    label: "Check number",
    cls: "border-amber-300 bg-amber-50 text-amber-900",
  },
};

/** Enquiries > Import from Meta: choose the file, see what it would add, then import. */
export function MetaImport({ firmName, sample }: { firmName: string | null; sample?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{
    fileName: string;
    rows: ImportRow[];
    skipped: number[];
  } | null>(null);
  const [done, setDone] = useState<{
    added: number;
    already: number;
    failed: { rowNo: number; message: string }[];
  } | null>(null);

  const fd = () => {
    const f = new FormData();
    f.set("file", file!);
    return f;
  };
  const check = (f: File) => {
    setFile(f);
    setDone(null);
    setPreview(null);
    const data = new FormData();
    data.set("file", f);
    start(async () => {
      const r = await previewMetaImportAction(data);
      if (!r.ok) return void toast.error(r.message);
      setPreview(r.data);
    });
  };
  const run = () =>
    start(async () => {
      const r = await importMetaFileAction(fd());
      if (!r.ok) return void toast.error(r.message);
      setDone(r.data);
      setPreview(null);
      toast.success(
        `${r.data.added} new enquir${r.data.added === 1 ? "y" : "ies"} added`,
      );
      router.refresh();
    });
  const count = (s: ImportRow["status"]) =>
    preview?.rows.filter((r) => r.status === s).length ?? 0;

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <p className="text-sm text-muted-foreground">
          In Meta, open <strong>Leads Center</strong> (or your Page&apos;s{" "}
          <strong>Instant forms</strong>), choose the dates and press{" "}
          <strong>Download</strong> (CSV or Excel). Then choose that file here.
          Leads from a form that has a firm in Settings go to that firm; the
          rest go to {firmName ?? "Main Branch (with “Needs a firm”)"}.
        </p>
        <input
          ref={input}
          type="file"
          accept=".csv,.tsv,.txt,.xlsx"
          className="sr-only"
          onChange={(e) => e.target.files?.[0] && check(e.target.files[0])}
          aria-label="The file from Meta"
        />
        <Button
          type="button"
          size="lg"
          className="h-12 self-start text-base"
          disabled={pending}
          onClick={() => input.current?.click()}
        >
          <FileUp aria-hidden />{" "}
          {file ? "Choose another file" : "Choose the file from Meta"}
        </Button>
        {sample ? (
          <p className="text-sm">
            Demo: <a href="/demo/sample-meta-leads.csv" download className="underline">download a sample Meta file</a> and choose it here.
          </p>
        ) : null}
        {pending ? <p className="text-sm">Reading the file…</p> : null}
      </section>

      {preview ? (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <h2 className="font-semibold">{preview.fileName}</h2>
          <p className="text-sm">
            <strong>{count("new")}</strong> new ·{" "}
            <strong>{count("already")}</strong> already on the board ·{" "}
            <strong>{count("check")}</strong> with a number to check
            {preview.skipped.length
              ? ` · ${preview.skipped.length} row(s) without name or phone left out`
              : ""}
          </p>
          <ul className="flex max-h-[28rem] flex-col divide-y overflow-y-auto rounded-xl border">
            {preview.rows.map((r) => (
              <li
                key={r.rowNo}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"
              >
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block truncate font-medium">{r.name}</span>
                  <span className="block truncate text-muted-foreground">
                    {[r.phone, r.village, r.form].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-xs",
                    STATUS[r.status].cls,
                  )}
                >
                  {STATUS[r.status].label}
                </span>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            size="lg"
            className="h-12 text-base"
            disabled={pending || !(count("new") + count("check"))}
            onClick={run}
          >
            {pending
              ? "Importing…"
              : `Import ${count("new") + count("check")} new lead${count("new") + count("check") === 1 ? "" : "s"}`}
          </Button>
        </section>
      ) : null}

      {done ? (
        <section
          className="rounded-2xl border bg-card p-4 text-sm"
          role="status"
        >
          <p>
            <strong>{done.added}</strong> new enquir
            {done.added === 1 ? "y" : "ies"} added,{" "}
            <strong>{done.already}</strong> already on the board.
          </p>
          {done.failed.length ? (
            <ul className="mt-2 list-disc pl-5 text-red-700">
              {done.failed.map((f) => (
                <li key={f.rowNo}>
                  Row {f.rowNo}: {f.message}
                </li>
              ))}
            </ul>
          ) : null}
          <Link
            href="/enquiries?source=meta"
            className="mt-2 inline-block underline"
          >
            See them on the board
          </Link>
        </section>
      ) : null}
    </div>
  );
}
