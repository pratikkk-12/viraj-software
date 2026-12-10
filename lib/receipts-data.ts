/**
 * Receipts and bank accounts for pages. Bank accounts are shown as "SBI Current ••4417" everywhere;
 * the full number only reaches Settings (bank_accounts.manage) and the invoice PDF's bank block.
 */
import { dueSql } from "@/db/bill-due";
import "server-only";
import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { bankAccounts, craneJobs, firms, receiptLines, receipts, sales } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { need } from "@/lib/auth/guard";
import type { Permission } from "@/lib/auth/permissions";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { inFirms } from "@/lib/inventory/firm-view";
import { bankLabel, MODE_GROUPS, modeInfo, modeLabel, NEW_MODES, type ModeGroup } from "@/lib/payment-modes";
import { addDays, todayInIndia } from "@/lib/tickets";

const UUID = /^[0-9a-f-]{36}$/i;

/** Who may pick a bank account on a payment row (receipts now; salary, advances and crane later). */
export const PAYMENT_ROW_PERMS: Permission[] = ["payments.receive", "payroll.manage"];

/** A firm's active bank accounts for the payment rows: nickname and last 4 digits only. */
export async function bankAccountOptions(firmId: string | null | undefined) {
  await connection();
  const me = await need(PAYMENT_ROW_PERMS);
  if (!firmId || !firmAllowed(me, firmId)) return [];
  const rows = await db.select().from(bankAccounts).where(and(eq(bankAccounts.firmId, firmId), eq(bankAccounts.isActive, true))).orderBy(desc(bankAccounts.printOnInvoice), asc(bankAccounts.nickname));
  return rows.map((a) => ({ id: a.id, label: bankLabel(a) }));
}
export type BankOption = Awaited<ReturnType<typeof bankAccountOptions>>[number];

/** Settings > Firms > Bank accounts: full details, for bank_accounts.manage only. */
export async function bankAccountsForSettings(firmId: string) {
  await connection();
  await need("bank_accounts.manage");
  if (!UUID.test(firmId)) return [];
  const rows = await db.select().from(bankAccounts).where(eq(bankAccounts.firmId, firmId)).orderBy(desc(bankAccounts.isActive), desc(bankAccounts.printOnInvoice), asc(bankAccounts.nickname));
  const used = rows.length ? await db.execute<{ id: string; n: string }>(sql`select bank_account_id as id, count(*) as n from receipt_lines where bank_account_id = any(${sql.param(rows.map((r) => r.id))}::uuid[]) group by 1`) : { rows: [] };
  return rows.map((a) => ({ ...a, label: bankLabel(a), payments: Number(used.rows.find((u) => u.id === a.id)?.n ?? 0) }));
}

/** The firm's "Print on invoice" account, for the invoice PDF's bank details block (full number). */
export async function invoiceBankAccount(firmId: string) {
  const [a] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.firmId, firmId), eq(bankAccounts.printOnInvoice, true), eq(bankAccounts.isActive, true)));
  return a ? { bankName: a.bankName, accountNo: a.accountNo, ifsc: a.ifsc, branch: a.branch, upiId: a.upiId } : null;
}

/** Receipts on a sale, with lines (bank accounts masked). The caller has already checked the sale may be seen. */
export async function receiptsForSale(saleId: string) {
  return receiptsWhere(eq(receipts.saleId, saleId));
}

/** Receipts on a crane job (the caller has checked the job may be seen). */
export async function receiptsForCraneJob(jobId: string) {
  return receiptsWhere(eq(receipts.craneJobId, jobId));
}

