/**
 * CA registers: one Excel workbook for a firm (or every firm in view) and a period, with plain
 * registers the CA can file from: sales, credit and debit notes, purchases, expenses, receipts,
 * stock summary, HSN summary, and a "Read me" sheet. Amounts are rupees with paise.
 * Cancelled bills stay in the sales register, marked Cancelled, with their amounts at 0.
 * Free of Next.js imports so tests can build the same workbook.
 */
import ExcelJS from "exceljs";
import { sql } from "drizzle-orm";
import type { DB, Tx } from "../db/client";
import { ADVANCE, monthLabel, SALARY } from "./payroll";
import { INCENTIVE_PAYMENT, POINTS_PAYOUT } from "./incentives";

type Conn = DB | Tx;
const PAYROLL = [SALARY, ADVANCE, POINTS_PAYOUT, INCENTIVE_PAYMENT];
const ids = (firmIds: string[]) => sql.join(firmIds.map((f) => sql`${f}::uuid`), sql`, `);

export interface CaPeriod {
  firmIds: string[];
  from: string;
  to: string;
  /** Salaries, advances and points payouts go in the expense register only with payroll.view. */
  withPayroll: boolean;
}

export async function caRegisters(conn: Conn, p: CaPeriod) {
  const F = ids(p.firmIds);
  const q = async <T>(s: ReturnType<typeof sql>) => (await conn.execute<T & Record<string, unknown>>(s)).rows as T[];
  const firms = await q<{ id: string; short_name: string; legal_name: string; gstin: string | null; gst_filed_up_to: string | null }>(sql`select id, short_name, legal_name, gstin, gst_filed_up_to from firms where id in (${F}) order by sort_order, short_name`);
  const sales = await q<{ firm: string; invoice_no: string; invoice_date: string; kind: string; status: string; party: string; gstin: string | null; state: string | null; taxable_paise: string; cgst_paise: string; sgst_paise: string; igst_paise: string; round_off_paise: string; total_paise: string; irn: string | null; ewb_no: string | null }>(sql`
    select f.short_name as firm, s.invoice_no, s.invoice_date::text, s.kind::text, s.status::text,
      coalesce(bf.legal_name, s.buyer->>'name', '') as party,
      coalesce(bf.gstin, c.gstin, s.buyer->>'gstin') as gstin,
      coalesce(bf.state_code, c.state_code) as state,
      s.taxable_paise, s.cgst_paise, s.sgst_paise, s.igst_paise, s.round_off_paise, s.total_paise,
      (select e.irn from einvoices e where e.sale_id = s.id and e.status = 'DONE') as irn,
      (select w.ewb_no from eway_bills w where w.sale_id = s.id and w.status = 'MADE') as ewb_no
    from sales s join firms f on f.id = s.firm_id left join firms bf on bf.id = s.buyer_firm_id left join customers c on c.id = s.customer_id
    where s.firm_id in (${F}) and s.status in ('FINAL', 'CANCELLED') and s.invoice_no is not null and s.invoice_date between ${p.from} and ${p.to}
    order by f.sort_order, s.invoice_date, s.invoice_no`);
  const notes = await q<{ firm: string; note_no: string; note_date: string; note_type: string; kind: string; invoice_no: string; invoice_date: string; party: string; gstin: string | null; reason: string; taxable_paise: string; cgst_paise: string; sgst_paise: string; igst_paise: string; round_off_paise: string; total_paise: string; irn: string | null }>(sql`
    select f.short_name as firm, n.note_no, n.note_date::text, n.note_type, n.kind, s.invoice_no, s.invoice_date::text,
      coalesce(bf.legal_name, s.buyer->>'name', '') as party, coalesce(bf.gstin, c.gstin, s.buyer->>'gstin') as gstin, n.reason,
      n.taxable_paise, n.cgst_paise, n.sgst_paise, n.igst_paise, n.round_off_paise, n.total_paise,
      (select e.irn from einvoices e where e.note_id = n.id and e.status = 'DONE') as irn
    from trade_notes n join sales s on s.id = n.sale_id join firms f on f.id = n.firm_id left join firms bf on bf.id = s.buyer_firm_id left join customers c on c.id = s.customer_id
    where n.firm_id in (${F}) and n.note_date between ${p.from} and ${p.to}
    order by f.sort_order, n.note_date, n.note_no`);
  const purchases = await q<{ firm: string; purchase_no: string; purchase_date: string; supplier: string; gstin: string | null; bill_no: string | null; bill_date: string | null; cancelled: boolean; taxable_paise: string; cgst_paise: string; sgst_paise: string; igst_paise: string; total_paise: string }>(sql`
    select f.short_name as firm, p.purchase_no, p.purchase_date::text, coalesce(sup.name, sf.legal_name, '') as supplier, coalesce(sup.gstin, sf.gstin) as gstin,
      p.supplier_invoice_no as bill_no, p.supplier_invoice_date::text as bill_date, p.cancelled_at is not null as cancelled,
      p.taxable_paise, p.cgst_paise, p.sgst_paise, p.igst_paise, p.total_paise
    from purchases p join firms f on f.id = p.firm_id left join inv_suppliers sup on sup.id = p.supplier_id left join firms sf on sf.id = p.seller_firm_id
    where p.firm_id in (${F}) and p.purchase_date between ${p.from} and ${p.to}
    order by f.sort_order, p.purchase_date, p.purchase_no`);
  const expenses = await q<{ firm: string; expense_no: string; expense_date: string; category: string; note: string | null; amount_paise: string; by: string | null }>(sql`
    select f.short_name as firm, e.expense_no, e.expense_date::text, e.category, e.note, e.amount_paise, e.created_by_name as by
    from expenses e join firms f on f.id = e.firm_id
    where e.firm_id in (${F}) and e.status = 'APPROVED' and e.reversed_at is null and e.expense_date between ${p.from} and ${p.to}
      ${p.withPayroll ? sql`` : sql`and e.category not in (${sql.join(PAYROLL.map((c) => sql`${c}`), sql`, `)})`}
    order by f.sort_order, e.expense_date, e.expense_no`);
  const receipts = await q<{ firm: string; no: string; date: string; what: string; party: string; mode: string; bank: string | null; reference: string | null; amount_paise: string }>(sql`
    select f.short_name as firm, r.receipt_no as no, r.received_on::text as date,
      coalesce(s.invoice_no, cj.job_no, case when r.is_booking then 'Booking amount' end, '') as what, coalesce(s.buyer->>'name', cj.party_name, bc.company_name, '') as party,
      l.mode::text, b.nickname as bank, l.reference, l.amount_paise
    from receipt_lines l join receipts r on r.id = l.receipt_id join firms f on f.id = r.firm_id
      left join sales s on s.id = r.sale_id left join crane_jobs cj on cj.id = r.crane_job_id left join customers bc on bc.id = r.customer_id left join bank_accounts b on b.id = l.bank_account_id
    where r.firm_id in (${F}) and r.reversed_at is null and r.received_on between ${p.from} and ${p.to}
    union all
    select f.short_name, x.refund_no, x.refunded_on::text, coalesce(s.invoice_no, 'Booking amount'), coalesce(s.buyer->>'name', xc.company_name, ''),
      l->>'mode', b.nickname, l->>'reference', -(l->>'amountPaise')::bigint
    from refunds x cross join lateral jsonb_array_elements(x.lines) l join firms f on f.id = x.firm_id
      left join sales s on s.id = x.sale_id left join customers xc on xc.id = x.customer_id left join bank_accounts b on b.id = (l->>'bankAccountId')::uuid
    where x.firm_id in (${F}) and x.refunded_on between ${p.from} and ${p.to}
    order by 1, 3, 2`);
  const stock = await q<{ firm: string; item: string; unit: string | null; open_qty: string; open_value: string; in_qty: string; in_value: string; out_qty: string; out_value: string }>(sql`
    select f.short_name as firm, i.name as item, u.name as unit,
      sum(case when d.doc_date < ${p.from} then m.qty_in - m.qty_out else 0 end) as open_qty,
      sum(case when d.doc_date < ${p.from} then (case when m.qty_in > 0 then m.value else -m.value end) else 0 end) as open_value,
      sum(case when d.doc_date between ${p.from} and ${p.to} then m.qty_in else 0 end) as in_qty,
      sum(case when d.doc_date between ${p.from} and ${p.to} and m.qty_in > 0 then m.value else 0 end) as in_value,
      sum(case when d.doc_date between ${p.from} and ${p.to} then m.qty_out else 0 end) as out_qty,
      sum(case when d.doc_date between ${p.from} and ${p.to} and m.qty_out > 0 then m.value else 0 end) as out_value
    from inv_movements m join inv_documents d on d.id = m.document_id join inv_items i on i.id = m.item_id join firms f on f.id = m.firm_id left join inv_units u on u.id = i.unit_id
    where m.firm_id in (${F}) and d.doc_date <= ${p.to}
    group by f.sort_order, f.short_name, i.name, u.name
    order by f.sort_order, i.name`);
  // HSN summary: bill lines (not cancelled), less credit note lines, plus debit note lines.
  const hsn = await q<{ firm: string; hsn: string | null; description: string; uqc: string | null; gst_pct: string; qty: string; taxable_paise: string; cgst_paise: string; sgst_paise: string; igst_paise: string; total_paise: string }>(sql`
    with l as (
      select s.firm_id, l.hsn, l.description, i.gst_unit, l.gst_pct, l.qty, l.taxable_paise, l.cgst_paise, l.sgst_paise, l.igst_paise, l.total_paise
      from sale_lines l join sales s on s.id = l.sale_id left join inv_items i on i.id = l.item_id
      where s.firm_id in (${F}) and s.status = 'FINAL' and s.invoice_date between ${p.from} and ${p.to}
      union all
      select n.firm_id, l.hsn, l.description, i.gst_unit, l.gst_pct,
        case when n.kind = 'RETURN' then (case when n.note_type = 'DEBIT' then 1 else -1 end) * l.qty else 0 end,
        (case when n.note_type = 'DEBIT' then 1 else -1 end) * l.taxable_paise, (case when n.note_type = 'DEBIT' then 1 else -1 end) * l.cgst_paise,
        (case when n.note_type = 'DEBIT' then 1 else -1 end) * l.sgst_paise, (case when n.note_type = 'DEBIT' then 1 else -1 end) * l.igst_paise,
        (case when n.note_type = 'DEBIT' then 1 else -1 end) * l.total_paise
      from trade_note_lines l join trade_notes n on n.id = l.note_id left join inv_items i on i.id = l.item_id
      where n.firm_id in (${F}) and n.note_date between ${p.from} and ${p.to}
    )
    select f.short_name as firm, l.hsn, min(l.description) as description, min(l.gst_unit) as uqc, l.gst_pct::text,
      sum(l.qty) as qty, sum(l.taxable_paise) as taxable_paise, sum(l.cgst_paise) as cgst_paise, sum(l.sgst_paise) as sgst_paise, sum(l.igst_paise) as igst_paise, sum(l.total_paise) as total_paise
    from l join firms f on f.id = l.firm_id
    group by f.sort_order, f.short_name, l.hsn, l.gst_pct
    order by f.sort_order, l.hsn nulls last, l.gst_pct`);
  return { firms, sales, notes, purchases, expenses, receipts, stock, hsn };
}
export type CaData = Awaited<ReturnType<typeof caRegisters>>;

