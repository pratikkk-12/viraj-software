"use client";

import { Loader2, Mic, Pause, Play, Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { VOICE_MAX_SECONDS } from "@/lib/service";

/** Big two-line button: Marathi large, English underneath (both at least 18 px). */
export function BigButton({ mr, en, icon, className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { mr: string; en: string; icon?: React.ReactNode }) {
  return (
    <button
      type="button"
      className={cn(
        "flex min-h-16 w-full items-center justify-center gap-3 rounded-2xl border-2 px-4 py-3 text-center font-semibold outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-50",
        className,
      )}
      {...rest}
    >
      {icon}
      <span className="flex flex-col leading-tight">
        <span className="text-[22px]">{mr}</span>
        <span className="text-lg font-normal">{en}</span>
      </span>
    </button>
  );
}

const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

/** Can this phone record? (MediaRecorder and a microphone.) Checked after the page has loaded. */
function canRecord() {
  return typeof window !== "undefined" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

export interface Recording {
  blob: Blob;
  url: string;
  seconds: number;
}

/**
 * "Record voice note": up to 60 seconds, then play it back or delete it. Hidden when the phone can't
 * record. Hands the recording to the form, which sends it.
 */
export function VoiceRecorder({ value, onChange, disabled }: { value: Recording | null; onChange: (r: Recording | null) => void; disabled?: boolean }) {
  const [supported, setSupported] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const started = useRef(0);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- feature check after mount (the server can't know)
  useEffect(() => setSupported(canRecord()), []);
  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
      rec.current?.stream.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  if (!supported) return null;

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timer.current) clearInterval(timer.current);
        setRecording(false);
        const blob = new Blob(chunks, { type: (r.mimeType || type || "audio/webm").split(";")[0] });
        const secs = Math.min(VOICE_MAX_SECONDS, Math.max(1, Math.round((Date.now() - started.current) / 1000)));
        if (blob.size) onChange({ blob, url: URL.createObjectURL(blob), seconds: secs });
      };
      rec.current = r;
      started.current = Date.now();
      setSeconds(0);
      r.start();
      setRecording(true);
      timer.current = setInterval(() => {
        const s = Math.floor((Date.now() - started.current) / 1000);
        setSeconds(s);
        if (s >= VOICE_MAX_SECONDS && r.state === "recording") r.stop();
      }, 250);
    } catch {
      setError("मायक्रोफोन चालू झाला नाही. / The microphone didn't start. Please allow it and try again.");
    }
  }

  const stop = () => rec.current?.state === "recording" && rec.current.stop();

  if (value) {
    return (
      <div className="flex flex-col gap-3">
        <AudioButton src={value.url} label={`Voice note, ${value.seconds} seconds`} />
        <BigButton mr="आवाज काढून टाका" en="Delete voice note" icon={<Trash2 className="size-7 shrink-0" aria-hidden />} className="border-border bg-card" disabled={disabled} onClick={() => onChange(null)} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {recording ? (
        <BigButton
          mr="थांबवा"
          en={`Stop · ${fmt(seconds)} of ${fmt(VOICE_MAX_SECONDS)}`}
          icon={<Square className="size-7 shrink-0 fill-current" aria-hidden />}
          className="border-red-700 bg-red-600 text-white"
          onClick={stop}
          aria-live="polite"
        />
      ) : (
        <BigButton mr="आवाज रेकॉर्ड करा" en="Record voice note" icon={<Mic className="size-7 shrink-0" aria-hidden />} className="border-border bg-card" disabled={disabled} onClick={start} />
      )}
      {error ? (
        <p className="text-lg font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * A big Play / Pause button for a voice note. Saved notes are fetched once and played from memory,
 * which every phone browser can play (no streaming needed).
 */
export function AudioButton({ src, label, fetchFirst }: { src: string; label: string; fetchFirst?: boolean }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  useEffect(
    () => () => {
      audio.current?.pause();
    },
    [],
  );
  async function toggle() {
    setError(false);
    if (audio.current && playing) {
      audio.current.pause();
      return;
    }
    if (!audio.current) {
      let url = src;
      if (fetchFirst) {
        setLoading(true);
        try {
          const r = await fetch(src);
          if (!r.ok) throw new Error(String(r.status));
          url = URL.createObjectURL(await r.blob());
        } catch {
          setLoading(false);
          setError(true);
          return;
        }
        setLoading(false);
      }
      const a = new Audio(url);
      a.onplay = () => setPlaying(true);
      a.onpause = () => setPlaying(false);
      a.onended = () => setPlaying(false);
      audio.current = a;
    }
    audio.current.play().catch(() => setError(true));
  }
  return (
    <div className="flex flex-col gap-1">
      <BigButton
        mr={playing ? "थांबवा" : "ऐका"}
        en={playing ? "Pause" : "Play voice note"}
        aria-label={`${playing ? "Pause" : "Play"}: ${label}`}
        icon={loading ? <Loader2 className="size-7 shrink-0 animate-spin" aria-hidden /> : playing ? <Pause className="size-7 shrink-0" aria-hidden /> : <Play className="size-7 shrink-0" aria-hidden />}
        className="border-primary/40 bg-primary/5"
        onClick={toggle}
      />
      {error ? <p className="text-base text-destructive">The voice note couldn&apos;t be played here.</p> : null}
    </div>
  );
}