async function receiptsWhere(where: SQL) {
  const rs = await db.select().from(receipts).where(where).orderBy(asc(receipts.receivedOn), asc(receipts.createdAt));
  if (!rs.length) return [];
  const ls = await db
    .select({ l: receiptLines, nickname: bankAccounts.nickname, accountNo: bankAccounts.accountNo })
    .from(receiptLines)
    .leftJoin(bankAccounts, eq(bankAccounts.id, receiptLines.bankAccountId))
    .where(inArray(receiptLines.receiptId, rs.map((r) => r.id)))
    .orderBy(asc(receiptLines.lineNo));
  return rs.map((r) => ({
    id: r.id,
    receiptNo: r.receiptNo,
    receivedOn: r.receivedOn,
    totalPaise: r.totalPaise,
    by: r.receivedByName,
    reversed: r.reversedAt ? { at: r.reversedAt.toISOString(), reason: r.reverseReason ?? "", by: r.reversedByName } : null,
    lines: ls
      .filter((x) => x.l.receiptId === r.id)
      .map((x) => ({ mode: x.l.mode, modeLabel: modeLabel(x.l.mode), amountPaise: x.l.amountPaise, bank: x.nickname && x.accountNo ? bankLabel({ nickname: x.nickname, accountNo: x.accountNo }) : null, reference: x.l.reference })),
  }));
}
export type SaleReceipt = Awaited<ReturnType<typeof receiptsForSale>>[number];

// ---- Sales > Payments received -----------------------------------------------------------------------

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function paymentFilters(sp: Record<string, string | string[] | undefined>) {
  await connection();
  await need(["payments.receive", "money.sale_prices"]);
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const today = todayInIndia();
  let from = DATE.test(one("from")) ? one("from") : `${today.slice(0, 7)}-01`;
  let to = DATE.test(one("to")) ? one("to") : today;
  if (from > to) [from, to] = [to, from];
  const mode = [...NEW_MODES, "OLD_BANK", "OLD_CHEQUE"].includes(one("mode")) ? one("mode") : "";
  const bank = UUID.test(one("bank")) ? one("bank") : "";
  return { from, to, mode, bank };
}
export type PaymentFilters = Awaited<ReturnType<typeof paymentFilters>>;

/** Every receipt line in the firms on screen, filtered; totals per mode and per group (Cash, UPI, Bank). */
export async function listPaymentsReceived(f: PaymentFilters) {
  await connection();
  const me = await need(["payments.receive", "money.sale_prices"]);
  const ctx = await getFirmContext();
  const rows = await db.execute<{ receipt_id: string; receipt_no: string; received_on: string; firm: string; sale_id: string | null; crane_job_id: string | null; invoice_no: string | null; customer: string | null; mode: string; amount_paise: string; reference: string | null; nickname: string | null; account_no: string | null; by: string | null }>(sql`
    select r.id as receipt_id, r.receipt_no, r.received_on::text, f.short_name as firm, r.sale_id, r.crane_job_id, coalesce(s.invoice_no, 'crane job ' || cj.job_no) as invoice_no, coalesce(s.buyer->>'name', cj.party_name) as customer,
      l.mode, l.amount_paise, l.reference, b.nickname, b.account_no, r.received_by_name as by
    from receipt_lines l join receipts r on r.id = l.receipt_id join firms f on f.id = r.firm_id
    left join sales s on s.id = r.sale_id left join crane_jobs cj on cj.id = r.crane_job_id left join bank_accounts b on b.id = l.bank_account_id
    where ${inFirms("r.firm_id", ctx.inView)} and r.received_on between ${f.from} and ${f.to} and r.reversed_at is null
      ${f.mode ? sql`and l.mode = ${f.mode}` : sql``} ${f.bank ? sql`and l.bank_account_id = ${f.bank}::uuid` : sql``}
    order by r.received_on desc, r.receipt_no desc, l.line_no limit 2000`);
  const list = rows.rows.map((r) => ({
    receiptId: r.receipt_id,
    receiptNo: r.receipt_no,
    date: r.received_on,
    firm: r.firm,
    saleId: r.sale_id,
    craneJobId: r.crane_job_id,
    billNo: r.invoice_no,
    customer: r.customer,
    mode: r.mode,
    modeLabel: modeLabel(r.mode),
    group: (modeInfo(r.mode)?.group ?? "Bank") as ModeGroup,
    amountPaise: Number(r.amount_paise),
    bank: r.nickname && r.account_no ? bankLabel({ nickname: r.nickname, accountNo: r.account_no }) : null,
    reference: r.reference,
    by: r.by,
  }));
  const byMode = new Map<string, number>();
  for (const l of list) byMode.set(l.mode, (byMode.get(l.mode) ?? 0) + l.amountPaise);
  const banks = await db.select({ id: bankAccounts.id, nickname: bankAccounts.nickname, accountNo: bankAccounts.accountNo, firm: firms.shortName }).from(bankAccounts).innerJoin(firms, eq(firms.id, bankAccounts.firmId)).where(inFirms("bank_accounts.firm_id", ctx.inView)).orderBy(asc(firms.sortOrder), asc(bankAccounts.nickname));
  return {
    firmName: ctx.current?.shortName ?? "All firms",
    rows: list,
    totalPaise: list.reduce((a, l) => a + l.amountPaise, 0),
    byMode: [...byMode].map(([mode, paise]) => ({ mode, label: modeLabel(mode), paise })).sort((a, b) => b.paise - a.paise),
    byGroup: MODE_GROUPS.map((g) => ({ group: g, paise: list.filter((l) => l.group === g).reduce((a, l) => a + l.amountPaise, 0) })),
    banks: banks.map((b) => ({ id: b.id, label: `${bankLabel(b)}${ctx.current ? "" : ` (${b.firm})`}` })),
    canOpenBills: can(me, "sales.create") || can(me, "money.sale_prices"),
    canOpenCrane: can(me, "crane.view") || can(me, "crane.manage"),
  };
}
export type PaymentsReceived = Awaited<ReturnType<typeof listPaymentsReceived>>;

