import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaGate } from "@/components/auth/area-gate";
import { MetaSettingsPanel } from "@/components/enquiries/meta-settings";
import { StageSettings } from "@/components/enquiries/stage-settings";
import { headers } from "next/headers";
import { getMetaSettings } from "@/lib/meta-data";
import { Skeleton } from "@/components/ui/skeleton";
import { getEnquirySettings } from "@/lib/enquiries-data";

export const instant = false;
export const metadata: Metadata = { title: "Enquiry settings" };

export default function EnquirySettingsPage() {
  return (
    <AreaGate
      perm={["crm.stages", "crm.meta_settings"]}
      area="enquiry settings"
    >
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body />
      </Suspense>
    </AreaGate>
  );
}

async function Body() {
  const s = await getEnquirySettings();
  return (
    <div className="flex flex-col gap-6">
      {s.canStages ? (
        <section className="rounded-2xl border bg-card p-4">
          <h2 className="mb-1 text-lg font-semibold">Stages</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            The steps every enquiry goes through. You can rename, recolour,
            reorder and add steps. Won and Lost always stay last.
          </p>
          <StageSettings stages={s.stages} />
        </section>
      ) : null}
      {s.canMeta ? <Meta /> : null}
      <section className="grid gap-4 rounded-2xl border bg-card p-4 sm:grid-cols-2">
        <div>
          <h2 className="mb-2 font-semibold">Sources</h2>
          <ul className="flex flex-wrap gap-2 text-sm">
            {s.sources.map((x) => (
              <li key={x.id} className="rounded-full border px-3 py-1">
                {x.name}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="mb-2 font-semibold">Reasons for Lost</h2>
          <ul className="flex flex-wrap gap-2 text-sm">
            {s.reasons.map((x) => (
              <li key={x.id} className="rounded-full border px-3 py-1">
                {x.name}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

async function Meta() {
  const [m, h] = await Promise.all([getMetaSettings(), headers()]);
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "your-site";
  const proto =
    h.get("x-forwarded-proto") ??
    (host.startsWith("localhost") ? "http" : "https");
  return (
    <MetaSettingsPanel
      s={m}
      inboundUrl={`${proto}://${host}/api/leads/inbound`}
    />
  );
}
