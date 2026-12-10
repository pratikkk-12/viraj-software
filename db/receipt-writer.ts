/**
 * Receipts: money received on a bill, in one or more payment modes (Cash + UPI + RTGS + NEFT).
 *
 * - A receipt has its own number in the firm's series (B2/RCT/2026-27/0001) and one line per mode.
 * - The bill row is locked (SELECT ... FOR UPDATE) and its receipts are added up in the same
 *   transaction, so two people receiving the last balance at once can never go over the bill total.
 * - Every save carries a request key (once()): a double click makes one receipt.
 * - Receipts are never edited (corrections are a future module).
 * Free of Next.js imports so scripts and tests can use it.
 */
import { assertOpenMonth, saleDue } from "./bill-due";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { linesTotal, modeLabel, paymentLinesProblem, type PaymentLine } from "../lib/payment-modes";
import { formatINRShort } from "../lib/pricing";
import { todayInIndia } from "../lib/tickets";
import type { DB, Tx } from "./client";
import { nextFirmNumber, type StockFirm } from "./firm-writer";
import { once } from "./request-key";
import { UserFacingError } from "./quote-writer";
import { bankAccounts, firms, receiptLines, receipts, salePayments, sales } from "./schema";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export interface ReceiptInput {
  lines: PaymentLine[];
  receivedOn?: string | null;
}

export interface ReceiptBy {
  userId?: string | null;
  name?: string | null;
}

/** What has been received on a sale so far (inside the caller's transaction). */
export async function receivedOnSale(conn: DB | Tx, saleId: string): Promise<number> {
  const [{ n }] = await conn.select({ n: sql<string>`coalesce(sum(${receipts.totalPaise}), 0)` }).from(receipts).where(and(eq(receipts.saleId, saleId), isNull(receipts.reversedAt)));
  return Number(n);
}

/** Checks the rows (modes, bank accounts of this firm, references) and returns them cleaned. */
export async function checkPaymentLines(tx: Tx, firmId: string, lines: PaymentLine[]): Promise<PaymentLine[]> {
  if (!lines.length) throw new UserFacingError("Please add the payment.");
  if (lines.length > 10) throw new UserFacingError("At most 10 payment rows at a time.");
  const problem = paymentLinesProblem(lines);
  if (problem) throw new UserFacingError(problem);
  const ids = [...new Set(lines.map((l) => l.bankAccountId).filter((x): x is string => !!x))];
  if (ids.length) {
    if (!ids.every((id) => /^[0-9a-f-]{36}$/i.test(id))) throw new UserFacingError("That bank account could not be found. Please refresh the page.");
    const accs = await tx.select().from(bankAccounts).where(inArray(bankAccounts.id, ids));
    for (const id of ids) {
      const a = accs.find((x) => x.id === id);
      if (!a || a.firmId !== firmId) throw new UserFacingError("That bank account doesn't belong to this firm. Please choose one of its accounts.");
      if (!a.isActive) throw new UserFacingError(`${a.nickname} is switched off. Please choose another bank account.`);
    }
  }
  return lines.map((l) => ({ mode: l.mode, amountPaise: l.amountPaise, bankAccountId: l.bankAccountId || null, reference: l.reference?.trim() || null }));
}

/** "Only ₹18,000 is due on this bill" (or fully paid). */
export function overpaidMessage(duePaise: number, what = "bill") {
  return duePaise <= 0 ? `Nothing is due on this ${what}: it is fully paid.` : `Only ${formatINRShort(duePaise)} is due on this ${what}.`;
}

/**
 * Posts one receipt for a bill whose row the caller has ALREADY LOCKED. `duePaise` is what is still
 * due before this receipt (worked out inside the same transaction).
 */
