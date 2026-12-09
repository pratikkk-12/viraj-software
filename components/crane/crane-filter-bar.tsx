"use client";

import { useUrlFilters } from "@/components/common/filter-bar";
import { Input } from "@/components/ui/input";

/** Dates and crane for the Crane page (kept in the address bar). */
export function CraneFilterBar({ from, to, crane, cranes }: { from: string; to: string; crane: string; cranes: { id: string; name: string }[] }) {
  const { set, pending } = useUrlFilters();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1 text-sm font-medium text-muted-foreground">
        From
        <Input type="date" value={from} disabled={pending} onChange={(e) => set("from", e.target.value || null)} className="h-11 w-44" />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium text-muted-foreground">
        To
        <Input type="date" value={to} disabled={pending} onChange={(e) => set("to", e.target.value || null)} className="h-11 w-44" />
      </label>
      {cranes.length > 1 ? (
        <label className="flex flex-col gap-1 text-sm font-medium text-muted-foreground">
          Crane
          <select value={crane} disabled={pending} onChange={(e) => set("crane", e.target.value || null)} className="h-11 rounded-xl border bg-card px-3 text-base text-foreground">
            <option value="">All cranes</option>
            {cranes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </div>
  );
}
