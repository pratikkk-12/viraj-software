/**
 * Warranty lookup, expenses and the Firm dashboard (dealers). Read-only queries for pages.
 * Cost-based figures (stock value) only for people who may see stock costs.
 */
import "server-only";
import { accountantView, costMarkup, unitCostSql } from "@/lib/cost-view";
import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { dueSql } from "@/db/bill-due";
import { can } from "@/lib/auth/can";
import { need } from "@/lib/auth/guard";
import { getFirmContext } from "@/lib/firm-context";
import { cranesOfFirm, craneIncome } from "@/lib/crane-data";
import { INCENTIVE_PAYMENT, POINTS_PAYOUT } from "@/lib/incentives";
import { ADVANCE, SALARY } from "@/lib/payroll";
import { inFirms } from "@/lib/inventory/firm-view";
import { addDays, todayInIndia } from "@/lib/tickets";
import { moneyReceivedSummary } from "@/lib/receipts-data";
import { partStatus, productStatus } from "@/lib/warranty";
import type { SavedWarrantyPart } from "@/db/schema";

// ---- Warranty lookup ---------------------------------------------------------------------------

/**
 * Search by name, mobile, bill number or serial number. Every purchase shows product, model,
 * serial, sale and delivery dates, selling firm and its parts: Active / Expired / Not covered.
 * Only purchases in firms the person may use.
 */
export async function searchWarranty(q: string) {
  await connection();
  const me = await need(["warranty.view"]);
  const ctx = await getFirmContext();
  const t = q.trim();
  if (t.length < 2) return { q: t, results: [] };
  const digits = t.replace(/\D/g, "");
  const firmIds = me.allFirms ? (await db.execute<{ id: string }>(sql`select id from firms`)).rows.map((r) => r.id) : ctx.firms.map((f) => f.id);
  const rows = await db.execute<{ id: string; parts: SavedWarrantyPart[]; start_date: string; sale_id: string; invoice_no: string; invoice_date: string; delivery_date: string | null; firm: string; customer: string; mobile: string | null; village: string | null; item: string; model: string | null; serial_no: string | null }>(sql`
    select w.id, w.parts, w.start_date::text, s.id as sale_id, s.invoice_no, s.invoice_date::text, s.delivery_date::text, f.short_name as firm,
      coalesce(c.company_name, s.buyer->>'name') as customer, coalesce(c.mobile, s.buyer->>'mobile') as mobile, coalesce(c.village, s.buyer->>'village') as village,
      i.name as item, i.model, u.serial_no
    from warranties w join sales s on s.id = w.sale_id join firms f on f.id = w.firm_id join inv_items i on i.id = w.item_id
    left join customers c on c.id = w.customer_id left join serial_units u on u.id = w.unit_id
    where ${inFirms("w.firm_id", firmIds)} and (
      c.company_name ilike ${`%${t}%`} or s.invoice_no ilike ${`%${t}%`} or u.serial_no = ${t.toUpperCase().replace(/\s+/g, "")}
      ${digits.length >= 4 ? sql`or c.mobile like ${`%${digits}%`}` : sql``})
    order by s.invoice_date desc limit 100`);
  const today = todayInIndia();
  const invoice = can(me, "sales.create") || can(me, "money.sale_prices");
  return {
    q: t,
    results: rows.rows.map((r) => ({
      id: r.id,
      saleId: invoice ? r.sale_id : null,
      invoiceNo: r.invoice_no,
      invoiceDate: r.invoice_date,
      deliveryDate: r.delivery_date,
      startDate: r.start_date,
      firm: r.firm,
      customer: r.customer,
      mobile: r.mobile,
      village: r.village,
      item: r.item,
      model: r.model,
      serialNo: r.serial_no,
      summary: productStatus(r.parts, today),
      parts: r.parts.map((p) => ({ ...p, status: partStatus(p, today) })),
    })),
  };
}

// ---- Expenses --------------------------------------------------------------------------------------

