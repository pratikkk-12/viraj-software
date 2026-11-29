import type { Metadata } from "next";
import { AreaGate } from "@/components/auth/area-gate";
import { PageHeader } from "@/components/common/page-header";
import { ScanPage } from "@/components/scan/scan-page";
import { UNIT_VIEWERS } from "@/lib/units-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Scan" };

export default function Scan() {
  return (
    <AreaGate perm={[...UNIT_VIEWERS]} area="Scan">
      <PageHeader title="Scan" description="Scan a unit's QR label to see where it is and what you can do with it." />
      <ScanPage />
    </AreaGate>
  );
}
