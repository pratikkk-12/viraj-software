"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import {
  addStageAction,
  deleteStageAction,
  moveStageAction,
  renameStageAction,
  setStageColorAction,
} from "@/lib/actions/crm";
import { STAGE_COLOR_KEYS, STAGE_COLORS, stageColor } from "@/lib/crm/stages";
import { cn } from "@/lib/utils";

const KIND: Record<string, string> = {
  OPEN: "Still talking",
  WON: "Bought",
  LOST: "Did not buy",
};

/** The stages: rename, recolour, reorder, add or remove open ones. Won and Lost always stay last and can't be removed. */
export function StageSettings({
  stages,
}: {
  stages: { id: string; name: string; type: string; color: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string }>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok)
        return void toast.error(r.message ?? "That couldn't be saved.");
      toast.success("Saved");
      router.refresh();
    });
  const open = stages.filter((s) => s.type === "OPEN");
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {stages.map((s, i) => (
          <li
            key={s.id}
            className="flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center"
          >
            <form
              className="flex min-w-0 flex-1 gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const name = String(
                  new FormData(e.currentTarget).get("name") ?? "",
                ).trim();
                if (name && name !== s.name)
                  run(() => renameStageAction(s.id, name));
              }}
            >
              <span
                className={cn(
                  "mt-4 size-3 shrink-0 rounded-full",
                  stageColor(s.color).dot,
                )}
                aria-hidden
              />
              <Input
                name="name"
                defaultValue={s.name}
                className="h-11"
                aria-label={`Name of the stage ${s.name}`}
              />
              <Button
                type="submit"
                variant="outline"
                className="h-11"
                disabled={pending}
              >
                Rename
              </Button>
            </form>
            <span className="text-sm text-muted-foreground sm:w-28">
              {KIND[s.type] ?? s.type}
            </span>
            {s.type === "OPEN" ? (
              <span className="flex gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-11"
                  aria-label={`Move ${s.name} up`}
                  disabled={pending || i === 0}
                  onClick={() => run(() => moveStageAction(s.id, -1))}
                >
                  <ArrowUp aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-11"
                  aria-label={`Move ${s.name} down`}
                  disabled={pending || stages[i + 1]?.type !== "OPEN"}
                  onClick={() => run(() => moveStageAction(s.id, 1))}
                >
                  <ArrowDown aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-11"
                  aria-label={`Remove ${s.name}`}
                  disabled={pending || open.length <= 1}
                  onClick={() => {
                    const to = open.find((o) => o.id !== s.id)!;
                    if (
                      confirm(
                        `Remove “${s.name}”? Its enquiries move to “${to.name}”.`,
                      )
                    )
                      run(() => deleteStageAction(s.id, to.id));
                  }}
                >
                  <Trash2 aria-hidden />
                </Button>
              </span>
            ) : (
              <span className="hidden w-[8.5rem] sm:block" aria-hidden />
            )}
            <select
              aria-label={`Colour of ${s.name}`}
              className="h-11 rounded-md border bg-card px-2"
              value={s.color}
              disabled={pending}
              onChange={(e) =>
                run(() => setStageColorAction(s.id, e.target.value))
              }
            >
              {STAGE_COLOR_KEYS.map((k) => (
                <option key={k} value={k}>
                  {STAGE_COLORS[k].label}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget;
          const name = String(new FormData(f).get("name") ?? "").trim();
          if (name)
            run(async () => {
              const r = await addStageAction(name);
              if (r.ok) f.reset();
              return r;
            });
        }}
      >
        <Input
          name="name"
          placeholder="New stage, e.g. Demo on field"
          className="h-11"
          aria-label="Name of the new stage"
        />
        <Button
          type="submit"
          variant="outline"
          className="h-11"
          disabled={pending}
        >
          Add stage
        </Button>
      </form>
    </div>
  );
}
