import type { Metadata } from "next";
import { AreaGate } from "@/components/auth/area-gate";
import { PageHeader } from "@/components/common/page-header";
import { FirmForm } from "@/components/firms/firm-form";
import { suggestedPrefixes } from "@/lib/firms";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Add firm" };

export default function NewFirmPage() {
  return (
    <AreaGate perm="settings.edit" area="adding firms">
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Add firm" description="A separate legal firm with its own GSTIN and number series." />
      <FirmForm firmId={null} initial={{ code: "", shortName: "", legalName: "", ownerName: "", gstin: "", stateCode: "27", address: "", pincode: "", phone: "", email: "", ...suggestedPrefixes(""), salesPrefix: "", purchasePrefix: "", deliveryPrefix: "", expensePrefix: "", isActive: true }} />
    </div>
    </AreaGate>
  );
}
