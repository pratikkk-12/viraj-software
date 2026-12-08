import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { FormSkeleton } from "@/components/common/form-skeleton";
import { PageHeader } from "@/components/common/page-header";
import { TermsSettings } from "@/components/terms/terms-settings";
import { getModulesOn } from "@/lib/firms-data";
import { isModuleOn } from "@/lib/modules";
import { listTermsForSettings } from "@/lib/terms-data";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Terms" };

export default function TermsSettingsPage() {
  return (
    <AreaGate perm="terms.manage" area="Terms">
      <PageHeader title="Terms" description="The numbered terms printed on invoices, per firm. A bill keeps the terms it was saved with: changing them here never changes saved bills." />
      <Suspense fallback={<FormSkeleton />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const [firms, modules] = await Promise.all([listTermsForSettings(), getModulesOn()]);
  // Quotations only while that module is on.
  const quotations = isModuleOn(modules.on, "quotations");
  return (
    <TermsSettings
      firms={firms.map((f) => ({
        id: f.id,
        shortName: f.shortName,
        legalName: f.legalName,
        docs: f.docs.filter((d) => quotations || d.docType !== "QUOTATION").map((d) => ({ docType: d.docType, sets: d.sets.map((t) => ({ id: t.id, name: t.name, lines: t.lines, isDefault: t.isDefault, isActive: t.isActive })) })),
      }))}
    />
  );
}
