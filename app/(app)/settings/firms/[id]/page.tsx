import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { FirmForm } from "@/components/firms/firm-form";
import { getFirmForSettings } from "@/lib/firms-data";
import { BankAccountsSection } from "@/components/firms/bank-accounts-section";
import { FirmEinvoiceSection } from "@/components/einvoice/firm-einvoice-section";
import { GstLockSection } from "@/components/corrections/gst-lock-section";
import { bankAccountsForSettings } from "@/lib/receipts-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Change firm" };

export default function EditFirmPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto max-w-3xl">
      <Suspense fallback={<FormSkeleton />}>
        <Body params={params} />
      </Suspense>
    </div>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const f = await getFirmForSettings((await params).id);
  if (!f) notFound();
  return (
    <>
      <PageHeader title={f.shortName} description={f.legalName} />
      {f.canEditFirm ? (
      <FirmForm
        firmId={f.id}
        initial={{
          code: f.code,
          shortName: f.shortName,
          legalName: f.legalName,
          ownerName: f.ownerName ?? "",
          gstin: f.gstin ?? "",
          stateCode: f.stateCode,
          address: f.address,
          pincode: f.pincode ?? "",
          phone: f.phone ?? "",
          email: f.email ?? "",
          salesPrefix: f.salesPrefix,
          purchasePrefix: f.purchasePrefix,
          deliveryPrefix: f.deliveryPrefix,
          expensePrefix: f.expensePrefix,
          isActive: f.isActive,
        }}
      />
      ) : null}
      {f.canGst ? <GstLockSection firmId={f.id} current={f.gstFiledUpTo ?? null} canUnlock={f.canUnlockGst} /> : null}
      {f.canGst ? <FirmEinvoiceSection firmId={f.id} initial={{ einvoiceNeeded: f.einvoiceNeeded, einvoiceReport30: f.einvoiceReport30 }} /> : null}
      {f.canManageBanks ? (
        <Suspense fallback={<FormSkeleton />}>
          <Banks firmId={f.id} firmName={f.shortName} />
        </Suspense>
      ) : null}
    </>
  );
}

async function Banks({ firmId, firmName }: { firmId: string; firmName: string }) {
  const accounts = await bankAccountsForSettings(firmId);
  return <BankAccountsSection firmId={firmId} firmName={firmName} accounts={accounts.map((a) => ({ id: a.id, nickname: a.nickname, bankName: a.bankName, accountNo: a.accountNo, ifsc: a.ifsc, branch: a.branch, upiId: a.upiId ?? "", printOnInvoice: a.printOnInvoice, isActive: a.isActive, label: a.label, payments: a.payments }))} />;
}
