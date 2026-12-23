"use client";

import { ArrowRightLeft, CalendarClock, Megaphone, Phone, ShoppingBag, UserCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addEnquiryNoteAction, assignEnquiryAction, logCallAction, makeSaleFromEnquiryAction, setFollowUpAction, takeEnquiryAction, updateEnquiryAction } from "@/lib/actions/enquiries";
import { stageColor } from "@/lib/crm/stages";
import { CALL_OUTCOMES, FOLLOW_UP_CHOICES, followUpDate, type CallOutcome } from "@/lib/enquiries";
import type { EnquiryDetail } from "@/lib/enquiries-data";
import { formatDate } from "@/lib/format";
import { newRequestKey } from "@/lib/request-key-client";
import { cn } from "@/lib/utils";
import { MoveDialog } from "./move-dialog";

type Res = { ok: true } | { ok: false; message: string };

export function EnquiryDetailView({ e, today }: { e: EnquiryDetail; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [moving, setMoving] = useState(false);
  const [editing, setEditing] = useState(false);
  const run = (fn: () => Promise<Res>, done: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.message);
      toast.success(done);
      router.refresh();
    });
  const sell = () =>
    start(async () => {
      const r = await makeSaleFromEnquiryAction(e.id);
      if (!r.ok) return void toast.error(r.message);
      router.push(r.data.href);
    });
  const open = e.stage.type === "OPEN";

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="flex min-w-0 flex-col gap-5">
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium", stageColor(e.stage.color).pill)}>{e.stage.name}</span>
            <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1", e.meta ? "border-blue-200 bg-blue-50 text-blue-800" : "bg-secondary")}>
              {e.meta ? <Megaphone className="size-3.5" aria-hidden /> : null}
              {e.source}
            </span>
            {e.customer ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-800">
                <UserCheck className="size-3.5" aria-hidden /> Existing customer
              </span>
            ) : null}
            {e.checkNumber ? <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-900">Check number</span> : null}
            {e.needsFirm ? <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-900">Needs a firm</span> : null}
            <span className="text-muted-foreground">{e.firm?.shortName}</span>
          </div>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <Item k="Mobile" v={e.mobile ? <a className="font-medium underline" href={`tel:${e.mobile}`}>{e.mobile}</a> : "—"} />
            <Item k="Village" v={[e.village, e.taluka, e.district].filter(Boolean).join(", ") || "—"} />
            <Item k="Interested in" v={[...e.products.map((p) => p.name), e.interestedText].filter(Boolean).join(", ") || "—"} />
            <Item k="Assigned to" v={e.assignedName ?? "Nobody yet"} />
            <Item k="Next follow-up" v={e.nextFollowUp ? <span className={cn(e.overdue && "font-semibold text-red-700")}>{e.overdue ? "Overdue: " : ""}{formatDate(e.nextFollowUp)}</span> : "—"} />
            <Item k="Added" v={formatDate(e.createdAt)} />
            {e.customer ? <Item k="Customer" v={<Link className="underline" href={`/customers/${e.customer.id}`}>{e.customer.name}</Link>} /> : null}
            {e.sale ? <Item k="Bill" v={<Link className="underline" href={`/sales/${e.sale.id}`}>{e.sale.invoiceNo}</Link>} /> : null}
            {e.lost ? <Item k="Lost because" v={`${e.lost.reason}${e.lost.note ? `: ${e.lost.note}` : ""}`} /> : null}
            {e.meta ? <Item k="Meta ad" v={[e.meta.formName, e.meta.campaign, e.meta.ad].filter(Boolean).join(" · ") || "—"} /> : null}
          </dl>
          {e.notes ? <p className="whitespace-pre-wrap rounded-xl bg-secondary/60 p-3 text-sm">{e.notes}</p> : null}
          <div className="flex flex-wrap gap-2">
            {e.mobile ? (
              <Button asChild size="lg" className="h-12 bg-emerald-600 text-base hover:bg-emerald-700">
                <a href={`tel:${e.mobile}`}>
                  <Phone aria-hidden /> Call
                </a>
              </Button>
            ) : null}
            {e.canEdit ? (
              <Button type="button" variant="outline" size="lg" className="h-12 text-base" onClick={() => setMoving(true)}>
                <ArrowRightLeft aria-hidden /> Move to…
              </Button>
            ) : null}
            {e.stage.type === "WON" && !e.sale && e.canSell && e.canEdit ? (
              <Button type="button" size="lg" className="h-12 text-base" disabled={pending} onClick={sell}>
                <ShoppingBag aria-hidden /> Make the sale
              </Button>
            ) : null}
            {e.canEdit ? (
              <Button type="button" variant="ghost" size="lg" className="h-12 text-base" onClick={() => setEditing((x) => !x)}>
                {editing ? "Close editing" : "Edit details"}
              </Button>
            ) : null}
          </div>
          {editing ? <EditForm e={e} onDone={() => { setEditing(false); router.refresh(); }} /> : null}
        </section>

        {e.canEdit && open ? <CallBox e={e} today={today} /> : null}

        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <h2 className="font-semibold">History</h2>
          {e.canEdit ? <NoteBox id={e.id} /> : null}
          <ol className="flex flex-col gap-3">
            {e.history.map((h) => (
              <li key={h.id} className="border-l-2 pl-3 text-sm">
                <p>{h.message}</p>
                <p className="text-xs text-muted-foreground">
                  {new Date(h.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
                  {h.by ? ` · ${h.by}` : ""}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <aside className="flex flex-col gap-5">
        {e.canEdit && open ? (
          <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
            <h2 className="flex items-center gap-2 font-semibold">
              <CalendarClock className="size-4" aria-hidden /> Next follow-up
            </h2>
            <div className="grid grid-cols-3 gap-2">
              {FOLLOW_UP_CHOICES.map((c) => (
                <Button key={c.key} type="button" variant="outline" className="h-11" disabled={pending} onClick={() => run(() => setFollowUpAction(e.id, followUpDate(c.key, today)), `Follow-up: ${c.label}`)}>
                  {c.label}
                </Button>
              ))}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(ev) => {
                ev.preventDefault();
                const d = String(new FormData(ev.currentTarget).get("d") ?? "");
                if (d) run(() => setFollowUpAction(e.id, d), "Follow-up set");
              }}
            >
              <Input type="date" name="d" min={today} className="h-11" aria-label="Pick a date" />
              <Button type="submit" variant="outline" className="h-11" disabled={pending}>Set</Button>
            </form>
            {e.nextFollowUp ? (
              <Button type="button" variant="ghost" className="h-11" disabled={pending} onClick={() => run(() => setFollowUpAction(e.id, null), "Follow-up cleared")}>
                Clear follow-up
              </Button>
            ) : null}
          </section>
        ) : null}
        {e.canAssign ? (
          <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
            <Label htmlFor="assign" className="font-semibold">Assigned to</Label>
            <select
              id="assign"
              className="h-11 rounded-md border bg-card px-2"
              value={e.assignedTo ?? ""}
              disabled={pending}
              onChange={(ev) => run(() => assignEnquiryAction(e.id, ev.target.value || null), ev.target.value ? "Assigned" : "Unassigned")}
            >
              <option value="">Nobody yet</option>
              {e.team.map((t) => (
                <option key={t.teamMemberId} value={t.teamMemberId}>{t.name}</option>
              ))}
            </select>
          </section>
        ) : e.canTake ? (
          <Button type="button" size="lg" className="h-12 text-base" disabled={pending} onClick={() => run(() => takeEnquiryAction(e.id), "It's yours now")}>
            Take this enquiry
          </Button>
        ) : null}
      </aside>

      {moving ? <MoveDialog enquiry={{ id: e.id, name: e.name, stageId: e.stage.id }} stages={e.stages} reasons={e.lostReasons} open canSell={e.canSell} onOpenChange={(o) => !o && setMoving(false)} /> : null}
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

/** After a call: how it went, a note, and when to call next. */
function CallBox({ e, today }: { e: EnquiryDetail; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [next, setNext] = useState<string>("tomorrow");
  const [picked, setPicked] = useState("");
  const [note, setNote] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const save = () =>
    start(async () => {
      if (!outcome) return;
      const day = next === "pick" ? picked || null : next === "none" ? null : followUpDate(next, today);
      const r = await logCallAction(e.id, { outcome, note: note.trim() || null, nextFollowUp: day }, key);
      if (!r.ok) return void toast.error(r.message);
      toast.success("Call saved");
      setOutcome(null);
      setNote("");
      setKey(newRequestKey());
      router.refresh();
    });
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <h2 className="font-semibold">After the call</h2>
      <div className="grid grid-cols-3 gap-2">
        {CALL_OUTCOMES.map((o) => (
          <button key={o} type="button" aria-pressed={outcome === o} onClick={() => setOutcome(o)} className={cn("min-h-12 rounded-xl border px-2 text-sm font-medium", outcome === o ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
            {o}
          </button>
        ))}
      </div>
      {outcome ? (
        <>
          <Textarea value={note} onChange={(ev) => setNote(ev.target.value)} rows={2} placeholder="What did they say? (optional)" aria-label="Call note" />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Next follow-up</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[...FOLLOW_UP_CHOICES.map((c) => [c.key, c.label] as const), ["pick", "Pick a date"] as const].map(([k, label]) => (
                <button key={k} type="button" aria-pressed={next === k} onClick={() => setNext(k)} className={cn("min-h-11 rounded-xl border px-2 text-sm", next === k ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
                  {label}
                </button>
              ))}
            </div>
            {next === "pick" ? <Input type="date" min={today} value={picked} onChange={(ev) => setPicked(ev.target.value)} className="h-11" aria-label="Pick a date" /> : null}
          </fieldset>
          <Button type="button" size="lg" className="h-12 text-base" disabled={pending || (next === "pick" && !picked)} onClick={save}>
            {pending ? "Saving…" : "Save call"}
          </Button>
        </>
      ) : null}
    </section>
  );
}

function NoteBox({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row"
      onSubmit={(ev) => {
        ev.preventDefault();
        if (!note.trim()) return;
        start(async () => {
          const r = await addEnquiryNoteAction(id, note);
          if (!r.ok) return void toast.error(r.message);
          setNote("");
          router.refresh();
        });
      }}
    >
      <Input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Add a note" className="h-11" aria-label="Add a note" />
      <Button type="submit" variant="outline" className="h-11" disabled={pending || !note.trim()}>Add note</Button>
    </form>
  );
}

function EditForm({ e, onDone }: { e: EnquiryDetail; onDone: () => void }) {
  const [pending, start] = useTransition();
  const [products, setProducts] = useState(e.products.map((p) => p.id));
  return (
    <form
      className="flex flex-col gap-3 border-t pt-3"
      action={(fd) => {
        const t = (k: string) => String(fd.get(k) ?? "").trim() || null;
        start(async () => {
          const r = await updateEnquiryAction(e.id, { name: t("name") ?? "", mobile: t("mobile") ?? "", village: t("village"), taluka: t("taluka"), district: t("district"), productIds: products, interestedText: t("interestedText"), notes: t("notes") });
          if (!r.ok) return void toast.error(r.message);
          toast.success("Saved");
          onDone();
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
        <Label htmlFor="notes">Notes</Label>
        <Textarea id="notes" name="notes" defaultValue={e.notes ?? ""} rows={3} />
      </div>
      <Button type="submit" size="lg" className="h-12 text-base" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>
    </form>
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
