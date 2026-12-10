/** Statements and Overdue, for pages and downloads. Who may see what is checked here, on the server. */
import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { customers, firms } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { need } from "@/lib/auth/guard";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { formatINRShort } from "@/lib/pricing";
import { balanceWords, customerStatement, firmStatement, overdueCustomers, type Statement } from "@/lib/statements";
import { todayInIndia } from "@/lib/tickets";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;

/** From 1 April of this financial year to today, unless given. */
function period(from?: string | null, to?: string | null) {
  const today = todayInIndia();
  const [y, m] = today.split("-").map(Number);
  const fyStart = `${m >= 4 ? y : y - 1}-04-01`;
  const f = from && ISO.test(from) ? from : fyStart;
  const t = to && ISO.test(to) ? to : today;
  return f <= t ? { from: f, to: t } : { from: t, to: f };
}

export interface StatementQuery {
  customer?: string | null;
  a?: string | null;
  b?: string | null;
  from?: string | null;
  to?: string | null;
}

type FirmRow = typeof firms.$inferSelect;
const firmHead = (f: FirmRow) => ({ legalName: f.legalName, gstin: f.gstin, address: f.address });

/**
 * The Statements screen: a customer's statement (one section per firm in view) or two firms' account.
 * Customer statements need statements.customer; firm-to-firm needs statements.interfirm.
 */
export async function statementPage(q: StatementQuery) {
  await connection();
  const me = await need(["statements.customer", "statements.interfirm"]);
  const p = period(q.from, q.to);
  const ctx = await getFirmContext();
  if (q.customer && UUID.test(q.customer)) {
    await need(["statements.customer"]);
    const [c] = await db.select().from(customers).where(eq(customers.id, q.customer));
    if (!c) return { kind: "none" as const, ...p };
    const inView = ctx.firms.filter((f) => ctx.inView.includes(f.id) && firmAllowed(me, f.id));
    const sections: { firm: FirmRow; st: Statement; closingText: string }[] = [];
    for (const f of inView) {
      const st = await customerStatement(db, c.id, f.id, p.from, p.to);
      if (st.rows.length || st.openingPaise || inView.length === 1) sections.push({ firm: f, st, closingText: balanceWords(st.closingPaise, formatINRShort) });
    }
    return { kind: "customer" as const, ...p, customer: { id: c.id, name: c.companyName, mobile: c.mobile, village: c.village, taluka: c.taluka }, sections };
  }
  if (q.a && q.b && UUID.test(q.a) && UUID.test(q.b) && q.a !== q.b) {
    await need(["statements.interfirm"]);
    if (!firmAllowed(me, q.a) && !firmAllowed(me, q.b)) return { kind: "none" as const, ...p };
    const fs = await db.select().from(firms).where(inArray(firms.id, [q.a, q.b]));
    const A = fs.find((f) => f.id === q.a);
    const B = fs.find((f) => f.id === q.b);
    if (!A || !B) return { kind: "none" as const, ...p };
    const st = await firmStatement(db, A.id, B.id, p.from, p.to);
    return { kind: "firms" as const, ...p, a: A, b: B, sections: [{ firm: A, st, closingText: balanceWords(st.closingPaise, formatINRShort, { a: A.shortName, b: B.shortName }) }] };
  }
  const all = await db.select({ id: firms.id, shortName: firms.shortName }).from(firms).where(eq(firms.isActive, true)).orderBy(asc(firms.sortOrder));
  return { kind: "choose" as const, ...p, firms: all, mine: ctx.firms.map((f) => f.id), canCustomer: can(me, "statements.customer"), canFirms: can(me, "statements.interfirm") };
}
export type StatementPageData = Awaited<ReturnType<typeof statementPage>>;
export { firmHead };

/** Sales > Overdue: the firms in view, with village and taluka filters. */
export async function overduePage(f: { village?: string | null; taluka?: string | null }) {
  await connection();
  const me = await need(["statements.customer"]);
  const ctx = await getFirmContext();
  const ids = ctx.inView.filter((id) => firmAllowed(me, id));
  const rows = await overdueCustomers(db, ids, todayInIndia(), { village: f.village?.trim() || null, taluka: f.taluka?.trim() || null });
  return { firmName: ctx.current?.shortName ?? "All firms", rows, totalPaise: rows.reduce((a, r) => a + r.duePaise, 0) };
}
