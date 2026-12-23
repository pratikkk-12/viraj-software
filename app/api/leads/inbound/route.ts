/**
 * Leads from a connector tool (Pabbly, Make, Zapier). No sign-in (proxy.ts lets it through): the key
 * in the "X-Lead-Key" header is its protection (Settings > Enquiries > Lead sources). Small bodies
 * only, and at most 60 calls a minute per key.
 */
import { db } from "@/db";
import { enquiryFromLead, checkLeadKey } from "@/db/meta-lead-writer";
import { UserFacingError } from "@/db/quote-writer";
import { leadFromInbound } from "@/lib/meta-leads";

const MAX_BODY = 32 * 1024;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return json({ ok: false, error: "The message is too large." }, 413);
  const auth = request.headers.get("authorization");
  const key = request.headers.get("x-lead-key") ?? (auth?.startsWith("Bearer ") ? auth.slice(7) : null);
  const k = await checkLeadKey(db, key?.trim() || null);
  if (!k.ok) return json({ ok: false, error: k.error }, k.status);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ ok: false, error: "The message is too large." }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: "Please send JSON." }, 400);
  }
  const parsed = leadFromInbound(body);
  if ("error" in parsed) return json({ ok: false, error: parsed.error }, 400);
  try {
    const r = await enquiryFromLead(db, parsed.lead, "inbound");
    return json({ ok: true, result: r.status, enquiry: r.leadNo ?? null });
  } catch (e) {
    if (e instanceof UserFacingError) return json({ ok: false, error: e.message }, 400);
    console.error("inbound lead", e);
    return json({ ok: false, error: "The lead couldn't be saved right now. Please send it again." }, 500);
  }
}
