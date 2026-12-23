/**
 * Daily (vercel.json: 02:30 UTC = 8:00 am India time): tries every Waiting Meta lead again, then
 * reads each mapped form's leads from the last 3 days and adds any that are missing. Only Vercel's cron may call it.
 */
import { db } from "@/db";
import { catchUp, retryWaiting } from "@/db/meta-lead-writer";
import { logActivity } from "@/lib/activity";
import { isVercelCron } from "@/lib/cron-auth";
import { graphApi, metaConnected } from "@/lib/meta-graph";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isVercelCron(request)) return Response.json({ error: "Not allowed." }, { status: 401 });
  if (!metaConnected()) return Response.json({ ok: true, skipped: "Meta is not connected." }, { headers: { "Cache-Control": "no-store" } });
  const retried = await retryWaiting(db, graphApi);
  const caught = await catchUp(db, graphApi);
  if (retried.done || caught.added || caught.problems.length)
    await logActivity({ area: "CRM", action: "meta catch-up", summary: `Meta ad leads: ${retried.done} waiting lead(s) added, ${caught.added} missing lead(s) caught up${caught.problems.length ? `, ${caught.problems.length} problem(s)` : ""}.`, entityType: "settings", entityId: null, userId: null });
  return Response.json({ ok: true, retried, caught: { forms: caught.forms, checked: caught.checked, added: caught.added, problems: caught.problems.length } }, { headers: { "Cache-Control": "no-store" } });
}