/**
 * Home tiles: "Payments received" this month (Owner and Accounts: payments.receive with the group view)
 * and "Balance due" (people with the dashboard and sale prices). Null when neither is theirs.
 */
export async function moneyHomeTiles() {
  await connection();
  const me = await need();
  const showReceived = can(me, "payments.receive") && can(me, "firms.group_view");
  const showDue = can(me, "dashboard.view") && can(me, "money.sale_prices");
  if (!showReceived && !showDue) return null;
  const ctx = await getFirmContext();
  const today = todayInIndia();
  const m = await moneyReceivedSummary(ctx.inView, `${today.slice(0, 7)}-01`, today);
  return { received: showReceived ? m.cashPaise + m.upiPaise + m.bankPaise : null, due: showDue ? m.duePaise : null, dueBills: m.dueBills };
}

/** Received (Cash / UPI / Bank) in a date range and Balance due from customers, for the dashboard. */
export async function moneyReceivedSummary(ids: string[], from: string, to: string) {
  const [recv, due] = await Promise.all([
    db.execute<{ mode: string; total: string }>(sql`
      select l.mode, sum(l.amount_paise) as total from receipt_lines l join receipts r on r.id = l.receipt_id
      where ${inFirms("r.firm_id", ids)} and r.received_on between ${from} and ${to} and r.sale_id is not null and r.reversed_at is null group by 1`),
    db.execute<{ due: string; bills: string }>(sql`
      select coalesce(sum(d.due), 0) as due, count(*) as bills
      from (select ${dueSql("s")} as due from sales s where s.kind = 'RETAIL' and s.status = 'FINAL' and ${inFirms("s.firm_id", ids)}) d where d.due > 0`),
  ]);
  const group = (g: ModeGroup) => recv.rows.filter((r) => (modeInfo(r.mode)?.group ?? "Bank") === g).reduce((a, r) => a + Number(r.total), 0);
  return { cashPaise: group("Cash"), upiPaise: group("UPI"), bankPaise: group("Bank"), duePaise: Number(due.rows[0]?.due ?? 0), dueBills: Number(due.rows[0]?.bills ?? 0) };
}

// ---- Receipt PDF -----------------------------------------------------------------------------------------

