"use client";

import { Loader2, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { saveTermsAction, setDefaultTermsAction } from "@/lib/actions/terms";
import {
  MAX_TERMS_LINE,
  MAX_TERMS_LINES,
  TERMS_DOC_TYPES,
  type TermsDocType,
} from "@/lib/terms";

interface SetRow {
  id: string;
  name: string;
  lines: string[];
  isDefault: boolean;
  isActive: boolean;
}
interface FirmRow {
  id: string;
  shortName: string;
  legalName: string;
  docs: { docType: TermsDocType; sets: SetRow[] }[];
}
type Editing = {
  firmId: string;
  docType: TermsDocType;
  id: string | null;
  name: string;
  lines: string[];
  isDefault: boolean;
  isActive: boolean;
};

/** How the terms print on the PDF: a numbered "Terms & conditions" list under the totals. */
function PdfPreview({ lines, firm }: { lines: string[]; firm: string }) {
  return (
    <div
      className="rounded-lg border bg-white p-4 text-slate-800 shadow-sm"
      aria-label="Preview as printed"
    >
      <p className="mb-1 text-[10px] font-semibold tracking-wider text-[#0B1F3A] uppercase">
        Terms &amp; conditions
      </p>
      <ol className="space-y-0.5 text-[11px] leading-snug">
        {lines
          .filter((l) => l.trim())
          .map((l, i) => (
            <li key={i} className="flex gap-1.5">
              <span className="w-4 shrink-0">{i + 1}.</span>
              <span className="min-w-0 break-words">{l}</span>
            </li>
          ))}
      </ol>
      <div className="mt-6 flex justify-between text-[10px] text-slate-500">
        <span className="border-t pt-1">Customer&apos;s signature</span>
        <span className="border-t pt-1">For {firm}</span>
      </div>
    </div>
  );
}

export function TermsSettings({ firms }: { firms: FirmRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [firmId, setFirmId] = useState(firms[0]?.id ?? "");
  const firm = firms.find((f) => f.id === firmId) ?? firms[0];

  const save = () =>
    start(async () => {
      if (!editing) return;
      setError(null);
      const r = await saveTermsAction(editing.id, {
        firmId: editing.firmId,
        docType: editing.docType,
        name: editing.name,
        lines: editing.lines,
        isDefault: editing.isDefault,
        isActive: editing.isActive,
      });
      if (!r.ok) return setError(r.message);
      toast.success("Terms saved. Bills already saved keep their own terms.");
      setEditing(null);
      router.refresh();
    });
  const makeDefault = (id: string) =>
    start(async () => {
      const r = await setDefaultTermsAction(id);
      if (!r.ok) {
        toast.error(r.message);
        return;
      }
      toast.success("Default changed. New bills get these terms.");
      router.refresh();
    });

  if (!firm) return null;
  return (
    <div className="flex flex-col gap-4">
      {firms.length > 1 ? (
        <label className="flex flex-col gap-1 text-sm font-medium sm:max-w-xs">
          Firm
          <select
            value={firm.id}
            onChange={(e) => (setFirmId(e.target.value), setEditing(null))}
            className="h-11 rounded-xl border bg-card px-3 text-base"
          >
            {firms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.shortName}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {firm.docs.map((d) => (
        <section
          key={d.docType}
          className="flex flex-col gap-3 rounded-2xl border bg-card p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">
              {TERMS_DOC_TYPES[d.docType]}
            </h2>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={pending}
              onClick={() => (
                setError(null),
                setEditing({
                  firmId: firm.id,
                  docType: d.docType,
                  id: null,
                  name: "",
                  lines: [""],
                  isDefault: !d.sets.some((x) => x.isDefault),
                  isActive: true,
                })
              )}
            >
              <Plus aria-hidden /> Add terms
            </Button>
          </div>
          {!d.sets.length ? (
            <p className="text-sm text-muted-foreground">
              No terms yet. {TERMS_DOC_TYPES[d.docType]}s print without terms
              until you add some.
            </p>
          ) : null}
          <ul className="grid gap-3 md:grid-cols-2">
            {d.sets.map((t) => (
              <li
                key={t.id}
                className="flex flex-col gap-2 rounded-xl border p-3"
              >
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {t.name}
                  {t.isDefault ? (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                      Default
                    </span>
                  ) : null}
                  {!t.isActive ? (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                      Switched off
                    </span>
                  ) : null}
                </p>
                <PdfPreview lines={t.lines} firm={firm.legalName} />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    disabled={pending}
                    onClick={() => (
                      setError(null),
                      setEditing({
                        firmId: firm.id,
                        docType: d.docType,
                        id: t.id,
                        name: t.name,
                        lines: [...t.lines],
                        isDefault: t.isDefault,
                        isActive: t.isActive,
                      })
                    )}
                  >
                    <Pencil aria-hidden /> Change
                  </Button>
                  {!t.isDefault && t.isActive ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11"
                      disabled={pending}
                      onClick={() => makeDefault(t.id)}
                    >
                      <Star aria-hidden /> Set as default
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>

          {editing &&
          editing.firmId === firm.id &&
          editing.docType === d.docType ? (
            <div className="grid gap-4 rounded-xl border bg-secondary/40 p-3 lg:grid-cols-2">
              <div className="flex flex-col gap-3">
                <Field
                  label="Name"
                  required
                  helper="Example: Standard, Subsidy sale"
                >
                  {(p) => (
                    <Input
                      {...p}
                      value={editing.name}
                      maxLength={60}
                      onChange={(e) =>
                        setEditing({ ...editing, name: e.target.value })
                      }
                    />
                  )}
                </Field>
                <ol className="flex flex-col gap-2">
                  {editing.lines.map((l, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-2.5 w-6 shrink-0 text-right text-sm text-muted-foreground">
                        {i + 1}.
                      </span>
                      <Textarea
                        value={l}
                        rows={2}
                        maxLength={MAX_TERMS_LINE}
                        aria-label={`Line ${i + 1}`}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            lines: editing.lines.map((x, n) =>
                              n === i ? e.target.value : x,
                            ),
                          })
                        }
                        className="min-w-0 text-base"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-11 shrink-0"
                        aria-label={`Remove line ${i + 1}`}
                        disabled={editing.lines.length <= 1}
                        onClick={() =>
                          setEditing({
                            ...editing,
                            lines: editing.lines.filter((_, n) => n !== i),
                          })
                        }
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ol>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 self-start"
                  disabled={editing.lines.length >= MAX_TERMS_LINES}
                  onClick={() =>
                    setEditing({ ...editing, lines: [...editing.lines, ""] })
                  }
                >
                  <Plus aria-hidden /> Add a line
                </Button>
                <p className="text-xs text-muted-foreground">
                  Up to {MAX_TERMS_LINES} lines of {MAX_TERMS_LINE} characters
                  each.
                </p>
                <label className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    className="size-5"
                    checked={editing.isDefault}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        isDefault: e.target.checked,
                        isActive: e.target.checked ? true : editing.isActive,
                      })
                    }
                  />
                  Default for {firm.shortName}&apos;s{" "}
                  {TERMS_DOC_TYPES[d.docType].toLowerCase()}s
                </label>
                {editing.id ? (
                  <label className="flex min-h-11 items-center gap-3">
                    <input
                      type="checkbox"
                      className="size-5"
                      checked={editing.isActive}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          isActive: e.target.checked,
                          isDefault: e.target.checked
                            ? editing.isDefault
                            : false,
                        })
                      }
                    />
                    On (can be picked on new bills)
                  </label>
                ) : null}
                {error ? (
                  <p className="font-medium text-destructive" role="alert">
                    {error}
                  </p>
                ) : null}
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="lg"
                    disabled={pending}
                    onClick={save}
                  >
                    {pending ? (
                      <Loader2 className="animate-spin" aria-hidden />
                    ) : null}
                    {pending ? "Saving…" : "Save terms"}
                  </Button>
                  <Button
                    type="button"
                    size="lg"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => setEditing(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Preview as printed</p>
                <PdfPreview lines={editing.lines} firm={firm.legalName} />
              </div>
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}
