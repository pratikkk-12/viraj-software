"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatINR } from "@/lib/pricing";

// Two series from the app's validated categorical palette (adjacent CVD-safe pair), fixed per series.
const BLUE = "#2a78d6";
const ORANGE = "#eb6834";
const axis = { fontSize: 12, fill: "var(--muted-foreground)" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
const short = (paise: number) => {
  const r = paise / 100;
  if (r >= 1_00_000) return `₹${(r / 1_00_000).toLocaleString("en-IN", { maximumFractionDigits: 1 })}L`;
  if (r >= 1000) return `₹${(r / 1000).toLocaleString("en-IN", { maximumFractionDigits: 0 })}k`;
  return `₹${r}`;
};

function Legend({ items }: { items: [string, string][] }) {
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground" aria-label="Legend">
      {items.map(([c, label]) => (
        <li key={label} className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm" style={{ background: c }} aria-hidden />
          {label}
        </li>
      ))}
    </ul>
  );
}

function Tip({ active, payload, label, money, title }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; money: boolean; title: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  const fmt = (v: number) => (money ? formatINR(v) : `${v} unit${v === 1 ? "" : "s"}`);
  return (
    <div className="min-w-44 rounded-lg border bg-popover px-3 py-2 text-sm shadow-md">
      <p className="mb-1 font-medium">{title(label ?? "")}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
            {p.name}
          </span>
          <span className="tabular-nums">{fmt(p.value)}</span>
        </p>
      ))}
      <p className="mt-1 flex justify-between gap-4 border-t pt-1 font-medium">
        <span>Total</span>
        <span className="tabular-nums">{fmt(payload.reduce((a, p) => a + p.value, 0))}</span>
      </p>
    </div>
  );
}

/** Sales per month (or per firm), retail and interfirm stacked. */
export function SalesChart({ rows, by, interfirm = true }: { rows: { label: string; retail: number; interfirm: number }[]; by: "month" | "firm"; interfirm?: boolean }) {
  if (!rows.some((r) => r.retail || r.interfirm)) return <p className="text-sm text-muted-foreground">No sales in this period.</p>;
  return (
    <figure>
      <Legend items={[[BLUE, "Retail (customer sales)"], [ORANGE, "Interfirm"]]} />
      <div className="h-64 w-full" role="img" aria-label={`Sales by ${by}${interfirm ? ", retail and interfirm" : ""}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} tickFormatter={by === "month" ? monthLabel : undefined} />
            <YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={short} width={56} />
            <Tooltip cursor={{ fill: "var(--secondary)" }} content={<Tip money title={(l) => (by === "month" ? monthLabel(l) : l)} />} />
            <Bar dataKey="retail" name="Retail" stackId="s" fill={BLUE} stroke="var(--card)" strokeWidth={2} />
            {interfirm ? <Bar dataKey="interfirm" name="Interfirm" stackId="s" fill={ORANGE} stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]} /> : null}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** Units with serial numbers per firm: Available and In transit. */
export function StockChart({ rows }: { rows: { firm: string; available: number; inTransit: number }[] }) {
  if (!rows.some((r) => r.available || r.inTransit)) return <p className="text-sm text-muted-foreground">No units in stock.</p>;
  return (
    <figure>
      <Legend items={[[BLUE, "Available"], [ORANGE, "In transit"]]} />
      <div className="h-64 w-full" role="img" aria-label="Units by firm: available and in transit">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="32%">
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="firm" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} />
            <YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} width={32} />
            <Tooltip cursor={{ fill: "var(--secondary)" }} content={<Tip money={false} title={(l) => l} />} />
            <Bar dataKey="available" name="Available" stackId="s" fill={BLUE} stroke="var(--card)" strokeWidth={2} />
            <Bar dataKey="inTransit" name="In transit" stackId="s" fill={ORANGE} stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
