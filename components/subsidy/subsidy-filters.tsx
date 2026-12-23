"use client";

import { ClearFilters, SearchBox, useUrlFilters } from "@/components/common/filter-bar";
import { STATUS_LABEL, SUBSIDY_STATUSES } from "@/lib/subsidy";
import { cn } from "@/lib/utils";

const SELECT = "h-11 w-full rounded-xl border bg-card px-3 text-base text-foreground sm:w-auto";

/** Filters for the Subsidy list (kept in the address bar): search, status, scheme, firm, waiting > 30 days. */
export function SubsidyFilters({ schemes, firms, counts, waiting }: { schemes: string[]; firms: { id: string; name: string }[]; counts: Record<string, number>; waiting: number }) {
  const { params, set, pending } = useUrlFilters();
  const on = params.get("waiting") === "1";
  return (
    <div className="flex flex-col gap-3">
      <SearchBox label="Search subsidy cases" placeholder="Farmer, mobile, village, serial, case or bill no." />
      <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end">
        <label className="flex flex-col gap-1 text-sm font-medium text-muted-foreground">
          Status
          <select value={params.get("status") ?? ""} disabled={pending} onChange={(e) => set("status", e.target.value || null)} className={SELECT}>
            <option value="">All statuses</option>
            {SUBSIDY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]} ({counts[s] ?? 0})
              </option>
            ))}
          </select>
        </label>
        {schemes.length > 1 ? (
          <label className="flex flex-col gap-1 text-sm font-medium text-muted-foreground">
            Scheme
            <select value={params.get("scheme") ?? ""} disabled={pending} onChange={(e) => set("scheme", e.target.value || null)} className={SELECT}>
              <option value="">All schemes</option>
              {schemes.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {firms.length > 1 ? (
          <label className="flex flex-col gap-1 text-sm font-medium text-muted-foreground">
            Firm
            <select value={params.get("firm") ?? ""} disabled={pending} onChange={(e) => set("firm", e.target.value || null)} className={SELECT}>
              <option value="">All firms</option>
              {firms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          type="button"
          aria-pressed={on}
          disabled={pending}
          onClick={() => set("waiting", on ? null : "1")}
          className={cn("h-11 rounded-full border px-4 text-sm font-medium transition", on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-foreground hover:border-primary/40")}
        >
          Waiting more than 30 days ({waiting})
        </button>
        <ClearFilters keys={["q", "status", "scheme", "firm", "waiting"]} />
      </div>
    </div>
  );
}
