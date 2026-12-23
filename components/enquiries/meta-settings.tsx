"use client";

import { Copy, KeyRound, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  catchUpMetaAction,
  makeLeadKeyAction,
  retryMetaLeadAction,
  saveMetaFormAction,
  setLeadKeyActiveAction,
} from "@/lib/actions/meta-leads";
import { MAPPING_TARGETS } from "@/lib/enquiries";
import type { MetaSettings } from "@/lib/meta-data";
import { cn } from "@/lib/utils";

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "never";

export function MetaSettingsPanel({
  s,
  inboundUrl,
}: {
  s: MetaSettings;
  inboundUrl: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = <T,>(
    fn: () => Promise<{ ok: true; data: T } | { ok: false; message: string }>,
    done: (d: T) => string,
  ) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.message);
      toast.success(done(r.data));
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <h2 className="text-lg font-semibold">Meta ad leads</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Status</dt>
            <dd
              className={cn(
                "font-semibold",
                s.connected ? "text-emerald-700" : "text-amber-800",
              )}
            >
              {s.connected ? "Connected" : "Not connected"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last lead</dt>
            <dd>{when(s.lastLeadAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Leads this week</dt>
            <dd className="tabular-nums">{s.leadsThisWeek}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Waiting</dt>
            <dd className="tabular-nums">{s.waiting.length}</dd>
          </div>
        </dl>
        {!s.connected ? (
          <p className="text-sm text-muted-foreground">
            Meta isn&apos;t connected yet (see the setup guide). Until then, use
            Enquiries &gt; Import from Meta, or a connector key below.
          </p>
        ) : null}
        <Button
          type="button"
          variant="outline"
          className="h-11 self-start"
          disabled={pending || !s.connected}
          onClick={() =>
            run(
              () => catchUpMetaAction(),
              (d) =>
                `Caught up: ${d.added} missing lead(s) added${d.waitingDone ? `, ${d.waitingDone} waiting lead(s) done` : ""}`,
            )
          }
        >
          <RefreshCw aria-hidden /> Catch up now
        </Button>
        {s.waiting.length ? (
          <ul className="flex flex-col divide-y rounded-xl border text-sm">
            {s.waiting.map((w) => (
              <li
                key={w.id}
                className="flex flex-wrap items-center gap-2 px-3 py-2"
              >
                <span className="min-w-0 flex-1 basis-48">
                  <span className="block font-mono text-xs">{w.id}</span>
                  <span className="block text-muted-foreground">
                    {when(w.receivedAt)} · {w.attempts} tr
                    {w.attempts === 1 ? "y" : "ies"}
                    {w.error ? ` · ${w.error}` : ""}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  disabled={pending || !s.connected}
                  onClick={() =>
                    run(
                      () => retryMetaLeadAction(w.id),
                      () => "Done",
                    )
                  }
                >
                  Try again
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
        <h2 className="text-lg font-semibold">Forms</h2>
        <p className="text-sm text-muted-foreground">
          Every lead form seen so far. Choose the firm its leads go to, and
          where each question&apos;s answer goes. Unmapped answers go into the
          notes.
        </p>
        {s.forms.length ? (
          s.forms.map((f) => <FormRow key={f.formId} f={f} firms={s.firms} />)
        ) : (
          <p className="text-sm text-muted-foreground">
            No forms yet. They appear here with the first lead from each form.
          </p>
        )}
      </section>

      <Keys keys={s.keys} inboundUrl={inboundUrl} />
    </div>
  );
}

function FormRow({
  f,
  firms,
}: {
  f: MetaSettings["forms"][number];
  firms: MetaSettings["firms"];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [firmId, setFirmId] = useState(f.firmId ?? "");
  const [turn, setTurn] = useState(f.turnByTurn);
  const [map, setMap] = useState<Record<string, string>>(
    Object.fromEntries(f.questions.map((q) => [q.key, q.to])),
  );
  const save = () =>
    start(async () => {
      const r = await saveMetaFormAction(f.formId, {
        firmId: firmId || null,
        turnByTurn: turn,
        mapping: map,
      });
      if (!r.ok) return void toast.error(r.message);
      toast.success(`Saved: ${f.name}`);
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 basis-48 font-medium">{f.name}</span>
        <span className="text-xs text-muted-foreground">
          {f.fromMeta ? `Meta form ${f.formId}` : "From a connector or file"} ·
          last lead {when(f.lastLeadAt)}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          Firm
          <select
            className="h-11 rounded-md border bg-card px-2"
            value={firmId}
            onChange={(e) => setFirmId(e.target.value)}
          >
            <option value="">Not chosen (Main Branch, “Needs a firm”)</option>
            {firms.map((x) => (
              <option key={x.id} value={x.id}>
                {x.shortName}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-3 self-end text-sm">
          <Switch
            checked={turn}
            onCheckedChange={setTurn}
            disabled={!firmId}
            aria-label="Turn by turn"
          />
          Hand out turn by turn to the firm&apos;s salespeople
        </label>
      </div>
      {f.questions.length ? (
        <ul className="flex flex-col gap-2">
          {f.questions.map((q) => (
            <li
              key={q.key}
              className="flex flex-col gap-1 sm:flex-row sm:items-center"
            >
              <span className="min-w-0 flex-1 text-sm">{q.question}</span>
              <select
                aria-label={`Where “${q.question}” goes`}
                className="h-11 rounded-md border bg-card px-2 sm:w-48"
                value={map[q.key] ?? "notes"}
                onChange={(e) =>
                  setMap((m) => ({ ...m, [q.key]: e.target.value }))
                }
              >
                {Object.entries(MAPPING_TARGETS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      ) : null}
      <Button
        type="button"
        className="h-11 self-start"
        disabled={pending}
        onClick={save}
      >
        Save form
      </Button>
    </div>
  );
}

function Keys({
  keys,
  inboundUrl,
}: {
  keys: MetaSettings["keys"];
  inboundUrl: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [shown, setShown] = useState<{ name: string; key: string } | null>(
    null,
  );
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
      <h2 className="text-lg font-semibold">Lead sources (connector tools)</h2>
      <p className="text-sm text-muted-foreground">
        For Pabbly, Make or Zapier: send each lead as JSON to{" "}
        <code className="break-all rounded bg-secondary px-1">
          {inboundUrl}
        </code>{" "}
        with the key in the{" "}
        <code className="rounded bg-secondary px-1">X-Lead-Key</code> header.
      </p>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget;
          const name = String(new FormData(f).get("name") ?? "").trim();
          start(async () => {
            const r = await makeLeadKeyAction(name);
            if (!r.ok) return void toast.error(r.message);
            setShown({ name, key: r.data.key });
            f.reset();
            router.refresh();
          });
        }}
      >
        <Input
          name="name"
          placeholder="Name, e.g. Pabbly"
          className="h-11"
          aria-label="Name of the key"
        />
        <Button type="submit" className="h-11" disabled={pending}>
          <KeyRound aria-hidden /> Make a key
        </Button>
      </form>
      {shown ? (
        <div
          className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm"
          role="status"
        >
          <p className="mb-2 font-medium">
            Key for {shown.name}. Copy it now: it won&apos;t be shown again.
          </p>
          <div className="flex gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-white px-2 py-2">
              {shown.key}
            </code>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() =>
                navigator.clipboard
                  ?.writeText(shown.key)
                  .then(() => toast.success("Copied"))
              }
            >
              <Copy aria-hidden /> Copy
            </Button>
          </div>
        </div>
      ) : null}
      {keys.length ? (
        <ul className="flex flex-col divide-y rounded-xl border text-sm">
          {keys.map((k) => (
            <li
              key={k.id}
              className="flex flex-wrap items-center gap-2 px-3 py-2"
            >
              <span className="min-w-0 flex-1 basis-48">
                <span className="block font-medium">{k.name}</span>
                <span className="block text-muted-foreground">
                  {k.hint}… · last used {when(k.lastUsedAt)}
                </span>
              </span>
              <label className="flex items-center gap-2">
                <Switch
                  checked={k.isActive}
                  disabled={pending}
                  onCheckedChange={(on) =>
                    start(async () => {
                      const r = await setLeadKeyActiveAction(k.id, on);
                      if (!r.ok) toast.error(r.message);
                      router.refresh();
                    })
                  }
                  aria-label={`${k.name} on`}
                />
                {k.isActive ? "On" : "Off"}
              </label>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