export async function listExpenses(status?: string) {
  await connection();
  const me = await need(["expenses.create", "expenses.approve", "expenses.view"]);
  const ctx = await getFirmContext();
  // People who only add expenses see their own; Accounts (and view-only roles) see every expense of the firms on screen.
  const all = can(me, "expenses.approve") || can(me, "expenses.view");
  // Salaries and advances only with payroll.view: removed here for everyone else.
  const pay = can(me, "payroll.view");
  const st = ["PENDING", "APPROVED", "REJECTED"].includes(status ?? "") ? status : null;
  const rows = await db.execute<{ id: string; expense_no: string; expense_date: string; category: string; amount_paise: string; note: string | null; file_id: string | null; status: string; reject_reason: string | null; decided_by_name: string | null; created_by_name: string | null; firm: string; crane: string | null }>(sql`
    select e.id, e.expense_no, e.expense_date::text, e.category, e.amount_paise, e.note, e.file_id, e.status, e.reject_reason, e.decided_by_name, e.created_by_name, f.short_name as firm, c.name as crane
    from expenses e join firms f on f.id = e.firm_id left join cranes c on c.id = e.crane_id
    where ${inFirms("e.firm_id", ctx.inView)} ${all ? sql`` : sql`and e.created_by = ${me.id}`} ${st ? sql`and e.status = ${st}` : sql``} ${pay ? sql`` : sql`and e.category not in (${SALARY}, ${ADVANCE}, ${INCENTIVE_PAYMENT}, ${POINTS_PAYOUT})`}
    order by e.expense_date desc, e.created_at desc limit 500`);
  return {
    canApprove: can(me, "expenses.approve"),
    /** Every expense of the firms on screen (not only their own). */
    seesAll: all,
    /** "Salaries not included" (no payroll.view). */
    payrollHidden: !pay,
    canPay: can(me, "payroll.manage"),
    /** "For crane" on Add expense: the cranes of the firm on screen. */
    cranes: await cranesOfFirm(ctx.current?.id),
    firm: ctx.current ? { id: ctx.current.id, shortName: ctx.current.shortName } : null,
    rows: rows.rows.map((r) => ({ id: r.id, expenseNo: r.expense_no, date: r.expense_date, category: r.category, amountPaise: Number(r.amount_paise), note: r.note, fileId: r.file_id, status: r.status as "PENDING" | "APPROVED" | "REJECTED", rejectReason: r.reject_reason, decidedBy: r.decided_by_name, by: r.created_by_name, firm: r.firm, crane: r.crane })),
  };
}
export type ExpenseRow = Awaited<ReturnType<typeof listExpenses>>["rows"][number];

