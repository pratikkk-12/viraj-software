import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { WorkChoicesEditor } from "@/components/service/work-choices-editor";
import { workChoicesSettings } from "@/lib/service-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Service settings" };

export default function ServiceSettingsPage() {
  return (
    <AreaGate perm="service.settings" area="Service settings">
      <PageHeader
        title="Service"
        description='The tiles a service man taps under "What work did you do?" when he marks a visit done. Saved visits keep the names they were saved with.'
      />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  return <WorkChoicesEditor initial={await workChoicesSettings()} />;
}