export async function postReceipt(
  tx: Tx,
  bill: { firm: StockFirm; saleId?: string | null; craneJobId?: string | null; duePaise: number; what?: string; label: string; area?: string },
  input: ReceiptInput,
  opts: { by?: ReceiptBy; today?: string; at?: Date } = {},
) {
  const today = opts.today ?? todayInIndia();
  const receivedOn = input.receivedOn || today;
  if (!ISO.test(receivedOn)) throw new UserFacingError("Please enter the date the money was received.");
  if (receivedOn > today) throw new UserFacingError("The payment date can't be in the future.");
  await assertOpenMonth(tx, bill.firm.id, receivedOn, "This payment");
  const lines = await checkPaymentLines(tx, bill.firm.id, input.lines);
  const total = linesTotal(lines);
  if (total > bill.duePaise) throw new UserFacingError(overpaidMessage(bill.duePaise, bill.what));
  const num = await nextFirmNumber(tx, bill.firm, "RCT", receivedOn);
  const [r] = await tx
    .insert(receipts)
    .values({ firmId: bill.firm.id, receiptNo: num.no, receivedOn, saleId: bill.saleId ?? null, craneJobId: bill.craneJobId ?? null, totalPaise: total, receivedByName: opts.by?.name ?? null, createdBy: opts.by?.userId ?? null, ...(opts.at ? { createdAt: opts.at } : {}) })
    .returning();
  await tx.insert(receiptLines).values(lines.map((l, n) => ({ receiptId: r.id, lineNo: n + 1, mode: l.mode, amountPaise: l.amountPaise, bankAccountId: l.bankAccountId ?? null, reference: l.reference ?? null })));
  await reportActivity(tx, { area: bill.area ?? "Sales", action: "payment", summary: `Receipt ${num.no}: ${formatINRShort(total)} on ${bill.label} (${lines.map((l) => modeLabel(l.mode)).join(" + ")})`, entityType: "receipt", entityId: r.id });
  return { id: r.id, receiptNo: num.no, totalPaise: total, duePaise: bill.duePaise - total };
}

/** "Receive payment" on a customer sale: one receipt, never more than what is due. */
export async function receiveSalePayment(db: DB | Tx, saleId: string, input: ReceiptInput, opts: { by?: ReceiptBy; requestKey?: string | null; today?: string; at?: Date } = {}) {
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "receive-payment", async () => {
      const [s] = await tx.select().from(sales).where(eq(sales.id, saleId)).for("update");
      if (!s || s.kind !== "RETAIL" || s.status !== "FINAL") throw new UserFacingError("This bill could not be found.");
      const [firm] = await tx.select().from(firms).where(eq(firms.id, s.firmId));
      const due = await saleDue(tx, s.id);
      return postReceipt(tx, { firm, saleId: s.id, duePaise: due, label: s.invoiceNo ?? "the bill" }, input, opts);
    }),
  );
}

/**
 * Moves the old one-line payments (before split payments) into receipts with one line each. The old
 * "bank" mode becomes "Bank transfer (old entry)" with no bank account. Safe to run any number of
 * times: each old payment is moved once (receipts.legacy_payment_id).
 */
export async function moveOldPayments(db: DB) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(4242311)`);
    const old = await tx
      .select({ p: salePayments })
      .from(salePayments)
      .where(sql`not exists (select 1 from receipts r where r.legacy_payment_id = ${salePayments.id})`)
      .orderBy(asc(salePayments.receivedOn), asc(salePayments.createdAt));
    const MODE: Record<string, string> = { CASH: "CASH", UPI: "UPI", BANK: "OLD_BANK", CHEQUE: "OLD_CHEQUE" };
    const firmCache = new Map<string, typeof firms.$inferSelect>();
    for (const { p } of old) {
      let firm = firmCache.get(p.firmId);
      if (!firm) {
        [firm] = await tx.select().from(firms).where(eq(firms.id, p.firmId));
        firmCache.set(p.firmId, firm);
      }
      const num = await nextFirmNumber(tx, firm, "RCT", p.receivedOn);
      const [r] = await tx
        .insert(receipts)
        .values({ firmId: p.firmId, receiptNo: num.no, receivedOn: p.receivedOn, saleId: p.saleId, totalPaise: p.amountPaise, receivedByName: p.createdByName, legacyPaymentId: p.id, createdAt: p.createdAt })
        .returning();
      await tx.insert(receiptLines).values({ receiptId: r.id, lineNo: 1, mode: MODE[p.mode] ?? "OLD_BANK", amountPaise: p.amountPaise, bankAccountId: null, reference: p.reference });
    }
    return { moved: old.length };
  });
}

/** Receipts of a sale with their lines (for writers and tests; pages use lib/receipts-data.ts). */
export async function receiptsOfSale(conn: DB | Tx, saleId: string) {
  const rs = await conn.select().from(receipts).where(eq(receipts.saleId, saleId)).orderBy(asc(receipts.createdAt));
  const ls = rs.length ? await conn.select().from(receiptLines).where(and(inArray(receiptLines.receiptId, rs.map((r) => r.id)))).orderBy(asc(receiptLines.lineNo)) : [];
  return rs.map((r) => ({ ...r, lines: ls.filter((l) => l.receiptId === r.id) }));
}
