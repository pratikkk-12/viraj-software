import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { AccountantViewForm } from "@/components/settings/accountant-view-form";
import { getAccountantViewSettings } from "@/lib/firms-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

// Generic on purpose: someone without access who opens the link sees no sign of this setting.
export const metadata: Metadata = { title: "Settings" };

export default function AccountantViewPage() {
  return (
    <AreaGate perm="settings.accountant_view" area="Settings">
      <PageHeader title="Accountant view" description="What the Accountant's login shows for costs." />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  return <AccountantViewForm initial={await getAccountantViewSettings()} />;
}
