"use client";

import { ArrowLeft, Camera, Check, CircleCheckBig, Loader2, Mic, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { recordVisitResultAction } from "@/lib/actions/service";
import type { BlobEnv, UploadedFile } from "@/lib/files";
import { newRequestKey } from "@/lib/request-key-client";
import { OUTCOME_KEYS, OUTCOMES, type Outcome } from "@/lib/service";
import { shrinkPhoto, uploadFile } from "@/lib/upload-client";
import { cn } from "@/lib/utils";
import { OUTCOME_ICONS } from "./outcome-icons";
import { BigButton, VoiceRecorder, type Recording } from "./voice-note";

const TONE: Record<Outcome, string> = { DONE: "text-emerald-700", PART_NEEDED: "text-amber-700", NOT_THERE: "text-slate-700", NOT_FIXED: "text-red-700" };

export interface Choice {
  id: string;
  en: string;
  mr: string;
}

/** Marathi first, English underneath: for headings and messages the service man reads. */
function Two({ mr, en }: { mr: string; en: string }) {
  return (
    <>
      <span className="block text-[22px] font-semibold leading-tight">{mr}</span>
      <span className="block text-lg font-normal text-muted-foreground">{en}</span>
    </>
  );
}

/**
 * Mark done for service men who may not read or type easily: tap what happened, tap the work done,
 * take a photo, maybe record a voice note, then confirm on a big summary. Nothing has to be typed.
 * The Owner and the Branch manager use the same form when they mark a visit for a service man.
 */
export interface PartTile {
  itemId: string;
  en: string;
  mr: string;
  inStock: number;
}

export function MarkDone({ id, uploadEnv, choices, parts = [] }: { id: string; uploadEnv: BlobEnv; choices: Choice[]; parts?: PartTile[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [tiles, setTiles] = useState<string[]>([]);
  // Parts used: big + and − per part, or "No parts". No typing.
  const [qty, setQty] = useState<Record<string, number>>({});
  const [noParts, setNoParts] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const usedParts = parts.filter((p) => (qty[p.itemId] ?? 0) > 0);
  const bump = (itemId: string, d: number) => {
    setNoParts(false);
    setQty((q) => ({ ...q, [itemId]: Math.max(0, Math.min(99, (q[itemId] ?? 0) + d)) }));
  };
  const [photo, setPhoto] = useState<{ file: UploadedFile; preview: string } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [voice, setVoice] = useState<Recording | null>(null);
  const [notes, setNotes] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  const [step, setStep] = useState<"form" | "confirm" | "saved">("form");
  const [points, setPoints] = useState(0);
  const [key, setKey] = useState(newRequestKey);
  const [error, setError] = useState<{ mr: string; en: string } | null>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const voiceFile = useRef<{ rec: Recording; file: UploadedFile } | null>(null);

  const picked = choices.filter((c) => tiles.includes(c.id));
  const toggleTile = (cid: string) => setTiles((t) => (t.includes(cid) ? t.filter((x) => x !== cid) : [...t, cid]));

  async function takePhoto(file: File) {
    setError(null);
    if (!file.type.startsWith("image/")) return setError({ mr: "फक्त फोटो चालेल.", en: "Please take a photo." });
    setPhotoBusy(true);
    const small = await shrinkPhoto(file);
    const r = await uploadFile({ env: uploadEnv, kind: "VISIT", file: small, fileName: "visit-photo.jpg", visitId: id });
    setPhotoBusy(false);
    if (cameraInput.current) cameraInput.current.value = "";
    if (!r.ok) return setError({ mr: "फोटो गेला नाही. पुन्हा प्रयत्न करा.", en: r.message });
    setPhoto({ file: r.file, preview: URL.createObjectURL(small) });
  }

  function next() {
    setError(null);
    if (!outcome) return setError({ mr: "काय झाले ते निवडा.", en: "Please choose what happened." });
    if (outcome === "DONE" && !tiles.length) return setError({ mr: "कोणते काम केले ते निवडा.", en: "Please choose the work you did." });
    if (outcome === "DONE" && parts.length && !usedParts.length && !noParts) return setError({ mr: "पार्ट लागले का ते निवडा, नाहीतर “पार्ट नाहीत” दाबा.", en: "Choose the parts used, or tap No parts." });
    if (photoBusy) return setError({ mr: "फोटो जात आहे, थोडे थांबा.", en: "The photo is still sending. Please wait." });
    setStep("confirm");
    window.scrollTo({ top: 0 });
  }

  const save = () =>
    start(async () => {
      setError(null);
      let voiceId: string | null = null;
      if (voice) {
        // Sent once per recording (a retry after a failed save doesn't send it again).
        if (voiceFile.current?.rec !== voice) {
          const ext = voice.blob.type.includes("mp4") ? "m4a" : voice.blob.type.includes("ogg") ? "ogg" : "webm";
          const up = await uploadFile({ env: uploadEnv, kind: "VOICE", file: voice.blob, fileName: `voice-note.${ext}`, visitId: id });
          if (!up.ok) return setError({ mr: "आवाज गेला नाही. पुन्हा प्रयत्न करा.", en: up.message });
          voiceFile.current = { rec: voice, file: up.file };
        }
        voiceId = voiceFile.current.file.id;
      }
      const r = await recordVisitResultAction(id, { outcome: outcome!, workChoiceIds: outcome === "DONE" ? tiles : [], notes: notes.trim() || null, photoFileId: photo?.file.id ?? null, voiceFileId: voiceId, parts: outcome === "DONE" ? usedParts.map((p) => ({ itemId: p.itemId, qty: qty[p.itemId] })) : null }, key);
      if (!r.ok) return setError({ mr: "सेव्ह झाले नाही.", en: r.message });
      setKey(newRequestKey());
      setPoints(r.data.points);
      setSkipped(r.data.partsSkipped);
      setStep("saved");
      navigator.vibrate?.(200);
    });

  useEffect(() => {
    if (step !== "saved") return;
    const t = setTimeout(() => router.push("/service"), skipped.length ? 6000 : 2500);
    return () => clearTimeout(t);
  }, [step, router, skipped.length]);

  if (step === "saved") {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-emerald-600 p-6 text-center text-white" role="status">
        <CircleCheckBig className="size-32" strokeWidth={2.5} aria-hidden />
        <p className="text-4xl font-bold">सेव्ह झाले</p>
        <p className="text-2xl">Saved</p>
        {outcome === "DONE" && points > 0 ? <p className="text-5xl font-bold">+{points.toLocaleString("en-IN")} points</p> : null}
        {skipped.length ? (
          <p className="max-w-md rounded-2xl bg-white/15 p-3 text-lg">
            स्टॉक नाही, ऑफिसला सांगा / Not enough stock, office will sort out: {skipped.join(", ")}
          </p>
        ) : null}
        <button type="button" className="min-h-16 rounded-2xl border-2 border-white px-8 text-xl font-semibold" onClick={() => router.push("/service")}>
          माझ्या भेटी / My visits
        </button>
      </div>
    );
  }

  if (step === "confirm" && outcome) {
    const Icon = OUTCOME_ICONS[outcome];
    return (
      <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background">
        <div className="flex flex-1 flex-col gap-5 p-4 pb-8 sm:mx-auto sm:w-full sm:max-w-xl">
          <BigButton mr="मागे" en="Back" icon={<ArrowLeft className="size-7 shrink-0" aria-hidden />} className="border-border bg-card" disabled={pending} onClick={() => setStep("form")} />
          <h2 className="text-center">
            <Two mr="हे बरोबर आहे का?" en="Is this right?" />
          </h2>
          <div className="flex flex-col items-center gap-2 rounded-2xl border-2 bg-card p-4 text-center">
            <Icon className={cn("size-16", TONE[outcome])} aria-hidden />
            <Two mr={OUTCOMES[outcome].mr} en={OUTCOMES[outcome].en} />
          </div>
          {outcome === "DONE" ? (
            <ul className="grid grid-cols-2 gap-3" aria-label="Work done">
              {picked.map((c) => (
                <li key={c.id} className="flex items-start gap-2 rounded-2xl border-2 border-primary bg-primary/5 p-3">
                  <Check className="mt-1 size-6 shrink-0 text-primary" strokeWidth={3} aria-hidden />
                  <span className="min-w-0 break-words">
                    <span className="block text-lg font-semibold leading-tight">{c.mr}</span>
                    <span className="block text-lg">{c.en}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {outcome === "DONE" && parts.length ? (
            <div className="rounded-2xl border-2 bg-card p-3 text-lg">
              {usedParts.length ? (
                <ul>
                  {usedParts.map((p) => (
                    <li key={p.itemId} className="flex justify-between gap-2 font-semibold">
                      <span>
                        {p.mr} <span className="font-normal">/ {p.en}</span>
                      </span>
                      <span>× {qty[p.itemId]}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Two mr="पार्ट नाहीत" en="No parts" />
              )}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-4 text-lg">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- a local preview (object URL)
              <img src={photo.preview} alt="Photo taken" className="h-24 w-24 rounded-xl border object-cover" />
            ) : (
              <span className="flex items-center gap-2 text-muted-foreground">
                <Camera className="size-6" aria-hidden /> फोटो नाही / No photo
              </span>
            )}
            {voice ? (
              <span className="flex items-center gap-2">
                <Mic className="size-6" aria-hidden /> आवाज / Voice note ({voice.seconds}s)
              </span>
            ) : null}
          </div>
          {notes.trim() ? <p className="rounded-xl bg-secondary p-3 text-lg">{notes.trim()}</p> : null}
          {error ? <ErrorBox e={error} /> : null}
          {/* Far from Back on purpose: the only way to save. */}
          <div className="mt-auto pt-10">
            <BigButton
              mr="हो, सेव्ह करा"
              en="Yes, save"
              icon={pending ? <Loader2 className="size-8 shrink-0 animate-spin" aria-hidden /> : <Check className="size-8 shrink-0" strokeWidth={3} aria-hidden />}
              className="min-h-20 border-emerald-800 bg-emerald-600 text-white"
              disabled={pending}
              onClick={save}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-6 rounded-2xl border bg-card p-4" aria-labelledby="mark-done-title">
      <h2 id="mark-done-title">
        <Two mr="काय झाले?" en="What happened?" />
      </h2>
      <div className="flex flex-col gap-3">
        {OUTCOME_KEYS.map((o) => {
          const Icon = OUTCOME_ICONS[o];
          const on = outcome === o;
          return (
            <button
              key={o}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setOutcome(o);
                setError(null);
              }}
              className={cn(
                "flex min-h-20 w-full items-center gap-4 rounded-2xl border-2 bg-background p-3 text-left outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
                on ? "border-[5px] border-primary bg-primary/5" : "border-border",
              )}
            >
              <Icon className={cn("size-10 shrink-0", TONE[o])} aria-hidden />
              <span className="min-w-0 flex-1 break-words">
                <span className="block text-[22px] font-semibold leading-tight">{OUTCOMES[o].mr}</span>
                <span className="block text-lg">{OUTCOMES[o].en}</span>
              </span>
              {on ? <Check className="size-8 shrink-0 text-primary" strokeWidth={3} aria-hidden /> : null}
            </button>
          );
        })}
      </div>

      {outcome === "DONE" ? (
        <div className="flex flex-col gap-3">
          <h3>
            <Two mr="काय काम केले?" en="What work did you do? Tap all that apply." />
          </h3>
          <div className="grid grid-cols-2 gap-3">
            {choices.map((c) => {
              const on = tiles.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleTile(c.id)}
                  className={cn(
                    "relative flex min-h-24 flex-col justify-center rounded-2xl border-2 bg-background p-3 pr-8 text-left outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
                    on ? "border-[5px] border-primary bg-primary/5" : "border-border",
                  )}
                >
                  <span className="break-words text-lg font-semibold leading-tight">{c.mr}</span>
                  <span className="break-words text-lg leading-tight">{c.en}</span>
                  {on ? <Check className="absolute right-2 top-2 size-6 text-primary" strokeWidth={3} aria-hidden /> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {outcome === "DONE" && parts.length ? (
        <div className="flex flex-col gap-3">
          <h3>
            <Two mr="पार्ट लागले का?" en="Parts used?" />
          </h3>
          <button
            type="button"
            aria-pressed={noParts}
            onClick={() => (setNoParts(true), setQty({}))}
            className={cn("flex min-h-16 items-center justify-center gap-2 rounded-2xl border-2 bg-background p-3 text-lg font-semibold", noParts ? "border-[5px] border-primary bg-primary/5" : "border-border")}
          >
            {noParts ? <Check className="size-6 text-primary" strokeWidth={3} aria-hidden /> : null}
            पार्ट नाहीत / No parts
          </button>
          <div className="grid grid-cols-2 gap-3">
            {parts.map((p) => {
              const n = qty[p.itemId] ?? 0;
              return (
                <div key={p.itemId} className={cn("flex flex-col gap-2 rounded-2xl border-2 bg-background p-3", n > 0 ? "border-[5px] border-primary bg-primary/5" : "border-border")}>
                  <span className="break-words text-lg font-semibold leading-tight">{p.mr}</span>
                  <span className="break-words text-base leading-tight">{p.en}</span>
                  <div className="flex items-center justify-between gap-1">
                    <button type="button" aria-label={`Less ${p.en}`} disabled={n === 0} onClick={() => bump(p.itemId, -1)} className="flex size-14 items-center justify-center rounded-xl border-2 text-3xl font-bold disabled:opacity-40">
                      −
                    </button>
                    <span className="text-2xl font-bold" aria-live="polite">
                      {n}
                    </span>
                    <button type="button" aria-label={`More ${p.en}`} disabled={n >= p.inStock} onClick={() => bump(p.itemId, 1)} className="flex size-14 items-center justify-center rounded-xl border-2 text-3xl font-bold disabled:opacity-40">
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {outcome ? (
        <>
          <div className="flex flex-col gap-3">
            <h3>
              <Two mr="फोटो" en="Photo" />
            </h3>
            <input
              ref={cameraInput}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void takePhoto(f);
              }}
            />
            {photo ? (
              <div className="flex items-center gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview (object URL) */}
                <img src={photo.preview} alt="Photo taken" className="h-24 w-24 shrink-0 rounded-xl border object-cover" />
                <BigButton mr="पुन्हा काढा" en="Retake" icon={<RotateCcw className="size-7 shrink-0" aria-hidden />} className="border-border bg-background" disabled={photoBusy || pending} onClick={() => cameraInput.current?.click()} />
              </div>
            ) : (
              <BigButton
                mr={photoBusy ? "फोटो जात आहे…" : "फोटो काढा"}
                en={photoBusy ? "Sending photo…" : "Take photo"}
                icon={photoBusy ? <Loader2 className="size-7 shrink-0 animate-spin" aria-hidden /> : <Camera className="size-7 shrink-0" aria-hidden />}
                className="border-border bg-background"
                disabled={photoBusy || pending}
                onClick={() => cameraInput.current?.click()}
              />
            )}
          </div>
          <VoiceRecorder value={voice} onChange={setVoice} disabled={pending} />
          {showNotes ? (
            <label className="flex flex-col gap-1 text-base font-medium">
              Typed note (for the office)
              <textarea value={notes} maxLength={1000} rows={3} onChange={(e) => setNotes(e.target.value)} className="rounded-xl border bg-background p-3 text-lg" />
            </label>
          ) : (
            <button type="button" className="self-start text-base text-primary underline underline-offset-2" onClick={() => setShowNotes(true)}>
              Add typed note
            </button>
          )}
        </>
      ) : null}

      {error ? <ErrorBox e={error} /> : null}
      <BigButton mr="पुढे" en="Next" icon={<Check className="size-7 shrink-0" strokeWidth={3} aria-hidden />} className="min-h-20 border-primary bg-primary text-primary-foreground" disabled={pending} onClick={next} />
    </section>
  );
}

function ErrorBox({ e }: { e: { mr: string; en: string } }) {
  return (
    <p className="rounded-xl border-2 border-destructive bg-destructive/5 p-3 text-lg font-medium text-destructive" role="alert">
      <span className="block text-[20px]">{e.mr}</span>
      <span className="block">{e.en}</span>
    </p>
  );
}
