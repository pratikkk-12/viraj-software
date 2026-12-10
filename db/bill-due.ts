/**
 * What a customer bill still owes, after corrections:
 *   due = bill total + extra charges (debit notes) − returns and price cuts (credit notes)
 *         − receipts (not reversed) − booking amount used + refunds + amounts kept as booking amount
 * A cancelled bill owes nothing. Also the "GST filed up to" month lock, used by every writer.
 * Free of Next.js imports so scripts and tests can use it.
 */
import { eq, sql } from "drizzle-orm";
import { monthLabel as formatMonth } from "../lib/payroll";
import type { DB, Tx } from "./client";
import { UserFacingError } from "./quote-writer";
import { firms } from "./schema";

type Conn = DB | Tx;

/** SQL for a sale's due (alias of the sales row, e.g. "s"). */
export function dueSql(alias: string) {
  const a = sql.raw(alias);
  return sql`(case when ${a}.status = 'CANCELLED' then 0 else
    ${a}.total_paise
    + coalesce((select sum(case when n.note_type = 'DEBIT' then n.total_paise else -n.total_paise end) from trade_notes n where n.sale_id = ${a}.id), 0)
    - coalesce((select sum(r.total_paise) from receipts r where r.sale_id = ${a}.id and r.reversed_at is null), 0)
    - coalesce((select -sum(b.amount_paise) from booking_entries b where b.sale_id = ${a}.id and b.kind = 'USED'), 0)
    + coalesce((select sum(f.total_paise) from refunds f where f.sale_id = ${a}.id), 0)
    + coalesce((select sum(b.amount_paise) from booking_entries b where b.sale_id = ${a}.id and b.kind in ('KEPT_FROM_CANCEL', 'KEPT_FROM_RETURN')), 0)
  end)`;
}
/** SQL for what was received on a sale (receipts not reversed, plus booking amount used). */
export function paidSql(alias: string) {
  const a = sql.raw(alias);
  return sql`(coalesce((select sum(r.total_paise) from receipts r where r.sale_id = ${a}.id and r.reversed_at is null), 0)
    + coalesce((select -sum(b.amount_paise) from booking_entries b where b.sale_id = ${a}.id and b.kind = 'USED'), 0))`;
}

/** One sale's due right now (inside the caller's transaction). */
export async function saleDue(conn: Conn, saleId: string): Promise<number> {
  const r = await conn.execute<{ due: string }>(sql`select ${dueSql("s")} as due from sales s where s.id = ${saleId}`);
  return Number(r.rows[0]?.due ?? 0);
}

// ---- GST filed up to (month lock) ----

/** "2026-11" from "2026-11-20". */
export const monthOfDate = (iso: string) => iso.slice(0, 7);

/** The month a firm's GST is filed up to (null: nothing locked). */
export async function gstFiledUpTo(conn: Conn, firmId: string): Promise<string | null> {
  const [f] = await conn.select({ m: firms.gstFiledUpTo }).from(firms).where(eq(firms.id, firmId));
  return f?.m ?? null;
}

/** Refuses anything dated in a month whose GST is filed: fixes go in an open month. */
export async function assertOpenMonth(conn: Conn, firmId: string, date: string, what = "This") {
  const m = await gstFiledUpTo(conn, firmId);
  if (m && monthOfDate(date) <= m) throw new UserFacingError(`${what} is dated in ${formatMonth(monthOfDate(date))}, and GST is filed up to ${formatMonth(m)}. Use a date in an open month (a credit or debit note fixes an older bill).`);
}
