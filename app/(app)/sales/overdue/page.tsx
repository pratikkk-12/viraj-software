import type { Metadata } from "next";
import { FileSpreadsheet, Phone } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { formatINR } from "@/lib/pricing";
import { overduePage } from "@/lib/statements-data";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Overdue" };

type Sp = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default function OverduePage({ searchParams }: { searchParams: Sp }) {
  return (
    <>
      <PageHeader title="Overdue" description="Every customer with a balance due, oldest unpaid bill first. Tap a mobile number to call." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const q = await searchParams;
  const village = one(q.village);
  const taluka = one(q.taluka);
  const d = await overduePage({ village, taluka });
  const qs = new URLSearchParams({ ...(village ? { village } : {}), ...(taluka ? { taluka } : {}) }).toString();
  return (
    <div className="flex flex-col gap-4">
      <form className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4" method="get">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Village
          <Input name="village" defaultValue={village} className="w-44" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Taluka
          <Input name="taluka" defaultValue={taluka} className="w-44" />
        </label>
        <Button type="submit" variant="outline">
          Show
        </Button>
        <Button asChild variant="outline">
          <a href={`/api/sales/overdue/export${qs ? `?${qs}` : ""}`}>
            <FileSpreadsheet aria-hidden /> Excel
          </a>
        </Button>
      </form>
      <p className="font-semibold">
        {d.firmName}: {d.rows.length} customer{d.rows.length === 1 ? "" : "s"} owe {formatINR(d.totalPaise)}
      </p>
      {d.rows.length ? (
        <ul className="flex flex-col gap-2">
          {d.rows.map((r) => (
            <li key={r.customerId} className="flex flex-col gap-2 rounded-2xl border bg-card p-4 sm:flex-row sm:items-center sm:gap-4">
              <div className="min-w-0 flex-1">
                <Link href={`/statements?customer=${r.customerId}`} className="font-semibold text-primary hover:underline">
                  {r.name}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {[r.village, r.taluka, r.firms].filter(Boolean).join(" · ")} · {r.bills} bill{r.bills === 1 ? "" : "s"} · oldest {formatDate(r.oldest)}
                </p>
              </div>
              <span className={`text-sm font-semibold ${r.daysOverdue > 60 ? "text-destructive" : ""}`}>{r.daysOverdue} days overdue</span>
              {r.mobile ? (
                <a href={`tel:${r.mobile}`} className="inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm font-medium text-primary">
                  <Phone className="size-4" aria-hidden /> {r.mobile}
                </a>
              ) : null}
              <span className="font-semibold sm:w-32 sm:text-right">{formatINR(r.duePaise)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={Phone} title="Nothing overdue" description="Every bill in these firms is paid." />
      )}
    </div>
  );
}
