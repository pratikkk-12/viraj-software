"use client";

import { ScanLine } from "lucide-react";
import { useRouter } from "next/navigation";
import { ScanBox } from "@/components/scan/scan-box";
import { serialFromScan } from "@/lib/serials";

/** Search warranty by typing, or scan the unit's label. */
export function WarrantySearch({ q }: { q: string }) {
  const router = useRouter();
  return (
    <div className="flex flex-col gap-3">
      <form action="/warranty">
        <input name="q" defaultValue={q} placeholder="Customer name, mobile, bill number or serial number" aria-label="Search warranty" className="h-12 w-full rounded-xl border bg-card px-3 text-base" autoFocus={!q} />
      </form>
      <ScanBox
        placeholder="Or scan the unit's label"
        icon={<ScanLine className="size-5" aria-hidden />}
        continuous={false}
        onScan={(text) => {
          const s = serialFromScan(text);
          router.push(`/warranty?q=${encodeURIComponent(s)}`);
          return { ok: true, message: `Looking up ${s}` };
        }}
      />
    </div>
  );
}
