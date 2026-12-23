/**
 * Meta lead ads webhook. No sign-in (proxy.ts lets it through): the signature check is its protection.
 * GET: Meta's check (answers the challenge only with the right verify token).
 * POST: checks X-Hub-Signature-256 on the raw body, saves each leadgen id as "Waiting", answers 200
 * at once, then fetches each lead from Meta and makes its enquiry.
 */
import { after } from "next/server";
import { db } from "@/db";
import { processWaiting, saveWaiting } from "@/db/meta-lead-writer";
import { graphApi, metaEnv } from "@/lib/meta-graph";
import { leadgenIdsFromWebhook, validMetaSignature, verifyChallenge } from "@/lib/meta-leads";

const MAX_BODY = 256 * 1024;

export async function GET(request: Request) {
  const challenge = verifyChallenge(new URL(request.url).searchParams, metaEnv().verifyToken);
  if (challenge == null) return new Response("Forbidden", { status: 403 });
  return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return new Response("Too large", { status: 413 });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return new Response("Too large", { status: 413 });
  if (!validMetaSignature(raw, request.headers.get("x-hub-signature-256"), metaEnv().appSecret)) return new Response("Bad signature", { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const items = leadgenIdsFromWebhook(body);
  await saveWaiting(db, items, "webhook");
  if (items.length)
    after(async () => {
      for (const i of items) await processWaiting(db, i.leadgenId, graphApi);
    });
  return new Response("OK", { status: 200 });
}
