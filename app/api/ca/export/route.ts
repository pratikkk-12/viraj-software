/**
 * CA registers as one Excel workbook: ?firm=<id> or ?firm=all (every firm in view, one Firm column),
 * &from=yyyy-mm-dd&to=yyyy-mm-dd. ca.export only; firms limited to the person's own.
 */
import { db } from "@/db";
import { logActivity } from "@/lib/activity";
import { can } from "@/lib/auth/can";
import { routeAllow } from "@/lib/auth/guard";
import { APP_NAME } from "@/lib/brand";
import { caRegisters, caWorkbook } from "@/lib/ca-registers";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const gate = await routeAllow("ca.export");
  if (gate.denied) return gate.denied;
  const me = gate.me;
  const q = new URL(request.url).searchParams;
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  if (!ISO.test(from) || !ISO.test(to) || from > to) return Response.json({ error: "Please choose the period." }, { status: 400 });
  const ctx = await getFirmContext();
  const want = q.get("firm") ?? "all";
  const firms = want === "all" ? ctx.firms : ctx.firms.filter((f) => f.id === want);
  if (!firms.length || firms.some((f) => !firmAllowed(me, f.id))) return Response.json({ error: "You don't have access to this firm." }, { status: 403 });
  const p = { firmIds: firms.map((f) => f.id), from, to, withPayroll: can(me, "payroll.view") };
  const at = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  const wb = caWorkbook(await caRegisters(db, p), p, { who: me.name, at, brand: APP_NAME });
  const bytes = await wb.xlsx.writeBuffer();
  const label = firms.length === 1 ? firms[0].shortName.replace(/\s+/g, "-") : "All-firms";
  await logActivity({ area: "Reports", action: "CA export", summary: `CA registers ${from} to ${to} (${firms.map((f) => f.shortName).join(", ")}) downloaded by ${me.name}`, entityType: "firm", entityId: firms[0].id });
  return new Response(new Blob([bytes as BlobPart]), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="CA-registers-${label}-${from}-to-${to}.xlsx"`, "Cache-Control": "no-store" },
  });
}