// ---- Firm dashboard ----------------------------------------------------------------------------------

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Default: the last 6 months (India time). */
export async function dashboardFilters(sp: Record<string, string | string[] | undefined>) {
  await connection();
  await need();
  const today = todayInIndia();
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  let from = DATE.test(one("from")) ? one("from") : `${addDays(today, -182).slice(0, 7)}-01`;
  let to = DATE.test(one("to")) ? one("to") : today;
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

export async function getDashboard(f: { from: string; to: string }) {
  await connection();
  const me = await need(["dashboard.view"]);
  const ctx = await getFirmContext();
  const ids = ctx.inView;
  const cost = can(me, "money.stock_costs");
  const pay = can(me, "payroll.view");
  // The Accountant's login: stock value at the Owner's %, and no interfirm amounts.
  const pct = await costMarkup(me);
  const interfirm = !accountantView(me);
  const month = todayInIndia().slice(0, 7);
  const [sales, units, stock, balances, exp, top, firmRows] = await Promise.all([
    db.execute<{ firm_id: string; month: string; kind: string; total: string; taxable: string }>(sql`
      select s.firm_id, to_char(s.invoice_date, 'YYYY-MM') as month, s.kind, sum(s.total_paise) as total, sum(s.taxable_paise) as taxable
      from sales s where s.status = 'FINAL' and ${inFirms("s.firm_id", ids)} and s.invoice_date between ${f.from} and ${f.to}
      group by 1, 2, 3`),
    db.execute<{ n: string }>(sql`
      select coalesce(sum(cardinality(l.serials)), 0) as n from sale_lines l join sales s on s.id = l.sale_id
      where s.kind = 'RETAIL' and s.status = 'FINAL' and ${inFirms("s.firm_id", ids)} and s.invoice_date between ${f.from} and ${f.to}`),
    db.execute<{ firm_id: string; units: string; transit_units: string; qty: string; transit: string; value: string }>(sql`
      select st.firm_id,
        coalesce(sum(st.qty_on_hand) filter (where i.has_serials), 0) as units,
        coalesce(sum(st.qty_in_transit) filter (where i.has_serials), 0) as transit_units,
        coalesce(sum(st.qty_on_hand), 0) as qty, coalesce(sum(st.qty_in_transit), 0) as transit,
        coalesce(sum(round(st.qty_on_hand * ${unitCostSql(sql`st.avg_cost`, pct)} * 100)), 0) as value
      from inv_stock st join inv_items i on i.id = st.item_id where ${inFirms("st.firm_id", ids)} group by 1`),
    // Interfirm balances: what is still due on each interfirm bill (after payments and credit notes).
    db.execute<{ seller: string; buyer: string; total: string }>(sql`
      select s.firm_id as seller, s.buyer_firm_id as buyer, sum(${dueSql("s")}) as total from sales s
      where s.kind = 'INTERFIRM' and s.status = 'FINAL' and (${inFirms("s.firm_id", ids)} or ${inFirms("s.buyer_firm_id", ids)})
      group by 1, 2`),
    // An advance is not an expense (the employee owes it back); salaries count only for payroll.view.
    db.execute<{ total: string; pending: string; pending_n: string; advances: string }>(sql`
      select coalesce(sum(amount_paise) filter (where status <> 'REJECTED' and category <> ${ADVANCE} ${pay ? sql`` : sql`and category not in (${SALARY}, ${INCENTIVE_PAYMENT}, ${POINTS_PAYOUT})`}), 0) as total,
        coalesce(sum(amount_paise) filter (where status = 'PENDING'), 0) as pending, count(*) filter (where status = 'PENDING') as pending_n,
        coalesce(sum(amount_paise) filter (where category = ${ADVANCE} and status <> 'REJECTED'), 0) as advances
      from expenses where ${inFirms("firm_id", ids)} and to_char(expense_date, 'YYYY-MM') = ${month}`),
    db.execute<{ item: string; model: string | null; qty: string; taxable: string }>(sql`
      select l.description as item, l.model, sum(l.qty) as qty, sum(l.taxable_paise) as taxable from sale_lines l join sales s on s.id = l.sale_id
      where s.kind = 'RETAIL' and s.status = 'FINAL' and ${inFirms("s.firm_id", ids)} and s.invoice_date between ${f.from} and ${f.to}
      group by 1, 2 order by sum(l.taxable_paise) desc limit 8`),
    db.execute<{ id: string; short_name: string; sort_order: number }>(sql`select id, short_name, sort_order from firms order by sort_order`),
  ]);
  const received = await moneyReceivedSummary(ids, f.from, f.to);
  const name = new Map(firmRows.rows.map((r) => [r.id, r.short_name]));
  const shown = firmRows.rows.filter((r) => ids.includes(r.id));
  const sum = (kind: string) => sales.rows.filter((r) => r.kind === kind).reduce((a, r) => a + Number(r.total), 0);
  // Months in the range, and sales per firm per month (retail and interfirm stacked).
  const months: string[] = [];
  for (let m = f.from.slice(0, 7); m <= f.to.slice(0, 7); ) {
    months.push(m);
    const [y, mm] = m.split("-").map(Number);
    m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, "0")}`;
  }
  const byMonth = months.map((m) => {
    const rows = sales.rows.filter((r) => r.month === m);
    return { month: m, retail: rows.filter((r) => r.kind === "RETAIL").reduce((a, r) => a + Number(r.total), 0), interfirm: interfirm ? rows.filter((r) => r.kind === "INTERFIRM").reduce((a, r) => a + Number(r.total), 0) : 0 };
  });
  const byFirm = shown.map((fr) => {
    const rows = sales.rows.filter((r) => r.firm_id === fr.id);
    return { firm: fr.short_name, retail: rows.filter((r) => r.kind === "RETAIL").reduce((a, r) => a + Number(r.total), 0), interfirm: interfirm ? rows.filter((r) => r.kind === "INTERFIRM").reduce((a, r) => a + Number(r.total), 0) : 0 };
  });
  // Net per pair of firms: "Branch 2 owes Main Branch ₹1,53,400".
  const pair = new Map<string, number>();
  for (const b of balances.rows) {
    const [a, c] = [b.seller, b.buyer].sort();
    const k = `${a}|${c}`;
    // Positive: the second firm (c) owes the first (a).
    pair.set(k, (pair.get(k) ?? 0) + (b.seller === a ? Number(b.total) : -Number(b.total)));
  }
  const owed = [...(interfirm ? pair : [])]
    .filter(([, v]) => v !== 0)
    .map(([k, v]) => {
      const [a, c] = k.split("|");
      return v > 0 ? { debtor: name.get(c) ?? "", creditor: name.get(a) ?? "", paise: v } : { debtor: name.get(a) ?? "", creditor: name.get(c) ?? "", paise: -v };
    })
    .sort((x, y) => y.paise - x.paise);
  const stockByFirm = shown.map((fr) => {
    const r = stock.rows.find((x) => x.firm_id === fr.id);
    return { firm: fr.short_name, available: Number(r?.units ?? 0), inTransit: Number(r?.transit_units ?? 0), valuePaise: cost ? Number(r?.value ?? 0) : null };
  });
  return {
    group: !ctx.current,
    firmName: ctx.current?.shortName ?? "All firms",
    cards: {
      retailPaise: sum("RETAIL"),
      interfirmPaise: interfirm ? sum("INTERFIRM") : null,
      unitsSold: Number(units.rows[0]?.n ?? 0),
      unitsAvailable: stockByFirm.reduce((a, s) => a + s.available, 0),
      unitsInTransit: stockByFirm.reduce((a, s) => a + s.inTransit, 0),
      stockValuePaise: cost ? stockByFirm.reduce((a, s) => a + (s.valuePaise ?? 0), 0) : null,
      interfirmOwedPaise: interfirm ? owed.reduce((a, o) => a + o.paise, 0) : null,
      expensesMonthPaise: Number(exp.rows[0]?.total ?? 0),
      expensesPendingPaise: Number(exp.rows[0]?.pending ?? 0),
      expensesPendingCount: Number(exp.rows[0]?.pending_n ?? 0),
      /** Advances given this month (payroll.view only; never part of expenses). */
      advancesMonthPaise: pay ? Number(exp.rows[0]?.advances ?? 0) : null,
      salariesHidden: !pay,
      /** Crane hire in the dates on screen (crane.view): kept apart from sales. */
      crane: can(me, "crane.view") ? await craneIncome(ids, f.from, f.to) : null,
      receivedCashPaise: received.cashPaise,
      receivedUpiPaise: received.upiPaise,
      receivedBankPaise: received.bankPaise,
      balanceDuePaise: received.duePaise,
      balanceDueBills: received.dueBills,
    },
    /** Interfirm amounts (not in the Accountant's login). */
    interfirm,
    byMonth,
    byFirm,
    stockByFirm,
    owed,
    top: top.rows.map((t) => ({ item: t.item, model: t.model, qty: Number(t.qty), taxablePaise: Number(t.taxable) })),
  };
}
export type Dashboard = Awaited<ReturnType<typeof getDashboard>>;

/** Home for dealers: a few numbers for the firm on screen (no costs). */
export async function getDealerHome() {
  await connection();
  const me = await need();
  const ctx = await getFirmContext();
  const ids = ctx.inView;
  const month = todayInIndia().slice(0, 7);
  const r = await db.execute<{ available: string; incoming: string; shipments: string; sales: string; pending: string }>(sql`
    select
      (select count(*) from serial_units where status = 'AVAILABLE' and ${inFirms("firm_id", ids)}) as available,
      (select count(*) from serial_units where status = 'IN_TRANSIT' and ${inFirms("to_firm_id", ids)}) as incoming,
      (select count(distinct sale_id) from serial_units where status = 'IN_TRANSIT' and ${inFirms("to_firm_id", ids)}) as shipments,
      (select count(*) from sales where kind = 'RETAIL' and status = 'FINAL' and ${inFirms("firm_id", ids)} and to_char(invoice_date, 'YYYY-MM') = ${month}) as sales,
      (select count(*) from expenses where status = 'PENDING' and ${inFirms("firm_id", ids)}) as pending`);
  const x = r.rows[0];
  return {
    firm: ctx.current?.shortName ?? "All firms",
    name: me.name,
    available: Number(x.available),
    incoming: Number(x.incoming),
    shipments: Number(x.shipments),
    salesThisMonth: Number(x.sales),
    expensesPending: Number(x.pending),
  };
}
