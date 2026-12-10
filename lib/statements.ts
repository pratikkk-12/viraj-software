/**
 * Statements: a customer's account with one firm, or the account between two firms, as dated rows
 * with a running balance. The balance is what the customer (or the second firm) owes: positive
 * "Owes ₹X", negative "Booking balance ₹X" (customer) or "<first firm> owes <second> ₹X" (firms).
 *
 * Customer: bills +, receipts −, booking amount taken −, credit notes −, debit notes +, refunds +,
 * a cancelled bill + then − (both shown). Booking amount used on a bill moves nothing (the money was
 * counted when it was taken) and is shown for the record.
 * Firms: bills from A to B +, bills from B to A −, payments the other way round, notes likewise.
 * Free of Next.js imports so tests can use it.
 */
import { sql } from "drizzle-orm";
import type { DB, Tx } from "../db/client";

type Conn = DB | Tx;
export interface StatementRow {
  date: string;
  /** Bill, Receipt, Booking amount, Credit note, Debit note, Refund, Cancelled, Booking amount used, Payment. */
  what: string;
  no: string;
  detail: string;
  /** Adds to what is owed (bill, debit note, refund). */
  debitPaise: number;
  /** Takes off what is owed (receipt, credit note, payment). */
  creditPaise: number;
  balancePaise: number;
}
export interface Statement {
  openingPaise: number;
  rows: StatementRow[];
  closingPaise: number;
}

type Raw = { date: string; at: string; what: string; no: string; detail: string; amount: string };

function build(raw: Raw[], from: string, to: string): Statement {
  const sorted = [...raw].sort((a, b) => (a.date === b.date ? (a.at < b.at ? -1 : a.at > b.at ? 1 : 0) : a.date < b.date ? -1 : 1));
  let bal = 0;
  for (const r of sorted) if (r.date < from) bal += Number(r.amount);
  const opening = bal;
  const rows: StatementRow[] = [];
  for (const r of sorted) {
    if (r.date < from || r.date > to) continue;
    const a = Number(r.amount);
    bal += a;
    rows.push({ date: r.date, what: r.what, no: r.no, detail: r.detail, debitPaise: a > 0 ? a : 0, creditPaise: a < 0 ? -a : 0, balancePaise: bal });
  }
  return { openingPaise: opening, rows, closingPaise: bal };
}

/** A customer's statement with one firm. */
export async function customerStatement(conn: Conn, customerId: string, firmId: string, from: string, to: string): Promise<Statement> {
  const r = await conn.execute<Raw>(sql`
    select s.invoice_date::text as date, s.created_at::text as at, 'Bill' as what, s.invoice_no as no, '' as detail, s.total_paise::text as amount
      from sales s where s.kind = 'RETAIL' and s.customer_id = ${customerId} and s.firm_id = ${firmId} and s.status in ('FINAL', 'CANCELLED') and s.invoice_no is not null
    union all
    select (s.cancelled_at at time zone 'Asia/Kolkata')::date::text, s.cancelled_at::text, 'Cancelled', s.invoice_no, coalesce(s.cancel_reason, ''), (-s.total_paise)::text
      from sales s where s.kind = 'RETAIL' and s.customer_id = ${customerId} and s.firm_id = ${firmId} and s.status = 'CANCELLED' and s.cancelled_at is not null
    union all
    select r.received_on::text, r.created_at::text, case when r.is_booking then 'Booking amount' else 'Receipt' end, r.receipt_no,
        coalesce(s.invoice_no, (select b.for_what from booking_entries b where b.receipt_id = r.id limit 1), ''), (-r.total_paise)::text
      from receipts r left join sales s on s.id = r.sale_id
      where r.firm_id = ${firmId} and r.reversed_at is null and (s.customer_id = ${customerId} or r.customer_id = ${customerId}) and r.crane_job_id is null
    union all
    select n.note_date::text, n.created_at::text, case when n.note_type = 'DEBIT' then 'Debit note' else 'Credit note' end, n.note_no, s.invoice_no || ': ' || n.reason,
        (case when n.note_type = 'DEBIT' then n.total_paise else -n.total_paise end)::text
      from trade_notes n join sales s on s.id = n.sale_id where s.customer_id = ${customerId} and n.firm_id = ${firmId}
    union all
    select f.refunded_on::text, f.created_at::text, 'Refund', f.refund_no, f.reason, f.total_paise::text
      from refunds f left join sales s on s.id = f.sale_id where f.firm_id = ${firmId} and (f.customer_id = ${customerId} or s.customer_id = ${customerId})
    union all
    select b.entry_date::text, b.created_at::text, 'Booking amount used', coalesce(s.invoice_no, ''), coalesce(b.for_what, ''), '0'
      from booking_entries b left join sales s on s.id = b.sale_id where b.customer_id = ${customerId} and b.firm_id = ${firmId} and b.kind = 'USED'`);
  return build(r.rows, from, to);
}

