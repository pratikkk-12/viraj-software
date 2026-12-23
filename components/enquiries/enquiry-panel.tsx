"use client";

import { CalendarPlus, Copy, ExternalLink, Megaphone, MessageCircle, MoreHorizontal, Phone, ShoppingBag, Trophy, UserCheck, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addEnquiryNoteAction, assignEnquiryAction, changeEnquiryFirmAction, makeSaleFromEnquiryAction, setEnquiryPriorityAction, takeEnquiryAction, updateEnquiryAction } from "@/lib/actions/enquiries";
import { stageColor } from "@/lib/crm/stages";
import { whatsappLink } from "@/lib/enquiries";
import type { EnquiryDetail } from "@/lib/enquiries-data";
import { formatDate } from "@/lib/format";
import { newRequestKey } from "@/lib/request-key-client";
import { cn } from "@/lib/utils";
import { DoneFollowUpDialog, PlanFollowUpDialog } from "./follow-up-dialogs";
import { useMover } from "./mover";
import { Stars } from "./stars";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** Everything about one enquiry: in the side panel on the board, and on its own page. */
export function EnquiryPanel({ e, today, page }: { e: EnquiryDetail; today: string; page?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [dialog, setDialog] = useState<null | "plan" | "edit" | "assign" | "firm">(null);
  const [done, setDone] = useState<{ id: string; label: string } | null>(null);
  const mover = useMover({ stages: e.stages, reasons: e.lostReasons, canSell: e.canSell });
  const target = { id: e.id, name: e.name, stageId: e.stage.id };
  const open = e.stage.type === "OPEN";
  const run = (fn: () => Promise<{ ok: boolean; message?: string }>, ok: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.message ?? "That couldn't be saved.");
      toast.success(ok);
      router.refresh();
    });
  const sell = () =>
    start(async () => {
      const r = await makeSaleFromEnquiryAction(e.id);
      if (!r.ok) return void toast.error(r.message);
      router.push(r.data.href);
    });

  return (
    <div className="flex flex-col gap-4" data-testid="enquiry-panel">
      {/* Top */}
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
          <h2 className="min-w-0 flex-1 font-title text-2xl text-primary">{e.name}</h2>
          <Stars value={e.priority} size="lg" disabled={!e.canEdit || pending} onChange={e.canEdit ? (n) => run(() => setEnquiryPriorityAction(e.id, n), n ? `${n} star${n === 1 ? "" : "s"}` : "Priority cleared") : undefined} />
        </div>
        <p className="text-sm text-muted-foreground">
          {[e.village, e.firm?.shortName, e.leadNo].filter(Boolean).join(" · ")} ·{" "}
          <a href="#history" className="underline">
            History
          </a>
          {!page ? (
            <>
              {" · "}
              <Link href={`/enquiries/${e.id}`} className="inline-flex items-center gap-1 underline">
                Open full page <ExternalLink className="size-3" aria-hidden />
              </Link>
            </>
          ) : null}
        </p>
        <div className="flex flex-wrap gap-1.5 text-xs">
          <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5", e.meta ? "border-blue-200 bg-blue-50 text-blue-800" : "bg-secondary")}>
            {e.meta ? <Megaphone className="size-3" aria-hidden /> : null}
            {e.source}
          </span>
          {e.checkNumber ? <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-900">Check number</span> : null}
          {e.needsFirm ? <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-900">Needs a firm</span> : null}
          {e.sale ? <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">Sold: {e.sale.invoiceNo}</span> : null}
        </div>
      </section>

      {/* Stage chips */}
      <nav aria-label="Stage" className="flex flex-wrap gap-1.5">
        {e.stages.map((s) => {
          const on = s.id === e.stage.id;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              disabled={!e.canEdit || on || mover.pending}
              onClick={() => mover.move(target, s.id)}
              className={cn("inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-sm", on ? cn("font-semibold", stageColor(s.color).pill) : "bg-card hover:bg-secondary", !e.canEdit && !on && "opacity-60")}
            >
              <span className={cn("size-2 rounded-full", stageColor(s.color).dot)} aria-hidden />
              {s.name}
            </button>
          );
        })}
      </nav>
      {e.lost ? <p className="text-sm text-red-700">Lost because: {e.lost.reason}{e.lost.note ? `: ${e.lost.note}` : ""}</p> : null}

      {/* Main buttons */}
      {e.canEdit ? (
        <div className="flex flex-wrap gap-2">
          {open ? (
            <Button type="button" className="h-11" onClick={() => setDialog("plan")}>
              <CalendarPlus aria-hidden /> Plan follow-up
            </Button>
          ) : null}
          {e.canSell && !e.sale && e.stage.type !== "LOST" ? (
            <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={sell}>
              <ShoppingBag aria-hidden /> Make the sale
            </Button>
          ) : null}
          {e.stage.type !== "WON" ? (
            <Button type="button" variant="outline" className="h-11" disabled={mover.pending} onClick={() => mover.markWon(target)}>
              <Trophy aria-hidden /> Mark as won
            </Button>
          ) : null}
          {e.stage.type !== "LOST" ? (
            <Button type="button" variant="outline" className="h-11" onClick={() => mover.markLost(target)}>
              <XCircle aria-hidden /> Mark as lost
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" className="h-11" aria-label="More">
                <MoreHorizontal aria-hidden /> More
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {e.canAssign ? <DropdownMenuItem onSelect={() => setDialog("assign")}>Assign</DropdownMenuItem> : null}
              {e.canTake ? <DropdownMenuItem onSelect={() => run(() => takeEnquiryAction(e.id), "It's yours now")}>Take this enquiry</DropdownMenuItem> : null}
              {e.canAssign && e.firms.length > 1 ? <DropdownMenuItem onSelect={() => setDialog("firm")}>Change firm</DropdownMenuItem> : null}
              <DropdownMenuItem onSelect={() => setDialog("edit")}>Edit details</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : null}

      {/* Contact: the only place with big call buttons */}
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <h3 className="font-semibold">Contact</h3>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <Item k="Mobile" v={e.mobile ?? "—"} />
          <Item k="Village" v={e.village ?? "—"} />
          <Item k="Taluka" v={e.taluka ?? "—"} />
          <Item k="District" v={e.district ?? "—"} />
          {e.customer ? (
            <Item
              k="Customer"
              v={
                <Link className="inline-flex items-center gap-1 underline" href={`/customers/${e.customer.id}`}>
                  <UserCheck className="size-3.5" aria-hidden /> Existing customer
                </Link>
              }
            />
          ) : null}
        </dl>
        {e.mobile ? (
          <div className="grid grid-cols-3 gap-2">
            <Button asChild className="h-12 bg-emerald-600 hover:bg-emerald-700">
              <a href={`tel:${e.mobile}`}>
                <Phone aria-hidden /> Call
              </a>
            </Button>
            <Button asChild variant="outline" className="h-12">
              <a href={whatsappLink(e.mobile)} target="_blank" rel="noopener noreferrer">
                <MessageCircle aria-hidden /> WhatsApp
              </a>
            </Button>
            <Button type="button" variant="outline" className="h-12" onClick={() => navigator.clipboard?.writeText(e.mobile!).then(() => toast.success("Number copied"))}>
              <Copy aria-hidden /> Copy
            </Button>
          </div>
        ) : null}
      </section>

      {/* Planned follow-ups */}
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">Planned follow-ups</h3>
          {e.canEdit && open ? (
            <Button type="button" variant="outline" className="h-10" onClick={() => setDialog("plan")}>
              + Plan
            </Button>
          ) : null}
        </div>
        {e.followUps.length ? (
          <ul className="flex flex-col divide-y">
            {e.followUps.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block font-medium">{f.label}</span>
                  <span className={cn("block", f.overdue ? "font-medium text-red-700" : f.today ? "text-amber-800" : "text-muted-foreground")}>
                    {f.overdue ? "Overdue: " : f.today ? "Today: " : ""}
                    {formatDate(f.date)}
                    {f.time ? ` at ${f.time}` : ""}
                    {f.who ? ` · ${f.who}` : ""}
                  </span>
                  {f.note ? <span className="block text-muted-foreground">{f.note}</span> : null}
                </span>
                {e.canEdit ? (
                  <Button type="button" variant="outline" className="h-10" onClick={() => setDone({ id: f.id, label: f.label })}>
                    Mark done
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing planned.</p>
        )}
        {e.doneFollowUps.length ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Done ({e.doneFollowUps.length})</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {e.doneFollowUps.map((f) => (
                <li key={f.id}>
                  {f.label}, {formatDate(f.date)}: {f.outcome}
                  {f.who ? ` · ${f.who}` : ""}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      {/* Notes */}
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <h3 className="font-semibold">Notes</h3>
        {e.canEdit ? <NoteBox id={e.id} /> : null}
        {e.notesList.length ? (
          <ul className="flex flex-col gap-2">
            {e.notesList.map((n) => (
              <li key={n.id} className="rounded-xl bg-secondary/60 p-3 text-sm">
                <p className="whitespace-pre-wrap">{n.text}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {n.by} · {when(n.at)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No notes yet.</p>
        )}
        {e.notes ? <p className="whitespace-pre-wrap text-sm text-muted-foreground">From the enquiry: {e.notes}</p> : null}
      </section>

      {/* Details */}
      <section className="rounded-2xl border bg-card p-4">
        <h3 className="mb-2 font-semibold">Enquiry details</h3>
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
          <Item k="Enquiry date" v={formatDate(e.createdAt)} />
          <Item k="Source" v={e.source} />
          {e.meta ? <Item k="Meta ad" v={[e.meta.formName, e.meta.campaign, e.meta.ad].filter(Boolean).join(" · ") || "—"} /> : null}
          <Item k="Interested in" v={[...e.products.map((p) => p.name), e.interestedText].filter(Boolean).join(", ") || "—"} />
          <Item k="Assigned to" v={e.assignedName ?? "Nobody yet"} />
          <Item k="Firm" v={e.firm?.shortName ?? "—"} />
          {e.sale ? <Item k="Bill" v={<Link className="underline" href={`/sales/${e.sale.id}`}>{e.sale.invoiceNo}</Link>} /> : null}
        </dl>
      </section>

      {/* History */}
      <section id="history" className="scroll-mt-4 rounded-2xl border bg-card p-4">
        <h3 className="mb-2 font-semibold">History</h3>
        <ol className="flex flex-col gap-3">
          {e.history.map((h) => (
            <li key={h.id} className="border-l-2 pl-3 text-sm">
              <p>{h.message}</p>
              <p className="text-xs text-muted-foreground">
                {when(h.at)}
                {h.by ? ` · ${h.by}` : ""}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {mover.dialog}
      {dialog === "plan" ? <PlanFollowUpDialog enquiry={e} today={today} team={e.team} canAssign={e.canAssign} assignedTo={e.assignedTo} open onOpenChange={(o) => !o && setDialog(null)} /> : null}
      {done ? (
        <DoneFollowUpDialog
          key={done.id}
          followUp={done}
          open
          onOpenChange={(o) => !o && setDone(null)}
          onPlanNext={() => {
            setDone(null);
            setDialog("plan");
          }}
        />
      ) : null}
      {dialog === "edit" ? <EditDialog e={e} onClose={() => setDialog(null)} /> : null}
      {dialog === "assign" ? (
        <PickDialog
          title="Assign to"
          options={[{ id: "", name: "Nobody yet" }, ...e.team.map((t) => ({ id: t.teamMemberId, name: t.name }))]}
          value={e.assignedTo ?? ""}
          onClose={() => setDialog(null)}
          onPick={(v) => run(() => assignEnquiryAction(e.id, v || null), v ? "Assigned" : "Unassigned")}
        />
      ) : null}
      {dialog === "firm" ? (
        <PickDialog
          title="Move to another firm"
          description="The enquiry keeps its number. Its salesperson stays only if they sell for the new firm."
          options={e.firms.map((f) => ({ id: f.id, name: f.shortName }))}
          value={e.firm?.id ?? ""}
          onClose={() => setDialog(null)}
          onPick={(v) => run(() => changeEnquiryFirmAction(e.id, v), "Moved")}
        />
      ) : null}
    </div>
  );
}

function Item({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="break-words">{v}</dd>
    </div>
  );
}

function PickDialog({ title, description, options, value, onPick, onClose }: { title: string; description?: string; options: { id: string; name: string }[]; value: string; onPick: (v: string) => void; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-2">
          {options.map((o) => (
            <Button
              key={o.id || "none"}
              type="button"
              variant={o.id === value ? "default" : "outline"}
              className="h-12 justify-start text-base"
              onClick={() => {
                if (o.id !== value) onPick(o.id);
                onClose();
              }}
            >
              {o.name}
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NoteBox({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [key, setKey] = useState(newRequestKey);
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row"
      onSubmit={(ev) => {
        ev.preventDefault();
        if (!note.trim()) return;
        start(async () => {
          const r = await addEnquiryNoteAction(id, note, key);
          if (!r.ok) return void toast.error(r.message);
          setNote("");
          setKey(newRequestKey());
          router.refresh();
        });
      }}
    >
      <Input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Add a note" className="h-11" aria-label="Add a note" maxLength={1000} />
      <Button type="submit" variant="outline" className="h-11" disabled={pending || !note.trim()}>
        Add note
      </Button>
    </form>
  );
}

function EditDialog({ e, onClose }: { e: EnquiryDetail; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [products, setProducts] = useState(e.products.map((p) => p.id));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit details</DialogTitle>
          <DialogDescription>{e.leadNo}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          action={(fd) => {
            const t = (k: string) => String(fd.get(k) ?? "").trim() || null;
            start(async () => {
              const r = await updateEnquiryAction(e.id, { name: t("name") ?? "", mobile: t("mobile") ?? "", village: t("village"), taluka: t("taluka"), district: t("district"), productIds: products, interestedText: t("interestedText"), notes: t("notes") });
              if (!r.ok) return void toast.error(r.message);
              toast.success("Saved");
              onClose();
              router.refresh();
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <L label="Name" name="name" d={e.name} />
            <L label="Mobile" name="mobile" d={e.mobile ?? ""} inputMode="tel" />
            <L label="Village" name="village" d={e.village ?? ""} />
            <L label="Taluka" name="taluka" d={e.taluka ?? ""} />
            <L label="District" name="district" d={e.district ?? ""} />
            <L label="Interested in (your words)" name="interestedText" d={e.interestedText ?? ""} />
          </div>
          <div className="flex flex-wrap gap-2">
            {e.allProducts.map((p) => {
              const on = products.includes(p.id);
              return (
                <button key={p.id} type="button" aria-pressed={on} onClick={() => setProducts((x) => (on ? x.filter((i) => i !== p.id) : [...x, p.id]))} className={cn("min-h-11 rounded-full border px-3 text-sm", on ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
                  {p.name}
                </button>
              );
            })}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="e-notes">Notes from the enquiry</Label>
            <Textarea id="e-notes" name="notes" defaultValue={e.notes ?? ""} rows={3} />
          </div>
          <Button type="submit" size="lg" className="h-12 text-base" disabled={pending}>
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function L({ label, name, d, ...rest }: { label: string; name: string; d: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`e-${name}`}>{label}</Label>
      <Input id={`e-${name}`} name={name} defaultValue={d} className="h-11" {...rest} />
    </div>
  );
}
