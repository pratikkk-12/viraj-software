/** The terms saved on a bill, exactly as printed. They never change after the bill is saved. */
export function SavedTerms({
  terms,
}: {
  terms: { name: string | null; lines: string[] } | null;
}) {
  if (!terms?.lines.length) return null;
  return (
    <section className="rounded-2xl border bg-card p-4 text-sm">
      <h2 className="text-lg font-semibold">Terms</h2>
      {terms.name ? (
        <p className="mb-2 text-muted-foreground">{terms.name}</p>
      ) : null}
      <ol className="list-decimal space-y-1 pl-6">
        {terms.lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ol>
    </section>
  );
}
