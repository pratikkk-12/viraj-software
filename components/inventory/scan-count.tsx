"use client";

import { ScanLine } from "lucide-react";
import { useRouter } from "next/navigation";
import { ScanBox } from "@/components/scan/scan-box";
import { scanForCountAction } from "@/lib/actions/counts";

/** Stock count by scanning: scan every unit on the shelf (scan, scan, scan). Nothing changes in stock. */
export function ScanCountPanel({ countId, expected, counted, unexpected }: { countId: string; expected: number; counted: number; unexpected: number }) {
  const router = useRouter();
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <ScanLine className="size-5 text-primary" aria-hidden /> Units with serial numbers
        </h2>
        <p className="text-sm tabular-nums" aria-live="polite">
          <strong>{counted}</strong> of {expected} scanned{unexpected ? ` · ${unexpected} unexpected` : ""}
        </p>
      </div>
      <ScanBox
        placeholder="Scan every unit on the shelf, or type its serial number"
        icon={<ScanLine className="size-5" aria-hidden />}
        onScan={async (text) => {
          const r = await scanForCountAction(countId, text);
          router.refresh();
          return r;
        }}
      />
    </section>
  );
}