const n = (v: string | number | null | undefined) => Number(v ?? 0);
const rs = (paise: string | number | null | undefined) => n(paise) / 100;
const dmy = (iso: string | null | undefined) => (iso ? iso.split("-").reverse().join("/") : "");
const MONEY = "#,##0.00";

function sheet(wb: ExcelJS.Workbook, name: string, cols: { header: string; key: string; width?: number; money?: boolean }[], rows: Record<string, unknown>[], totals?: string[]) {
  const ws = wb.addWorksheet(name);
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 14, style: c.money ? { numFmt: MONEY } : {} }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const r of rows) ws.addRow(r);
  if (totals?.length && rows.length) {
    const t: Record<string, unknown> = { [cols[0].key]: "Total" };
    for (const k of totals) t[k] = Math.round(rows.reduce((a, r) => a + Number(r[k] ?? 0), 0) * 100) / 100;
    ws.addRow(t).font = { bold: true };
  }
  return ws;
}

/** The workbook. `who` and `at` go on the Read me sheet. */
export function caWorkbook(d: CaData, p: CaPeriod, meta: { who: string; at: string; brand: string }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = meta.brand;
  wb.title = `CA registers ${p.from} to ${p.to}`;
  const many = d.firms.length > 1;
  const firmCol = many ? [{ header: "Firm", key: "firm", width: 14 }] : [];

  const readme = wb.addWorksheet("Read me");
  readme.columns = [{ width: 28 }, { width: 60 }];
  readme.addRow(["CA registers", meta.brand]).font = { bold: true, size: 14 };
  readme.addRow(["Period", `${dmy(p.from)} to ${dmy(p.to)}`]);
  for (const f of d.firms) {
    readme.addRow([]);
    readme.addRow(["Firm", `${f.legal_name} (${f.short_name})`]).font = { bold: true };
    readme.addRow(["GSTIN", f.gstin ?? "Not registered"]);
    readme.addRow(["GST filed up to", f.gst_filed_up_to ? monthLabel(f.gst_filed_up_to) : "No month locked yet"]);
  }
  readme.addRow([]);
  readme.addRow(["Downloaded by", meta.who]);
  readme.addRow(["Downloaded at", meta.at]);
  readme.addRow(["Notes", "Amounts in rupees. Cancelled bills are listed with amounts 0. Credit notes reduce, debit notes add (see the notes register and the HSN summary)."]);
  readme.addRow(["", p.withPayroll ? "Expenses include salaries, advances and points paid out." : "Expenses leave out salaries, advances and points paid out."]);

  sheet(
    wb,
    "Sales",
    [...firmCol, { header: "Invoice no", key: "no", width: 18 }, { header: "Date", key: "date", width: 12 }, { header: "Customer or firm", key: "party", width: 28 }, { header: "GSTIN", key: "gstin", width: 18 }, { header: "State code", key: "state", width: 10 }, { header: "B2B or B2C", key: "b2", width: 10 }, { header: "Taxable value", key: "taxable", money: true }, { header: "CGST", key: "cgst", money: true }, { header: "SGST", key: "sgst", money: true }, { header: "IGST", key: "igst", money: true }, { header: "Round off", key: "round", money: true }, { header: "Invoice total", key: "total", money: true }, { header: "IRN", key: "irn", width: 30 }, { header: "E-way bill no", key: "ewb", width: 14 }, { header: "Status", key: "status", width: 12 }],
    d.sales.map((r) => {
      const c = r.status === "CANCELLED" ? 0 : 1;
      return { firm: r.firm, no: r.invoice_no, date: dmy(r.invoice_date), party: r.party, gstin: r.gstin ?? "", state: r.state ?? r.gstin?.slice(0, 2) ?? "", b2: r.gstin ? "B2B" : "B2C", taxable: c * rs(r.taxable_paise), cgst: c * rs(r.cgst_paise), sgst: c * rs(r.sgst_paise), igst: c * rs(r.igst_paise), round: c * rs(r.round_off_paise), total: c * rs(r.total_paise), irn: r.irn ?? "", ewb: r.ewb_no ?? "", status: c ? (r.kind === "INTERFIRM" ? "Interfirm" : "") : "Cancelled" };
    }),
    ["taxable", "cgst", "sgst", "igst", "round", "total"],
  );
  sheet(
    wb,
    "Credit and debit notes",
    [...firmCol, { header: "Note no", key: "no", width: 18 }, { header: "Date", key: "date", width: 12 }, { header: "Type", key: "type", width: 12 }, { header: "What", key: "kind", width: 12 }, { header: "Against invoice", key: "inv", width: 18 }, { header: "Invoice date", key: "invDate", width: 12 }, { header: "Customer or firm", key: "party", width: 28 }, { header: "GSTIN", key: "gstin", width: 18 }, { header: "Reason", key: "reason", width: 30 }, { header: "Taxable value", key: "taxable", money: true }, { header: "CGST", key: "cgst", money: true }, { header: "SGST", key: "sgst", money: true }, { header: "IGST", key: "igst", money: true }, { header: "Note total", key: "total", money: true }, { header: "IRN", key: "irn", width: 30 }],
    d.notes.map((r) => {
      const sign = r.note_type === "DEBIT" ? 1 : -1;
      return { firm: r.firm, no: r.note_no, date: dmy(r.note_date), type: r.note_type === "DEBIT" ? "Debit note" : "Credit note", kind: r.kind === "RETURN" ? "Return" : r.kind === "PRICE_CUT" ? "Price cut" : "Extra charge", inv: r.invoice_no, invDate: dmy(r.invoice_date), party: r.party, gstin: r.gstin ?? "", reason: r.reason, taxable: sign * rs(r.taxable_paise), cgst: sign * rs(r.cgst_paise), sgst: sign * rs(r.sgst_paise), igst: sign * rs(r.igst_paise), total: sign * rs(r.total_paise), irn: r.irn ?? "" };
    }),
    ["taxable", "cgst", "sgst", "igst", "total"],
  );
  sheet(
    wb,
    "Purchases",
    [...firmCol, { header: "Our no", key: "no", width: 18 }, { header: "Date", key: "date", width: 12 }, { header: "Supplier", key: "supplier", width: 28 }, { header: "GSTIN", key: "gstin", width: 18 }, { header: "Their invoice no", key: "bill", width: 18 }, { header: "Their invoice date", key: "billDate", width: 12 }, { header: "Taxable value", key: "taxable", money: true }, { header: "CGST", key: "cgst", money: true }, { header: "SGST", key: "sgst", money: true }, { header: "IGST", key: "igst", money: true }, { header: "Total", key: "total", money: true }, { header: "GST that can be claimed", key: "itc", money: true }, { header: "Status", key: "status", width: 12 }],
    d.purchases.map((r) => {
      const c = r.cancelled ? 0 : 1;
      const gst = c * (rs(r.cgst_paise) + rs(r.sgst_paise) + rs(r.igst_paise));
      return { firm: r.firm, no: r.purchase_no, date: dmy(r.purchase_date), supplier: r.supplier, gstin: r.gstin ?? "", bill: r.bill_no ?? "", billDate: dmy(r.bill_date), taxable: c * rs(r.taxable_paise), cgst: c * rs(r.cgst_paise), sgst: c * rs(r.sgst_paise), igst: c * rs(r.igst_paise), total: c * rs(r.total_paise), itc: r.gstin ? gst : 0, status: c ? "" : "Cancelled" };
    }),
    ["taxable", "cgst", "sgst", "igst", "total", "itc"],
  );
  sheet(
    wb,
    "Expenses",
    [...firmCol, { header: "Number", key: "no", width: 20 }, { header: "Date", key: "date", width: 12 }, { header: "Category", key: "category", width: 20 }, { header: "Note", key: "note", width: 36 }, { header: "Amount", key: "amount", money: true }, { header: "Added by", key: "by", width: 18 }],
    d.expenses.map((r) => ({ firm: r.firm, no: r.expense_no, date: dmy(r.expense_date), category: r.category, note: r.note ?? "", amount: rs(r.amount_paise), by: r.by ?? "" })),
    ["amount"],
  );
  sheet(
    wb,
    "Receipts",
    [...firmCol, { header: "Receipt or refund no", key: "no", width: 20 }, { header: "Date", key: "date", width: 12 }, { header: "Bill or job", key: "what", width: 18 }, { header: "Customer", key: "party", width: 24 }, { header: "Mode", key: "mode", width: 10 }, { header: "Bank account", key: "bank", width: 18 }, { header: "Reference", key: "ref", width: 18 }, { header: "Amount", key: "amount", money: true }],
    d.receipts.map((r) => ({ firm: r.firm, no: r.no, date: dmy(r.date), what: r.what, party: r.party, mode: r.mode, bank: r.bank ?? "", ref: r.reference ?? "", amount: rs(r.amount_paise) })),
    ["amount"],
  );
  sheet(
    wb,
    "Stock summary",
    [...firmCol, { header: "Item", key: "item", width: 28 }, { header: "Unit", key: "unit", width: 8 }, { header: "Opening qty", key: "oq" }, { header: "Opening value", key: "ov", money: true }, { header: "Received qty", key: "iq" }, { header: "Received value", key: "iv", money: true }, { header: "Sold or used qty", key: "uq" }, { header: "Sold or used value", key: "uv", money: true }, { header: "Closing qty", key: "cq" }, { header: "Closing value", key: "cv", money: true }],
    d.stock.map((r) => ({ firm: r.firm, item: r.item, unit: r.unit ?? "", oq: n(r.open_qty), ov: rs(r.open_value), iq: n(r.in_qty), iv: rs(r.in_value), uq: n(r.out_qty), uv: rs(r.out_value), cq: n(r.open_qty) + n(r.in_qty) - n(r.out_qty), cv: rs(n(r.open_value) + n(r.in_value) - n(r.out_value)) })),
    ["ov", "iv", "uv", "cv"],
  );
  sheet(
    wb,
    "HSN summary",
    [...firmCol, { header: "HSN", key: "hsn", width: 12 }, { header: "Description", key: "desc", width: 28 }, { header: "UQC", key: "uqc", width: 8 }, { header: "GST rate %", key: "rate", width: 10 }, { header: "Total quantity", key: "qty" }, { header: "Taxable value", key: "taxable", money: true }, { header: "IGST", key: "igst", money: true }, { header: "CGST", key: "cgst", money: true }, { header: "SGST", key: "sgst", money: true }, { header: "Total value", key: "total", money: true }],
    d.hsn.map((r) => ({ firm: r.firm, hsn: r.hsn ?? "", desc: r.description, uqc: r.uqc ?? "", rate: n(r.gst_pct), qty: n(r.qty), taxable: rs(r.taxable_paise), igst: rs(r.igst_paise), cgst: rs(r.cgst_paise), sgst: rs(r.sgst_paise), total: rs(r.total_paise) })),
    ["taxable", "igst", "cgst", "sgst", "total"],
  );
  return wb;
}
