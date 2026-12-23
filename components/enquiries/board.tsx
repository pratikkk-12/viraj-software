"use client";

import { ArrowDown, ArrowLeft, ArrowUp, CalendarClock, Download, FileUp, LayoutGrid, List, Megaphone, MoreHorizontal, Plus, Settings2, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { stageColor } from "@/lib/crm/stages";
import { DATE_FILTERS, ENQUIRY_SORTS, FOLLOW_UP_FILTERS, whatsappLink } from "@/lib/enquiries";
import type { EnquiryBoard, EnquiryCard, EnquiryDetail } from "@/lib/enquiries-data";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EnquiryPanel } from "./enquiry-panel";
import { useMover } from "./mover";
import { StageSettings } from "./stage-settings";
import { Stars } from "./stars";

/** Keep the other filters, change one. */
function useQuery() {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const href = (changes: Record<string, string | null>) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    return `${path}${q.size ? `?${q}` : ""}`;
  };
  return { sp, href, set: (changes: Record<string, string | null>) => router.push(href(changes), { scroll: false }) };
}

/** The header buttons: + New enquiry, Board or List, Edit stages (Owner), and "..." with Import from Meta and Excel. */
export function BoardActions({ board }: { board: EnquiryBoard }) {
  const { sp, href } = useQuery();
  const [stagesOpen, setStagesOpen] = useState(false);
  const list = sp.get("view") === "list";
  return (
    <>
      {board.canAdd ? (
        <Button asChild size="lg" className="h-11">
          <Link href="/enquiries/new">
            <Plus aria-hidden /> New enquiry
          </Link>
        </Button>
      ) : null}
      <div role="group" aria-label="View" className="inline-flex rounded-lg border bg-card p-0.5">
        <Link href={href({ view: null, enquiry: null })} aria-current={!list ? "page" : undefined} className={cn("inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-sm", !list ? "bg-primary text-primary-foreground" : "hover:bg-secondary")}>
          <LayoutGrid className="size-4" aria-hidden /> Board
        </Link>
        <Link href={href({ view: "list", enquiry: null })} aria-current={list ? "page" : undefined} className={cn("inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-sm", list ? "bg-primary text-primary-foreground" : "hover:bg-secondary")}>
          <List className="size-4" aria-hidden /> List
        </Link>
      </div>
      {board.canStages ? (
        <Button type="button" variant="outline" size="lg" className="h-11" onClick={() => setStagesOpen(true)}>
          <Settings2 aria-hidden /> Edit stages
        </Button>
      ) : null}
      {board.canImport || board.canExport ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="lg" className="h-11 w-11 px-0" aria-label="More">
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {board.canImport ? (
              <DropdownMenuItem asChild>
                <Link href="/enquiries/import">
                  <FileUp aria-hidden /> Import from Meta
                </Link>
              </DropdownMenuItem>
            ) : null}
            {board.canExport ? (
              <DropdownMenuItem asChild>
                <a href="/api/enquiries/export">
                  <Download aria-hidden /> Excel download
                </a>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {board.canStages ? (
        <Sheet open={stagesOpen} onOpenChange={setStagesOpen}>
          <SheetContent side="right" className="w-full overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
            <SheetHeader>
              <SheetTitle>Edit stages</SheetTitle>
              <SheetDescription>The same stages as in Settings. Won and Lost stay last.</SheetDescription>
            </SheetHeader>
            <div className="px-4 pb-6">
              <StageSettings stages={board.stages} />
            </div>
          </SheetContent>
        </Sheet>
      ) : null}
    </>
  );
}

/** The Enquiries board or list, the filters, and the side panel for ?enquiry=<id>. */
export function EnquiriesBoard({ board, panel, today }: { board: EnquiryBoard; panel: EnquiryDetail | null; today: string }) {
  const router = useRouter();
  const { sp, href } = useQuery();
  const [tab, setTab] = useState(board.stages[0]?.id ?? "");
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [opening, startOpen] = useTransition();
  const [openingId, setOpeningId] = useState<string | null>(null);
  const openedHere = useRef(false);
  const mover = useMover({ stages: board.stages, reasons: board.lostReasons, canSell: board.canSell });
  const list = sp.get("view") === "list";
  const wanted = sp.get("enquiry");
  const cardsIn = (stageId: string) => board.cards.filter((c) => c.stageId === stageId);

  const openCard = (id: string) => {
    openedHere.current = true;
    setOpeningId(id);
    startOpen(() => router.push(href({ enquiry: id }), { scroll: false }));
  };
  // Opened from the board: step back (like the browser's Back). Opened from a shared link: just drop ?enquiry.
  const closePanel = () => {
    setOpeningId(null);
    if (openedHere.current) {
      openedHere.current = false;
      router.back();
    } else router.replace(href({ enquiry: null }), { scroll: false });
  };
  // While the tapped enquiry loads, the panel shows a placeholder.
  const pendingId = opening ? openingId : null;
  const panelOpen = !!wanted || !!pendingId;
  const showing = panel && panel.id === (pendingId ?? wanted) ? panel : null;

  const drop = (stageId: string) => {
    const card = board.cards.find((c) => c.id === dragId);
    setDragId(null);
    setOverId(null);
    if (card && board.canMove) mover.move(card, stageId);
  };
  const cardProps = { canMove: board.canMove, onOpen: openCard, mover };
  const tabStage = board.stages.find((s) => s.id === tab);

  return (
    <div className="flex flex-col gap-4">
      <Filters board={board} />
      {list ? (
        <ListView cards={board.cards} onOpen={openCard} />
      ) : (
        <>
          {/* Phone: stage tabs with counts (they wrap: no sideways scrolling). */}
          <nav aria-label="Stages" className="grid grid-cols-3 gap-1.5 md:hidden">
            {board.stages.map((s) => (
              <button key={s.id} type="button" onClick={() => setTab(s.id)} aria-pressed={tab === s.id} className={cn("flex min-h-12 flex-col items-center justify-center rounded-xl border px-1 text-sm font-medium leading-tight", tab === s.id ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
                <span className="max-w-full truncate">{s.name}</span>
                <span className="text-xs tabular-nums opacity-80">{s.count}</span>
              </button>
            ))}
          </nav>
          <div className="flex flex-col gap-2 md:hidden">
            {board.canAdd && tabStage?.type === "OPEN" ? (
              <Button asChild variant="outline" className="h-11">
                <Link href={`/enquiries/new?stage=${tab}`}>
                  <Plus aria-hidden /> Add to {tabStage.name}
                </Link>
              </Button>
            ) : null}
            <Column cards={cardsIn(tab)} {...cardProps} />
          </div>
          {/* Laptop: the columns; drag a card to another column. */}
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
                  <span className={cn("size-2.5 shrink-0 rounded-full", stageColor(s.color).dot)} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  <span className="rounded-full bg-card px-2 py-0.5 text-xs tabular-nums">{s.count}</span>
                  {board.canAdd && s.type === "OPEN" ? (
                    <Link href={`/enquiries/new?stage=${s.id}`} className="grid size-8 place-items-center rounded-full hover:bg-card" aria-label={`Add an enquiry to ${s.name}`}>
                      <Plus className="size-4" aria-hidden />
                    </Link>
                  ) : null}
                </h2>
                <Column cards={cardsIn(s.id)} {...cardProps} draggable onDragStart={setDragId} />
              </section>
            ))}
          </div>
        </>
      )}
      {mover.dialog}
      <Sheet open={panelOpen} onOpenChange={(o) => !o && closePanel()}>
        <SheetContent side="right" showCloseButton={false} className="w-full gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl data-[side=right]:lg:max-w-2xl">
          <SheetHeader className="sticky top-0 z-10 flex-row items-center gap-2 border-b bg-popover px-3 py-2">
            <Button type="button" variant="ghost" className="h-11 text-base" onClick={closePanel}>
              <ArrowLeft aria-hidden /> Back
            </Button>
            <SheetTitle className="sr-only">{showing ? showing.name : "Enquiry"}</SheetTitle>
            <SheetDescription className="sr-only">Everything about this enquiry</SheetDescription>
          </SheetHeader>
          <div className="p-4">
            {showing ? (
              <EnquiryPanel e={showing} today={today} />
            ) : wanted && !pendingId && !panel ? (
              <p className="rounded-xl border bg-card p-4 text-sm" data-testid="enquiry-not-found">
                This enquiry isn&apos;t there, or it isn&apos;t one you can open.
              </p>
            ) : (
              <div className="flex flex-col gap-3" aria-busy>
                <Skeleton className="h-10 w-2/3" />
                <Skeleton className="h-24" />
                <Skeleton className="h-40" />
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

type Mover = ReturnType<typeof useMover>;
type CardProps = { canMove: boolean; onOpen: (id: string) => void; mover: Mover };

function Column({ cards, draggable, onDragStart, ...rest }: { cards: EnquiryCard[]; draggable?: boolean; onDragStart?: (id: string) => void } & CardProps) {
  if (!cards.length) return <p className="rounded-xl border border-dashed bg-card p-4 text-center text-sm text-muted-foreground">No enquiries here.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {cards.map((c) => (
        <li key={c.id} draggable={draggable && rest.canMove} onDragStart={() => onDragStart?.(c.id)} className={cn(draggable && rest.canMove && "cursor-grab active:cursor-grabbing")}>
          <Card c={c} {...rest} />
        </li>
      ))}
    </ul>
  );
}

/** A calm card: who, what, where from, how keen, when next, whose. Everything else is in the panel. */
function Card({ c, canMove, onOpen, mover }: { c: EnquiryCard } & CardProps) {
  const open = c.stageType === "OPEN";
  return (
    <article className="relative rounded-xl border bg-card shadow-sm hover:border-primary/40" data-testid="enquiry-card">
      <button type="button" onClick={() => onOpen(c.id)} className="flex w-full flex-col gap-1.5 rounded-xl p-3 pr-11 text-left focus-visible:outline-2 focus-visible:outline-primary">
        <span className="block min-w-0">
          <span className="block truncate font-semibold">{c.name}</span>
          <span className="block truncate text-sm text-muted-foreground">{c.village ?? "Village not noted"}</span>
        </span>
        {c.product ? <span className="line-clamp-1 text-sm">{c.product}</span> : null}
        <span className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5", c.fromMeta ? "border-blue-200 bg-blue-50 text-blue-800" : "bg-secondary")}>
            {c.fromMeta ? <Megaphone className="size-3" aria-hidden /> : null}
            {c.source}
          </span>
          <Stars value={c.priority} />
          {c.missing ? <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-900">Details missing</span> : null}
        </span>
        <span className="flex w-full items-center justify-between gap-2 text-xs">
          {c.nextFollowUp && open ? (
            <span className={cn("inline-flex items-center gap-1 font-medium", c.overdue ? "text-red-700" : c.dueToday ? "text-amber-800" : "text-muted-foreground")}>
              <CalendarClock className="size-3.5" aria-hidden />
              {c.overdue ? "Overdue · " : ""}
              {formatDate(c.nextFollowUp)}
            </span>
          ) : c.lostReason ? (
            <span className="text-red-700">{c.lostReason}</span>
          ) : (
            <span className="text-muted-foreground">{open ? "Nothing planned" : c.stageName}</span>
          )}
          {c.assignedName ? (
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-semibold" title={c.assignedName} aria-label={`Assigned to ${c.assignedName}`}>
              {c.initials}
            </span>
          ) : null}
        </span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="absolute right-1 top-1 grid size-10 place-items-center rounded-full text-muted-foreground hover:bg-secondary" aria-label={`More for ${c.name}`}>
            <MoreHorizontal className="size-5" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {c.mobile ? (
            <>
              <DropdownMenuItem asChild>
                <a href={`tel:${c.mobile}`}>Call</a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={whatsappLink(c.mobile)} target="_blank" rel="noopener noreferrer">
                  WhatsApp
                </a>
              </DropdownMenuItem>
            </>
          ) : null}
          {canMove ? (
            <>
              {c.mobile ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem onSelect={() => mover.pick(c)}>Move to…</DropdownMenuItem>
              {c.stageType !== "WON" ? <DropdownMenuItem onSelect={() => mover.markWon(c)}>Mark as won</DropdownMenuItem> : null}
              {c.stageType !== "LOST" ? <DropdownMenuItem onSelect={() => mover.markLost(c)}>Mark as lost</DropdownMenuItem> : null}
            </>
          ) : null}
          <DropdownMenuItem onSelect={() => onOpen(c.id)}>Open</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </article>
  );
}

type Col = "name" | "village" | "product" | "stage" | "priority" | "source" | "follow" | "assigned" | "changed";
const COLS: [Col, string][] = [
  ["name", "Name"],
  ["village", "Village"],
  ["product", "Product"],
  ["stage", "Stage"],
  ["priority", "Priority"],
  ["source", "Source"],
  ["follow", "Follow-up"],
  ["assigned", "Assigned"],
  ["changed", "Last change"],
];
const keyOf = (c: EnquiryCard, col: Col): string | number =>
  col === "name" ? c.name.toLowerCase() : col === "village" ? (c.village ?? "").toLowerCase() : col === "product" ? (c.product ?? "").toLowerCase() : col === "stage" ? c.stageName : col === "priority" ? c.priority : col === "source" ? c.source : col === "follow" ? (c.nextFollowUp ?? "9999") : col === "assigned" ? (c.assignedName ?? "~") : c.updatedAt;

/** List view: a sortable table on laptops, simple rows on phones. */
function ListView({ cards, onOpen }: { cards: EnquiryCard[]; onOpen: (id: string) => void }) {
  const [by, setBy] = useState<{ col: Col; up: boolean } | null>(null);
  const rows = by
    ? [...cards].sort((a, b) => {
        const x = keyOf(a, by.col);
        const y = keyOf(b, by.col);
        return (x < y ? -1 : x > y ? 1 : 0) * (by.up ? 1 : -1);
      })
    : cards;
  if (!cards.length) return <p className="rounded-xl border border-dashed bg-card p-4 text-center text-sm text-muted-foreground">No enquiries match.</p>;
  return (
    <>
      <ul className="flex flex-col divide-y rounded-2xl border bg-card md:hidden">
        {rows.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onOpen(c.id)} className="flex w-full items-center gap-3 p-3 text-left">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.name}</span>
                <span className="block truncate text-sm text-muted-foreground">{[c.village, c.stageName].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs">
                <Stars value={c.priority} />
                {c.nextFollowUp && c.stageType === "OPEN" ? <span className={cn(c.overdue ? "font-medium text-red-700" : "text-muted-foreground")}>{c.overdue ? "Overdue" : formatDate(c.nextFollowUp)}</span> : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-hidden rounded-2xl border bg-card md:block">
        <table className="w-full table-fixed text-sm">
          <thead className="bg-secondary/60 text-left text-xs">
            <tr>
              {COLS.map(([col, label]) => (
                <th key={col} scope="col" className="p-0 font-medium" aria-sort={by?.col === col ? (by.up ? "ascending" : "descending") : undefined}>
                  <button type="button" className="flex h-10 w-full items-center gap-1 px-2 text-left hover:bg-secondary" onClick={() => setBy((b) => (b?.col === col ? { col, up: !b.up } : { col, up: col !== "priority" && col !== "changed" }))}>
                    <span className="truncate">{label}</span>
                    {by?.col === col ? by.up ? <ArrowUp className="size-3 shrink-0" aria-hidden /> : <ArrowDown className="size-3 shrink-0" aria-hidden /> : null}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((c) => (
              <tr key={c.id} className="cursor-pointer hover:bg-secondary/40" onClick={() => onOpen(c.id)}>
                <td className="truncate p-2 font-medium">
                  <button
                    type="button"
                    className="max-w-full truncate text-left hover:underline"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(c.id);
                    }}
                  >
                    {c.name}
                  </button>
                </td>
                <td className="truncate p-2">{c.village ?? "—"}</td>
                <td className="truncate p-2">{c.product ?? "—"}</td>
                <td className="truncate p-2">{c.stageName}</td>
                <td className="p-2">
                  <Stars value={c.priority} />
                </td>
                <td className="truncate p-2">{c.source}</td>
                <td className={cn("truncate p-2", c.overdue && "font-medium text-red-700")}>{c.nextFollowUp && c.stageType === "OPEN" ? `${c.overdue ? "Overdue · " : ""}${formatDate(c.nextFollowUp)}` : "—"}</td>
                <td className="truncate p-2">{c.assignedName ?? "—"}</td>
                <td className="truncate p-2">{c.days === 0 ? "Today" : `${c.days} d ago`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const sel = "h-11 min-w-0 rounded-xl border bg-card px-2 text-sm";
const FILTER_KEYS = ["assigned", "source", "priority", "follow", "added", "due"] as const;

/** Filters: search, assigned to, source, priority, follow-up, enquiry date, and sort. Phones: behind one "Filters" button. */
function Filters({ board }: { board: EnquiryBoard }) {
  const { sp, set } = useQuery();
  const [open, setOpen] = useState(false);
  const active = FILTER_KEYS.filter((k) => sp.get(k)).length;
  const search = (
    <form
      className="min-w-0 flex-1 basis-48"
      onSubmit={(e) => {
        e.preventDefault();
        set({ q: String(new FormData(e.currentTarget).get("q") ?? "").trim() || null });
      }}
    >
      <input name="q" type="search" defaultValue={sp.get("q") ?? ""} placeholder="Name, mobile, village or number" aria-label="Search enquiries" className="h-11 w-full rounded-xl border bg-card px-3" />
    </form>
  );
  const sort = (
    <select aria-label="Sort by" value={sp.get("sort") ?? ""} onChange={(e) => set({ sort: e.target.value || null })} className={sel}>
      <option value="">Sort: {ENQUIRY_SORTS.changed}</option>
      {Object.entries(ENQUIRY_SORTS)
        .filter(([k]) => k !== "changed")
        .map(([k, v]) => (
          <option key={k} value={k}>
            Sort: {v}
          </option>
        ))}
    </select>
  );
  const controls = (
    <>
      <select aria-label="Assigned to" value={sp.get("assigned") ?? ""} onChange={(e) => set({ assigned: e.target.value || null })} className={sel}>
        {board.seesAll ? (
          <>
            <option value="">Everyone</option>
            <option value="none">Unassigned</option>
            {board.team.map((t) => (
              <option key={t.teamMemberId} value={t.teamMemberId}>
                {t.name}
              </option>
            ))}
          </>
        ) : (
          <>
            <option value="">Mine and unassigned</option>
            <option value="me">Only mine</option>
            <option value="none">Unassigned</option>
          </>
        )}
      </select>
      <select aria-label="Source" value={sp.get("source") ?? ""} onChange={(e) => set({ source: e.target.value || null })} className={sel}>
        <option value="">Every source</option>
        {board.sources.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <select aria-label="Priority" value={sp.get("priority") ?? ""} onChange={(e) => set({ priority: e.target.value || null })} className={sel}>
        <option value="">Any priority</option>
        <option value="1">1 star or more</option>
        <option value="2">2 stars or more</option>
        <option value="3">3 stars</option>
      </select>
      <select aria-label="Follow-up" value={sp.get("follow") ?? ""} onChange={(e) => set({ follow: e.target.value || null, due: null })} className={sel}>
        <option value="">Any follow-up</option>
        {Object.entries(FOLLOW_UP_FILTERS).map(([k, v]) => (
          <option key={k} value={k}>
            Follow-up: {v}
          </option>
        ))}
      </select>
      <select aria-label="Enquiry date" value={sp.get("added") ?? ""} onChange={(e) => set({ added: e.target.value || null, ...(e.target.value !== "pick" ? { from: null, to: null } : {}) })} className={sel}>
        <option value="">Any date</option>
        {Object.entries(DATE_FILTERS).map(([k, v]) => (
          <option key={k} value={k}>
            Added: {v}
          </option>
        ))}
      </select>
      {sp.get("added") === "pick" ? (
        <span className="flex min-w-0 items-center gap-1">
          <input type="date" aria-label="From" value={sp.get("from") ?? ""} onChange={(e) => set({ from: e.target.value || null })} className={cn(sel, "min-w-0 flex-1")} />
          <input type="date" aria-label="To" value={sp.get("to") ?? ""} onChange={(e) => set({ to: e.target.value || null })} className={cn(sel, "min-w-0 flex-1")} />
        </span>
      ) : null}
      {sp.get("due") === "1" ? (
        <button type="button" className="h-11 rounded-xl border border-amber-300 bg-amber-50 px-3 text-sm text-amber-900" onClick={() => set({ due: null })}>
          Today or overdue ✕
        </button>
      ) : null}
    </>
  );
  return (
    <>
      <div className="hidden flex-wrap items-center gap-2 md:flex">
        {search}
        {controls}
        {sort}
      </div>
      <div className="flex items-center gap-2 md:hidden">
        {search}
        <Button type="button" variant="outline" className="h-11 shrink-0" onClick={() => setOpen(true)}>
          <SlidersHorizontal aria-hidden /> Filters{active ? ` (${active})` : ""}
        </Button>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Filters</SheetTitle>
            <SheetDescription>Changes show at once.</SheetDescription>
          </SheetHeader>
          <div className="grid gap-2 px-4 [&_select]:w-full">
            {controls}
            {sort}
          </div>
          <div className="grid grid-cols-2 gap-2 p-4">
            <Button type="button" variant="outline" className="h-12" onClick={() => set({ assigned: null, source: null, priority: null, follow: null, added: null, from: null, to: null, due: null, sort: null })}>
              Clear all
            </Button>
            <Button type="button" className="h-12" onClick={() => setOpen(false)}>
              Show enquiries
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
