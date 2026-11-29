"use client";

import { Loader2, Lock, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { saveModulesAction } from "@/lib/actions/firms";
import { MODULE_KEYS, MODULES, type ModuleKey } from "@/lib/modules";

/** Settings > Modules: a switch for each module. Home and Settings can't be switched off. */
export function ModulesForm({ on }: { on: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useState<Set<string>>(new Set(on));
  const dirty = MODULE_KEYS.some((k) => !MODULES[k].locked && chosen.has(k) !== on.includes(k));
  const flip = (k: ModuleKey, v: boolean) =>
    setChosen((s) => {
      const n = new Set(s);
      if (v) n.add(k);
      else n.delete(k);
      return n;
    });
  const save = () =>
    start(async () => {
      const r = await saveModulesAction([...chosen]);
      if (!r.ok) return void toast.error(r.message);
      toast.success("Modules saved. Menus update for everyone straight away.");
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      <ul className="divide-y rounded-2xl border bg-card">
        {MODULE_KEYS.map((k) => {
          const m = MODULES[k];
          const isOn = m.locked || chosen.has(k);
          return (
            <li key={k} className="flex items-center gap-4 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{m.label}</p>
                <p className="text-sm text-muted-foreground">{m.description}</p>
              </div>
              {m.locked ? (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Lock className="size-4" aria-hidden /> Always on
                </span>
              ) : (
                <Switch checked={isOn} onCheckedChange={(v) => flip(k, v)} aria-label={`${m.label} ${isOn ? "on" : "off"}`} />
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted-foreground">A module that is off disappears from the menus, Home and Coming soon, and its pages and actions are refused. Its records are kept.</p>
      <div className="flex justify-end">
        <Button onClick={save} disabled={pending || !dirty}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
          {pending ? "Saving…" : "Save modules"}
        </Button>
      </div>
    </div>
  );
}
