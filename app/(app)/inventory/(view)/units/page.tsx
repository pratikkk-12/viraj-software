import type { Metadata } from "next";
import { Barcode } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { STATUS_WORDS, UnitStatusChip } from "@/components/units/unit-bits";
import { unitPath } from "@/lib/serials";
import { listUnits } from "@/lib/units-data";
import { cn } from "@/lib/utils";

/** Reads who is signed in (and stops with forbidden() when they may not see it), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export const metadata: Metadata = { title: "Serial numbers" };

type Sp = Promise<Record<string, string | string[] | undefined>>;
const FILTERS = [
  { key: "", label: "All" },
  { key: "AVAILABLE", label: "Available" },
  { key: "RESERVED", label: "Reserved" },
  { key: "IN_TRANSIT", label: "In transit" },
  { key: "SOLD", label: "Sold" },
];

export default function UnitsPage({ searchParams }: { searchParams: Sp }) {
  return (
    <div>
      <PageHeader title="Serial numbers" description="Every unit with a serial number in the firms on screen: where it is and what happened to it." />
      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" ? sp.status : "";
  const q = typeof sp.q === "string" ? sp.q : "";
  const rows = await listUnits({ status, q });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <nav aria-label="Show" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <ul className="flex w-max gap-1 rounded-xl bg-secondary p-1">
            {FILTERS.map((f) => (
              <li key={f.key}>
                <Link href={`/inventory/units?${new URLSearchParams({ ...(f.key ? { status: f.key } : {}), ...(q ? { q } : {}) })}`} aria-current={status === f.key ? "page" : undefined} className={cn("flex h-9 items-center rounded-lg px-3 text-sm font-medium", status === f.key ? "bg-card text-primary shadow-sm" : "text-muted-foreground")}>
                  {f.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <form className="flex-1" action="/inventory/units">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <input name="q" defaultValue={q} placeholder="Search serial number or product" aria-label="Search serial number or product" className="h-10 w-full rounded-xl border bg-card px-3" />
        </form>
      </div>
      {!rows.length ? (
        <EmptyState icon={Barcode} title="No units here" description="Units appear when a supplier purchase with serial numbers is saved." />
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {rows.map((u) => (
            <li key={u.id}>
              <Link href={unitPath(u.serialNo)} className="flex items-center justify-between gap-3 rounded-2xl border bg-card p-3 hover:border-primary">
                <span className="min-w-0">
                  <span className="block font-mono font-semibold">{u.serialNo}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {u.itemName}
                    {u.model ? ` · ${u.model}` : ""} · {u.firm}
                  </span>
                </span>
                <UnitStatusChip tone={STATUS_WORDS[u.status].tone} text={STATUS_WORDS[u.status].text} className="shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
