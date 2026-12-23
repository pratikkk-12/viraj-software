"use client";

import { AlertTriangle, ArrowRightLeft, CalendarClock, Megaphone, Phone, UserCheck } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { moveEnquiryAction } from "@/lib/actions/enquiries";
import { stageColor } from "@/lib/crm/stages";
import type { EnquiryBoard, EnquiryCard } from "@/lib/enquiries-data";
import { formatDate } from "@/lib/format";
import { newRequestKey } from "@/lib/request-key-client";
import { cn } from "@/lib/utils";
import { MoveDialog, type Reason } from "./move-dialog";

/** The Enquiries board. Laptop: the columns with drag and drop. Phone: one stage at a time, with big tabs. */
export function EnquiriesBoard({ board, reasons, canSell }: { board: EnquiryBoard; reasons: Reason[]; canSell: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState(board.stages[0]?.id ?? "");
  const [moving, setMoving] = useState<{ card: EnquiryCard; step: "pick" | "lost" | "won" } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [, start] = useTransition();
  const cardsIn = (stageId: string) => board.cards.filter((c) => c.stageId === stageId);

  const drop = (stageId: string) => {
    const card = board.cards.find((c) => c.id === dragId);
    setDragId(null);
    setOverId(null);
    if (!card || card.stageId === stageId || !board.canMove) return;
    const stage = board.stages.find((s) => s.id === stageId)!;
    if (stage.type === "LOST") return setMoving({ card, step: "lost" });
    start(async () => {
      const r = await moveEnquiryAction(card.id, stageId, null, newRequestKey());
      if (!r.ok) return void toast.error(r.message);
      router.refresh();
      if (r.data.toType === "WON") setMoving({ card, step: "won" });
      else toast.success(`${card.name}: moved to ${stage.name}`);
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <Filters board={board} />
      {/* Phone: stage tabs with counts (they wrap: no sideways scrolling). */}
      <nav aria-label="Stages" className="grid grid-cols-3 gap-1.5 md:hidden">
        {board.stages.map((s) => (
          <button key={s.id} type="button" onClick={() => setTab(s.id)} aria-pressed={tab === s.id} className={cn("flex min-h-12 flex-col items-center justify-center rounded-xl border px-1 text-sm font-medium leading-tight", tab === s.id ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
            <span className="truncate">{s.name}</span>
            <span className="text-xs tabular-nums opacity-80">{s.count}</span>
          </button>
        ))}
      </nav>
      <div className="md:hidden">
        <Column cards={cardsIn(tab)} onMove={(card) => setMoving({ card, step: "pick" })} canMove={board.canMove} />
      </div>
      {/* Laptop: the columns, drag a card to another column. */}
      <div className="hidden gap-3 md:grid" style={{ gridTemplateColumns: `repeat(${board.stages.length}, minmax(0, 1fr))` }}>
        {board.stages.map((s) => (
          <section
            key={s.id}
            aria-label={s.name}
            onDragOver={(e) => {
              if (!board.canMove) return;
              e.preventDefault();
              setOverId(s.id);
            }}
            onDragLeave={() => setOverId((o) => (o === s.id ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              drop(s.id);
            }}
            className={cn("flex min-w-0 flex-col gap-2 rounded-2xl border bg-secondary/40 p-2", overId === s.id && "border-primary bg-secondary")}
          >
            <h2 className="flex items-center gap-2 px-1 pt-1 text-sm font-semibold">
              <span className={cn("size-2.5 rounded-full", stageColor(s.color).dot)} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="rounded-full bg-card px-2 py-0.5 text-xs tabular-nums">{s.count}</span>
            </h2>
            <Column cards={cardsIn(s.id)} onMove={(card) => setMoving({ card, step: "pick" })} canMove={board.canMove} draggable onDragStart={setDragId} />
          </section>
        ))}
      </div>
      {moving ? (
        <MoveDialog
          key={`${moving.card.id}-${moving.step}`}
          enquiry={{ id: moving.card.id, name: moving.card.name, stageId: moving.card.stageId }}
          stages={board.stages}
          reasons={reasons}
          open
          initialStep={moving.step}
          canSell={canSell}
          onOpenChange={(o) => !o && setMoving(null)}
        />
      ) : null}
    </div>
  );
}

function Column({ cards, onMove, canMove, draggable, onDragStart }: { cards: EnquiryCard[]; onMove: (c: EnquiryCard) => void; canMove: boolean; draggable?: boolean; onDragStart?: (id: string) => void }) {
  if (!cards.length) return <p className="rounded-xl border border-dashed bg-card p-4 text-center text-sm text-muted-foreground">No enquiries here.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {cards.map((c) => (
        <li key={c.id} draggable={draggable && canMove} onDragStart={() => onDragStart?.(c.id)} className={cn(draggable && canMove && "cursor-grab active:cursor-grabbing")}>
          <Card c={c} onMove={() => onMove(c)} canMove={canMove} />
        </li>
      ))}
    </ul>
  );
}

function Card({ c, onMove, canMove }: { c: EnquiryCard; onMove: () => void; canMove: boolean }) {
  return (
    <article className="flex flex-col gap-2 rounded-xl border bg-card p-3 shadow-sm" data-testid="enquiry-card">
      <div className="flex items-start justify-between gap-2">
        <Link href={`/enquiries/${c.id}`} className="min-w-0 flex-1">
          <span className="block truncate font-semibold hover:underline">{c.name}</span>
          <span className="block truncate text-sm text-muted-foreground">
            {[c.village, c.firm].filter(Boolean).join(" · ")}
          </span>
        </Link>
        {c.mobile ? (
          <a href={`tel:${c.mobile}`} className="grid size-11 shrink-0 place-items-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700" aria-label={`Call ${c.name} on ${c.mobile}`}>
            <Phone className="size-5" aria-hidden />
          </a>
        ) : null}
      </div>
      {c.product ? <p className="line-clamp-2 text-sm">{c.product}</p> : null}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5", c.fromMeta ? "border-blue-200 bg-blue-50 text-blue-800" : "bg-secondary")}>
          {c.fromMeta ? <Megaphone className="size-3" aria-hidden /> : null}
          {c.source}
        </span>
        {c.existingCustomer ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">
            <UserCheck className="size-3" aria-hidden /> Existing customer
          </span>
        ) : null}
        {c.checkNumber ? <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-900">Check number</span> : null}
        {c.needsFirm ? <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-900">Needs a firm</span> : null}
        {c.unassigned ? <span className="rounded-full border px-2 py-0.5 text-muted-foreground">Unassigned</span> : c.assignedName ? <span className="text-muted-foreground">{c.assignedName}</span> : null}
        {c.lostReason ? <span className="text-red-700">{c.lostReason}</span> : null}
      </div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{c.days === 0 ? "Changed today" : `${c.days} day${c.days === 1 ? "" : "s"} since last change`}</span>
        {c.nextFollowUp ? (
          <span className={cn("inline-flex items-center gap-1 font-medium", c.overdue ? "text-red-700" : c.dueToday ? "text-amber-800" : "text-muted-foreground")}>
            {c.overdue ? <AlertTriangle className="size-3.5" aria-hidden /> : <CalendarClock className="size-3.5" aria-hidden />}
            {c.overdue ? "Overdue: " : ""}
            {formatDate(c.nextFollowUp)}
          </span>
        ) : null}
      </div>
      {canMove ? (
        <Button type="button" variant="outline" className="h-11 w-full text-base" onClick={onMove}>
          <ArrowRightLeft aria-hidden /> Move to…
        </Button>
      ) : null}
    </article>
  );
}

/** Filters: assigned to, source, "Follow-up today or overdue", and search. The firm comes from the firm picker. */
function Filters({ board }: { board: EnquiryBoard }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const set = (k: string, v: string | null) => {
    const q = new URLSearchParams(sp.toString());
    if (v) q.set(k, v);
    else q.delete(k);
    router.push(`${path}${q.size ? `?${q}` : ""}`);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form
        className="min-w-0 flex-1 basis-full sm:basis-60"
        onSubmit={(e) => {
          e.preventDefault();
          set("q", String(new FormData(e.currentTarget).get("q") ?? "").trim() || null);
        }}
      >
        <input name="q" defaultValue={sp.get("q") ?? ""} placeholder="Name, mobile, village or number" aria-label="Search enquiries" className="h-11 w-full rounded-xl border bg-card px-3" />
      </form>
      {board.seesAll ? (
        <select aria-label="Assigned to" value={sp.get("assigned") ?? ""} onChange={(e) => set("assigned", e.target.value || null)} className="h-11 min-w-0 flex-1 rounded-xl border bg-card px-2 text-sm sm:flex-none">
          <option value="">Everyone</option>
          <option value="none">Unassigned</option>
          {board.team.map((t) => (
            <option key={t.teamMemberId} value={t.teamMemberId}>
              {t.name}
            </option>
          ))}
        </select>
      ) : (
        <select aria-label="Assigned to" value={sp.get("assigned") ?? ""} onChange={(e) => set("assigned", e.target.value || null)} className="h-11 min-w-0 flex-1 rounded-xl border bg-card px-2 text-sm sm:flex-none">
          <option value="">Mine and unassigned</option>
          <option value="me">Only mine</option>
          <option value="none">Unassigned</option>
        </select>
      )}
      <select aria-label="Source" value={sp.get("source") ?? ""} onChange={(e) => set("source", e.target.value || null)} className="h-11 min-w-0 flex-1 rounded-xl border bg-card px-2 text-sm sm:flex-none">
        <option value="">Every source</option>
        {board.sources.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <label className="flex h-11 items-center gap-2 rounded-xl border bg-card px-3 text-sm">
        <input type="checkbox" className="size-4" checked={sp.get("due") === "1"} onChange={(e) => set("due", e.target.checked ? "1" : null)} />
        Follow-up today or overdue
      </label>
    </div>
  );
}