/** The account between two firms: positive = the second firm owes the first. */
export async function firmStatement(conn: Conn, firmA: string, firmB: string, from: string, to: string): Promise<Statement> {
  const r = await conn.execute<Raw>(sql`
    select s.invoice_date::text as date, s.created_at::text as at, 'Bill' as what, s.invoice_no as no, fs.short_name || ' → ' || fb.short_name as detail,
        (case when s.firm_id = ${firmA} then s.total_paise else -s.total_paise end)::text as amount
      from sales s join firms fs on fs.id = s.firm_id join firms fb on fb.id = s.buyer_firm_id
      where s.kind = 'INTERFIRM' and s.status in ('FINAL', 'CANCELLED') and ((s.firm_id = ${firmA} and s.buyer_firm_id = ${firmB}) or (s.firm_id = ${firmB} and s.buyer_firm_id = ${firmA}))
    union all
    select (s.cancelled_at at time zone 'Asia/Kolkata')::date::text, s.cancelled_at::text, 'Cancelled', s.invoice_no, coalesce(s.cancel_reason, ''),
        (case when s.firm_id = ${firmA} then -s.total_paise else s.total_paise end)::text
      from sales s where s.kind = 'INTERFIRM' and s.status = 'CANCELLED' and s.cancelled_at is not null and ((s.firm_id = ${firmA} and s.buyer_firm_id = ${firmB}) or (s.firm_id = ${firmB} and s.buyer_firm_id = ${firmA}))
    union all
    select r.received_on::text, r.created_at::text, 'Payment', coalesce(p.payment_no, r.receipt_no), 'For ' || s.invoice_no,
        (case when s.firm_id = ${firmA} then -r.total_paise else r.total_paise end)::text
      from receipts r join sales s on s.id = r.sale_id left join interfirm_payments p on p.id = r.interfirm_payment_id
      where r.reversed_at is null and s.kind = 'INTERFIRM' and ((s.firm_id = ${firmA} and s.buyer_firm_id = ${firmB}) or (s.firm_id = ${firmB} and s.buyer_firm_id = ${firmA}))
    union all
    select n.note_date::text, n.created_at::text, case when n.note_type = 'DEBIT' then 'Debit note' else 'Credit note' end, n.note_no, s.invoice_no || ': ' || n.reason,
        ((case when n.note_type = 'DEBIT' then 1 else -1 end) * (case when s.firm_id = ${firmA} then 1 else -1 end) * n.total_paise)::text
      from trade_notes n join sales s on s.id = n.sale_id
      where s.kind = 'INTERFIRM' and ((s.firm_id = ${firmA} and s.buyer_firm_id = ${firmB}) or (s.firm_id = ${firmB} and s.buyer_firm_id = ${firmA}))`);
  return build(r.rows, from, to);
}

/** "Owes ₹X" / "Booking balance ₹X" style words for a closing balance. */
export function balanceWords(paise: number, fmt: (p: number) => string, who?: { a: string; b: string }) {
  if (paise === 0) return "Nothing due";
  if (who) return paise > 0 ? `${who.b} owes ${who.a} ${fmt(paise)}` : `${who.a} owes ${who.b} ${fmt(-paise)}`;
  return paise > 0 ? `Owes ${fmt(paise)}` : `Booking balance ${fmt(-paise)}`;
}

/** Sales > Overdue: every customer with a balance due on bills of these firms, oldest unpaid bill first. */
export async function overdueCustomers(conn: Conn, firmIds: string[], today: string, filter: { village?: string | null; taluka?: string | null } = {}) {
  if (!firmIds.length) return [];
  const { dueSql } = await import("../db/bill-due");
  const ids = sql.join(firmIds.map((f) => sql`${f}::uuid`), sql`, `);
  const r = await conn.execute<{ customer_id: string; name: string; mobile: string | null; village: string | null; taluka: string | null; firms: string; bills: string; due: string; oldest: string }>(sql`
    select c.id as customer_id, c.company_name as name, c.mobile, c.village, c.taluka, string_agg(distinct f.short_name, ', ') as firms,
      count(*) as bills, sum(d.due) as due, min(d.invoice_date)::text as oldest
    from (select s.id, s.customer_id, s.firm_id, s.invoice_date, ${dueSql("s")} as due from sales s where s.kind = 'RETAIL' and s.status = 'FINAL' and s.firm_id in (${ids})) d
      join customers c on c.id = d.customer_id join firms f on f.id = d.firm_id
    where d.due > 0
      ${filter.village ? sql`and c.village ilike ${filter.village}` : sql``}
      ${filter.taluka ? sql`and c.taluka ilike ${filter.taluka}` : sql``}
    group by c.id, c.company_name, c.mobile, c.village, c.taluka
    order by min(d.invoice_date), c.company_name`);
  const day = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return r.rows.map((x) => ({ customerId: x.customer_id, name: x.name, mobile: x.mobile, village: x.village, taluka: x.taluka, firms: x.firms, bills: Number(x.bills), duePaise: Number(x.due), oldest: x.oldest, daysOverdue: Math.max(0, Math.round((day(today) - day(x.oldest)) / 86_400_000)) }));
}
