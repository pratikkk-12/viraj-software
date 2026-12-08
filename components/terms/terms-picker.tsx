"use client";

import { ListOrdered, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { FormSection } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_TERMS_LINE, MAX_TERMS_LINES } from "@/lib/terms";

export interface TermsOption {
  id: string;
  name: string;
  lines: string[];
  isDefault: boolean;
}

/** What goes to the server: another set, and this bill's own lines only after "Edit for this bill". */
export interface TermsValue {
  setId: string | null;
  lines: string[] | null;
}

export const initialTerms = (sets: TermsOption[]): TermsValue => ({
  setId: sets.find((s) => s.isDefault)?.id ?? sets[0]?.id ?? null,
  lines: null,
});

/**
 * The Terms section of a new bill: the firm's default terms, "Change" to pick another set, and
 * "Edit for this bill" (only with permission; the server checks again) to add, remove or change
 * lines for this bill only. The lines are copied onto the bill when it is saved.
 */
export function TermsPicker({
  sets,
  canEdit,
  value,
  onChange,
  disabled,
}: {
  sets: TermsOption[];
  canEdit: boolean;
  value: TermsValue;
  onChange: (v: TermsValue) => void;
  disabled?: boolean;
}) {
  const [choosing, setChoosing] = useState(false);
  if (!sets.length) return null;
  const set = sets.find((s) => s.id === value.setId) ?? null;
  const lines = value.lines ?? set?.lines ?? [];
  const editing = value.lines != null;
  const setLine = (i: number, text: string) =>
    onChange({ ...value, lines: lines.map((l, n) => (n === i ? text : l)) });
  return (
    <FormSection
      title="Terms"
      description="Printed on the bill under the totals. Later changes to the terms never change a saved bill."
      icon={<ListOrdered className="size-5" />}
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm">
          <span className="font-semibold">{set?.name ?? "Terms"}</span>
          {set?.isDefault ? (
            <span className="text-muted-foreground"> (default)</span>
          ) : null}
          {editing ? (
            <span className="text-amber-700"> · changed for this bill</span>
          ) : null}
        </p>
        {editing ? (
          <ol className="flex flex-col gap-2">
            {lines.map((l, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-2.5 w-6 shrink-0 text-right text-sm text-muted-foreground">
                  {i + 1}.
                </span>
                <Textarea
                  value={l}
                  maxLength={MAX_TERMS_LINE}
                  rows={2}
                  disabled={disabled}
                  aria-label={`Line ${i + 1}`}
                  onChange={(e) => setLine(i, e.target.value)}
                  className="min-w-0 text-base"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 shrink-0"
                  disabled={disabled || lines.length <= 1}
                  aria-label={`Remove line ${i + 1}`}
                  onClick={() =>
                    onChange({
                      ...value,
                      lines: lines.filter((_, n) => n !== i),
                    })
                  }
                >
                  <Trash2 aria-hidden />
                </Button>
              </li>
            ))}
          </ol>
        ) : (
          <ol className="list-decimal space-y-1 rounded-xl border bg-secondary/40 py-3 pr-3 pl-8 text-sm">
            {lines.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ol>
        )}
        <div className="flex flex-wrap gap-2">
          {sets.length > 1 ? (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={disabled}
              onClick={() => setChoosing((c) => !c)}
            >
              Change
            </Button>
          ) : null}
          {canEdit && !editing ? (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={disabled}
              onClick={() =>
                onChange({ ...value, lines: [...(set?.lines ?? [])] })
              }
            >
              <Pencil aria-hidden /> Edit for this bill
            </Button>
          ) : null}
          {editing ? (
            <>
              <Button
                type="button"
                variant="outline"
                className="h-11"
                disabled={disabled || lines.length >= MAX_TERMS_LINES}
                onClick={() => onChange({ ...value, lines: [...lines, ""] })}
              >
                <Plus aria-hidden /> Add a line
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-11"
                disabled={disabled}
                onClick={() => onChange({ ...value, lines: null })}
              >
                <RotateCcw aria-hidden /> Use {set?.name ?? "the terms"} as they
                are
              </Button>
            </>
          ) : null}
        </div>
        {choosing ? (
          <div
            role="radiogroup"
            aria-label="Choose terms"
            className="flex flex-col gap-2"
          >
            {sets.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={s.id === value.setId}
                disabled={disabled}
                onClick={() => {
                  onChange({ setId: s.id, lines: null });
                  setChoosing(false);
                }}
                className={`min-h-11 rounded-xl border p-3 text-left ${s.id === value.setId ? "border-primary bg-primary/5" : "bg-card hover:border-primary"}`}
              >
                <span className="font-semibold">{s.name}</span>
                {s.isDefault ? (
                  <span className="text-muted-foreground"> (default)</span>
                ) : null}
                <span className="block text-sm text-muted-foreground">
                  {s.lines.length} line{s.lines.length === 1 ? "" : "s"}:{" "}
                  {s.lines[0]}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </FormSection>
  );
}
