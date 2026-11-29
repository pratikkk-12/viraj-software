"use client";

import { QrCode } from "lucide-react";
import { useRouter } from "next/navigation";
import { ScanBox } from "./scan-box";
import { lookupScanAction } from "@/lib/actions/scan";

/**
 * Standalone Scan: scan a unit's QR label (or type its serial number) to open the unit page, with
 * the actions this person may take. A bin label opens the item.
 */
export function ScanPage() {
  const router = useRouter();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div className="flex flex-col items-center gap-3 rounded-3xl border bg-card p-6 text-center">
        <span className="grid size-16 place-items-center rounded-2xl bg-secondary text-primary">
          <QrCode className="size-8" aria-hidden />
        </span>
        <p className="text-muted-foreground">Point the camera at a QR label, use a barcode scanner, or type a serial number and press Enter.</p>
      </div>
      <ScanBox
        autoFocus
        continuous={false}
        cameraLabel="Open camera"
        placeholder="Scan or type a serial number, then Enter"
        onScan={async (text) => {
          const r = await lookupScanAction(text);
          if (r.ok) router.push(r.href);
          return r;
        }}
      />
    </div>
  );
}
