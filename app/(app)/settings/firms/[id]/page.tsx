import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { FirmForm } from "@/components/firms/firm-form";
import { getFirmForSettings } from "@/lib/firms-data";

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
          phone: f.phone ?? "",
          email: f.email ?? "",
          salesPrefix: f.salesPrefix,
          purchasePrefix: f.purchasePrefix,
          deliveryPrefix: f.deliveryPrefix,
          expensePrefix: f.expensePrefix,
          isActive: f.isActive,
        }}
      />
    </>
  );
}
