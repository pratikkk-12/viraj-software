"use client";

import { ClipboardPaste, ListOrdered, ScanLine, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { generateSerials, parseSerialList, serialFromScan, serialProblem } from "@/lib/serials";
import { cn } from "@/lib/utils";
import { ScanBox, type ScanFeedback } from "./scan-box";

/**
 * Serial numbers for a line of a purchase: scan (camera or a USB / Bluetooth scanner, which types
 * into the box and presses Enter), type, paste a list, or generate a range (RT-101 to RT-110).
 * Duplicates are ignored with "Already scanned".
 */
export function SerialCollector({
  value,
  onChange,
  expected,
  label = "Serial numbers",
}: {
  value: string[];
  onChange: (v: string[]) => void;
  /** How many units this line has (one serial number each). */
  expected?: number;
  label?: string;
}) {
  const [paste, setPaste] = useState(false);
  const [gen, setGen] = useState(false);
  const add = (list: string[]): ScanFeedback => {
    const fresh: string[] = [];
    for (const s of list) {
      const p = serialProblem(s);
      if (p) return { ok: false, message: p };
      if (!value.includes(s) && !fresh.includes(s)) fresh.push(s);
    }
    if (!fresh.length) return { ok: false, message: list.length === 1 ? `${list[0]}: Already scanned` : "Already scanned", duplicate: true };
    onChange([...value, ...fresh]);
    return { ok: true, message: fresh.length === 1 ? `${fresh[0]} added` : `${fresh.length} serial numbers added` };
  };
  const done = expected != null && value.length === expected;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">
          {label}
          {expected != null ? (
            <span className={cn("ml-2 rounded-full px-2 py-0.5 text-xs", done ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900")}>
              {value.length} of {expected}
            </span>
          ) : null}
        </span>
        <div className="flex gap-1.5">
          <Button type="button" size="sm" variant="ghost" onClick={() => setPaste(true)}>
            <ClipboardPaste aria-hidden /> Paste list
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setGen(true)}>
            <ListOrdered aria-hidden /> Generate serials
          </Button>
        </div>
      </div>
      <ScanBox placeholder="Scan or type a serial number, then Enter" onScan={(text) => add([serialFromScan(text)])} icon={<ScanLine className="size-5" aria-hidden />} />
      {value.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label={label}>
          {value.map((s) => (
            <li key={s} className="flex items-center gap-1 rounded-full border bg-secondary py-0.5 pr-1 pl-2.5 font-mono text-sm">
              {s}
              <button type="button" className="grid size-6 place-items-center rounded-full hover:bg-card" onClick={() => onChange(value.filter((x) => x !== s))} aria-label={`Remove ${s}`}>
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <PasteDialog open={paste} onOpenChange={setPaste} onAdd={(list) => add(list)} />
      <GenerateDialog open={gen} onOpenChange={setGen} onAdd={(list) => add(list)} suggestedCount={expected ? expected - value.length : undefined} />
    </div>
  );
}

function PasteDialog({ open, onOpenChange, onAdd }: { open: boolean; onOpenChange: (o: boolean) => void; onAdd: (l: string[]) => ScanFeedback }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const list = parseSerialList(text);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Paste serial numbers</DialogTitle>
          <DialogDescription>One per line, or separated by commas or spaces (for example from the supplier&apos;s invoice or Excel).</DialogDescription>
        </DialogHeader>
        <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} aria-label="Serial numbers" className="font-mono" />
        {msg ? <p className="text-sm font-medium text-destructive">{msg}</p> : <p className="text-sm text-muted-foreground">{list.length} serial numbers found.</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!list.length}
            onClick={() => {
              const r = onAdd(list);
              if (!r.ok && !r.duplicate) return setMsg(r.message);
              setText("");
              setMsg(null);
              onOpenChange(false);
            }}
          >
            Add {list.length || ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GenerateDialog({ open, onOpenChange, onAdd, suggestedCount }: { open: boolean; onOpenChange: (o: boolean) => void; onAdd: (l: string[]) => ScanFeedback; suggestedCount?: number }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const first = useRef<HTMLInputElement>(null);
  const r = from && to ? generateSerials(from, to) : null;
  const error = r && "error" in r ? r.error : null;
  const list = r && "serials" in r ? r.serials : [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onOpenAutoFocus={() => first.current?.focus()}>
        <DialogHeader>
          <DialogTitle>Generate serial numbers</DialogTitle>
          <DialogDescription>For example RT-101 to RT-110 gives 10 serial numbers.{suggestedCount ? ` This line still needs ${suggestedCount}.` : ""}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            First
            <Input ref={first} value={from} onChange={(e) => setFrom(e.target.value)} className="font-mono uppercase" placeholder="RT-101" />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Last
            <Input value={to} onChange={(e) => setTo(e.target.value)} className="font-mono uppercase" placeholder="RT-110" />
          </label>
        </div>
        {error ? <p className="text-sm font-medium text-destructive">{error}</p> : list.length ? <p className="text-sm text-muted-foreground">{list.length} serial numbers: {list.slice(0, 3).join(", ")}{list.length > 3 ? ` … ${list.at(-1)}` : ""}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!list.length}
            onClick={() => {
              onAdd(list);
              setFrom("");
              setTo("");
              onOpenChange(false);
            }}
          >
            Add {list.length || ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
