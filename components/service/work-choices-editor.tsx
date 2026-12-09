"use client";

import { ChevronDown, ChevronUp, Loader2, Plus, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveWorkChoicesAction } from "@/lib/actions/service";

interface Row {
  key: string;
  id: string | null;
  en: string;
  mr: string;
  isActive: boolean;
}

/** Settings > Service: rename (English and Marathi), reorder, switch off and add work tiles. Saved as one list. */
export function WorkChoicesEditor({ initial }: { initial: { id: string; en: string; mr: string; isActive: boolean }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [rows, setRows] = useState<Row[]>(() => initial.map((r) => ({ ...r, key: r.id })));
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, by: -1 | 1) =>
    setRows((rs) => {
      const j = i + by;
      if (j < 0 || j >= rs.length) return rs;
      const out = [...rs];
      [out[i], out[j]] = [out[j], out[i]];
      return out;
    });
  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveWorkChoicesAction(rows.filter((x) => x.id || x.en.trim() || x.mr.trim()).map(({ id, en, mr, isActive }) => ({ id, en, mr, isActive })));
      if (!r.ok) return setError(r.message);
      toast.success("Choices saved");
      router.refresh();
    });
  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <ol className="flex flex-col gap-3">
        {rows.map((r, i) => (
          <li key={r.key} className="flex flex-col gap-2 rounded-2xl border bg-card p-3 sm:flex-row sm:items-end">
            <div className="flex gap-1 sm:flex-col">
              <Button type="button" variant="outline" size="icon" aria-label={`Move ${r.en || "this choice"} up`} disabled={pending || i === 0} onClick={() => move(i, -1)}>
                <ChevronUp aria-hidden />
              </Button>
              <Button type="button" variant="outline" size="icon" aria-label={`Move ${r.en || "this choice"} down`} disabled={pending || i === rows.length - 1} onClick={() => move(i, 1)}>
                <ChevronDown aria-hidden />
              </Button>
            </div>
            <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
              English
              <Input value={r.en} maxLength={60} disabled={pending} onChange={(e) => set(i, { en: e.target.value })} />
            </label>
            <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
              Marathi
              <Input value={r.mr} maxLength={60} lang="mr" disabled={pending} onChange={(e) => set(i, { mr: e.target.value })} />
            </label>
            <label className="flex items-center gap-2 pb-2.5 text-sm font-medium">
              <input type="checkbox" className="size-5" checked={r.isActive} disabled={pending} onChange={(e) => set(i, { isActive: e.target.checked })} /> In use
            </label>
          </li>
        ))}
      </ol>
      <Button type="button" variant="outline" className="self-start" disabled={pending} onClick={() => setRows((rs) => [...rs, { key: `new-${Date.now()}`, id: null, en: "", mr: "", isActive: true }])}>
        <Plus aria-hidden /> Add a choice
      </Button>
      {error ? (
        <p className="font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button className="self-start" disabled={pending} onClick={save}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} Save choices
      </Button>
    </div>
  );
}
