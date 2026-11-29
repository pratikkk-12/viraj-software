"use client";

import { Camera, CheckCircle2, Loader2, XCircle } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type ScanFeedback = { ok: boolean; message: string; duplicate?: boolean };

const CameraScanner = dynamic(() => import("./camera-scanner").then((m) => m.CameraScanner), { ssr: false });

/** A short beep (and a buzz on phones): high for accepted, low and double for refused. */
export function scanSignal(ok: boolean) {
  try {
    navigator.vibrate?.(ok ? 60 : [80, 60, 80]);
  } catch {
    /* not supported */
  }
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const beep = (at: number, freq: number, len: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = freq;
      o.type = "square";
      g.gain.setValueAtTime(0.08, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + len);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + at);
      o.stop(ctx.currentTime + at + len);
    };
    if (ok) beep(0, 1320, 0.12);
    else {
      beep(0, 330, 0.14);
      beep(0.2, 330, 0.14);
    }
    setTimeout(() => void ctx.close(), 800);
  } catch {
    /* no sound */
  }
}

/**
 * The scan box. A USB or Bluetooth barcode scanner types into it and presses Enter; people can
 * type a serial number and press Enter too; "Camera" scans with the phone's back camera.
 * Every scan gets a beep, a buzz and a green (accepted) or red (refused, with the reason) flash.
 */
export function ScanBox({
  onScan,
  placeholder = "Scan or type, then press Enter",
  icon,
  autoFocus = false,
  cameraLabel = "Camera",
  continuous = true,
  className,
}: {
  onScan: (text: string) => ScanFeedback | Promise<ScanFeedback>;
  placeholder?: string;
  icon?: React.ReactNode;
  autoFocus?: boolean;
  cameraLabel?: string;
  /** Keep the camera open for the next scan (scan, scan, scan, then Done). */
  continuous?: boolean;
  className?: string;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<ScanFeedback | null>(null);
  const [flash, setFlash] = useState<"ok" | "bad" | null>(null);
  const [camera, setCamera] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const submit = async (raw: string) => {
    const t = raw.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      const r = await onScan(t);
      setLast(r);
      setFlash(r.ok ? "ok" : "bad");
      scanSignal(r.ok);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setFlash(null), 700);
      return r;
    } catch {
      const r = { ok: false, message: "That scan couldn't be checked. Please try again." };
      setLast(r);
      setFlash("bad");
      scanSignal(false);
      return r;
    } finally {
      setBusy(false);
      setText("");
      input.current?.focus();
    }
  };

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <div className={cn("flex min-w-0 items-center gap-2 rounded-xl border-2 bg-card p-1 transition-colors", flash === "ok" ? "border-emerald-500 bg-emerald-50" : flash === "bad" ? "border-red-500 bg-red-50" : "border-input")}>
        <span className="pl-2 text-muted-foreground">{busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : icon}</span>
        <Input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit(text);
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          autoFocus={autoFocus}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="go"
          className="min-w-0 flex-1 border-0 font-mono text-base shadow-none focus-visible:ring-0"
          data-testid="scan-input"
        />
        <Button type="button" variant="secondary" onClick={() => setCamera(true)} className="shrink-0">
          <Camera aria-hidden /> <span className="hidden sm:inline">{cameraLabel}</span>
        </Button>
      </div>
      <p aria-live="assertive" className={cn("flex min-h-5 items-start gap-1.5 text-sm font-medium", last?.ok ? "text-emerald-700" : "text-red-700")} data-testid="scan-feedback">
        {last ? (
          <>
            {last.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />}
            {last.message}
          </>
        ) : null}
      </p>
      {camera ? <CameraScanner continuous={continuous} onClose={() => setCamera(false)} onScan={async (t) => (await submit(t)) ?? { ok: false, message: "" }} last={last} /> : null}
    </div>
  );
}
