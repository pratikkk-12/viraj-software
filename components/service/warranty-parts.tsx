/** The warranty of each part: Active, Expired or Not covered (from lib/warranty). */
export function WarrantyParts({ parts }: { parts: { part: string; covers: string; excludes: string; state: "ACTIVE" | "EXPIRED" | "NOT_COVERED"; text: string }[] }) {
  if (!parts.length) return <p className="text-sm text-muted-foreground">No warranty on this product.</p>;
  return (
    <ul className="flex flex-col divide-y rounded-xl border">
      {parts.map((p) => (
        <li key={p.part} className="flex flex-col gap-0.5 p-3 text-sm">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{p.part}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${p.state === "ACTIVE" ? "bg-emerald-100 text-emerald-900" : p.state === "EXPIRED" ? "bg-red-100 text-red-900" : "bg-muted text-muted-foreground"}`}>{p.text}</span>
          </span>
          {p.covers ? <span className="text-muted-foreground">Covers: {p.covers}</span> : null}
          {p.excludes ? <span className="text-muted-foreground">Not covered: {p.excludes}</span> : null}
        </li>
      ))}
    </ul>
  );
}