/** One receipt as printed: always the original number and date. Only for people who may see its bill. */
export async function getReceiptView(id: string) {
  await connection();
  const me = await need(["payments.receive", "sales.create", "money.sale_prices"]);
  if (!UUID.test(id)) return null;
  const [r] = await db.select().from(receipts).where(eq(receipts.id, id));
  if (!r || !firmAllowed(me, r.firmId)) return null;
  if (!(can(me, "sales.create") || can(me, "money.sale_prices") || can(me, "payments.receive"))) return null;
  const [[firm], sale, lines] = await Promise.all([
    db.select().from(firms).where(eq(firms.id, r.firmId)),
    r.saleId ? db.select().from(sales).where(eq(sales.id, r.saleId)).then((x) => x[0] ?? null) : Promise.resolve(null),
    receiptsForSaleLines(r.id),
  ]);
  // Balance due after THIS receipt: the bill total minus every receipt up to and including it.
  let balanceAfter: number | null = null;
  if (sale) {
    const [{ n }] = (await db.execute<{ n: string }>(sql`select coalesce(sum(total_paise), 0) as n from receipts where sale_id = ${sale.id} and reversed_at is null and (created_at, id) <= (${r.createdAt.toISOString()}::timestamptz, ${r.id}::uuid)`)).rows;
    balanceAfter = sale.totalPaise - Number(n);
  }
  // Money received for a crane job: the job takes the bill's place (not a GST bill).
  const [job] = r.craneJobId ? await db.select().from(craneJobs).where(eq(craneJobs.id, r.craneJobId)) : [];
  if (job) {
    const [{ n }] = (await db.execute<{ n: string }>(sql`select coalesce(sum(total_paise), 0) as n from receipts where crane_job_id = ${job.id} and reversed_at is null and (created_at, id) <= (${r.createdAt.toISOString()}::timestamptz, ${r.id}::uuid)`)).rows;
    balanceAfter = job.amountPaise - Number(n);
  }
  return {
    receiptNo: r.receiptNo,
    receivedOn: r.receivedOn,
    totalPaise: r.totalPaise,
    by: r.receivedByName,
    firm: { legalName: firm.legalName, gstin: firm.gstin, address: firm.address, phone: firm.phone },
    customer: sale?.buyer ?? (job ? { name: job.partyName, mobile: job.partyMobile, village: job.place } : null),
    billNo: sale?.invoiceNo ?? (job ? `Crane job ${job.jobNo}` : null),
    billDate: sale?.invoiceDate ?? job?.jobDate ?? null,
    billTotalPaise: sale?.totalPaise ?? job?.amountPaise ?? null,
    balanceAfterPaise: balanceAfter,
    lines,
  };
}
export type ReceiptView = NonNullable<Awaited<ReturnType<typeof getReceiptView>>>;

async function receiptsForSaleLines(receiptId: string) {
  const ls = await db
    .select({ l: receiptLines, nickname: bankAccounts.nickname, accountNo: bankAccounts.accountNo })
    .from(receiptLines)
    .leftJoin(bankAccounts, eq(bankAccounts.id, receiptLines.bankAccountId))
    .where(eq(receiptLines.receiptId, receiptId))
    .orderBy(asc(receiptLines.lineNo));
  return ls.map((x) => ({ modeLabel: modeLabel(x.l.mode), amountPaise: x.l.amountPaise, bank: x.nickname && x.accountNo ? bankLabel({ nickname: x.nickname, accountNo: x.accountNo }) : null, reference: x.l.reference }));
}

/** For the "Balance due" Home tile. */
export async function balanceDueCount() {
  await connection();
  const me = await need();
  if (!(can(me, "payments.receive") || can(me, "money.sale_prices"))) return null;
  const ctx = await getFirmContext();
  const s = await moneyReceivedSummary(ctx.inView, addDays(todayInIndia(), -1), todayInIndia());
  return { bills: s.dueBills, paise: s.duePaise };
}
