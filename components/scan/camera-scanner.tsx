"use client";

import { CheckCircle2, Flashlight, FlashlightOff, Keyboard, X, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ScanFeedback } from "./scan-box";

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorCtor = { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

/**
 * Full-screen camera scanner: the back camera, a torch switch where the phone has one, the
 * browser's own barcode reader when it has one (Android Chrome), otherwise ZXing (iPhone Safari
 * and the rest). Reads QR codes and the usual barcodes. Continuous: scan, scan, scan, then Done.
 */
export function CameraScanner({
  onScan,
  onClose,
  continuous = true,
  last,
}: {
  onScan: (text: string) => Promise<ScanFeedback>;
  onClose: () => void;
  continuous?: boolean;
  last: ScanFeedback | null;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [flash, setFlash] = useState<ScanFeedback | null>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const handling = useRef(false);
  const recent = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  });

  useEffect(() => {
    let stopped = false;
    let stopZxing: (() => void) | null = null;
    let raf = 0;
    let stream: MediaStream | null = null;

    const handle = async (text: string) => {
      const now = Date.now();
      // The same code stays in view: read it once (a second scan of it 2.5 s later is fine).
      if (handling.current || (text === recent.current.text && now - recent.current.at < 2500)) return;
      recent.current = { text, at: now };
      handling.current = true;
      try {
        const r = await onScanRef.current(text);
        setFlash(r);
        setTimeout(() => setFlash(null), 900);
        if (!continuous && r.ok) onClose();
      } finally {
        handling.current = false;
      }
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const v = video.current!;
        v.srcObject = stream;
        v.setAttribute("playsinline", "true");
        v.muted = true;
        await v.play();
        track.current = stream.getVideoTracks()[0] ?? null;
        const caps = (track.current?.getCapabilities?.() ?? {}) as { torch?: boolean };
        setTorch(caps.torch ? false : null);

        const Native = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
        const formats = Native?.getSupportedFormats ? await Native.getSupportedFormats() : [];
        if (Native && formats.includes("qr_code")) {
          const det = new Native({ formats: formats.filter((f) => ["qr_code", "code_128", "code_39", "ean_13", "ean_8", "upc_a", "data_matrix"].includes(f)) });
          const tick = async () => {
            if (stopped) return;
            try {
              const found = await det.detect(v);
              if (found[0]?.rawValue) await handle(found[0].rawValue);
            } catch {
              /* a frame that couldn't be read */
            }
            raf = requestAnimationFrame(() => void tick());
          };
          void tick();
        } else {
          const { BrowserMultiFormatReader } = await import("@zxing/browser");
          const reader = new BrowserMultiFormatReader();
          const controls = await reader.decodeFromVideoElement(v, (result) => {
            if (result) void handle(result.getText());
          });
          stopZxing = () => controls.stop();
        }
      } catch (e) {
        const name = (e as { name?: string })?.name;
        setError(
          name === "NotAllowedError"
            ? "The camera is blocked for this site. Allow the camera in the browser settings, or type the serial number instead."
            : name === "NotFoundError"
              ? "No camera was found on this device. Type the serial number instead."
              : "The camera couldn't start. Type the serial number instead.",
        );
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stopZxing?.();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [continuous, onClose]);

  const toggleTorch = async () => {
    if (!track.current || torch == null) return;
    try {
      await track.current.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  };
  const shown = flash ?? last;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label="Scan with the camera">
      <div className="flex items-center justify-between gap-2 p-3">
        <span className="font-semibold">Scan a QR label or barcode</span>
        <div className="flex gap-2">
          {torch != null ? (
            <Button type="button" variant="secondary" size="sm" onClick={toggleTorch} aria-pressed={torch}>
              {torch ? <FlashlightOff aria-hidden /> : <Flashlight aria-hidden />} Torch
            </Button>
          ) : null}
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            <X aria-hidden /> Done
          </Button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <video ref={video} className="absolute inset-0 size-full object-cover" playsInline muted />
        <div className={cn("pointer-events-none absolute inset-x-[12%] top-1/2 aspect-square max-h-[60%] -translate-y-1/2 rounded-3xl border-4 transition-colors", flash ? (flash.ok ? "border-emerald-400 bg-emerald-400/20" : "border-red-500 bg-red-500/20") : "border-white/80")} />
        {error ? <p className="absolute inset-x-4 top-4 rounded-xl bg-red-600 p-3 text-sm font-medium">{error}</p> : null}
      </div>
      <div className="flex flex-col gap-2 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <p aria-live="assertive" className={cn("flex min-h-6 items-center gap-2 text-base font-medium", shown?.ok ? "text-emerald-300" : "text-red-300")}>
          {shown ? (
            <>
              {shown.ok ? <CheckCircle2 className="size-5 shrink-0" aria-hidden /> : <XCircle className="size-5 shrink-0" aria-hidden />}
              {shown.message}
            </>
          ) : (
            <span className="text-white/70">Hold the label inside the square.</span>
          )}
        </p>
        <Button type="button" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10" onClick={onClose}>
          <Keyboard aria-hidden /> Type serial instead
        </Button>
      </div>
    </div>
  );
}
