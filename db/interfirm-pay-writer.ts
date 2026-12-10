/**
 * "Pay Main Branch": a firm pays another for its interfirm bills. The money goes against the open
 * bills oldest first. One transaction saves the payment in the paying firm and one receipt per bill
 * in the receiving firm, linked, with the same reference. Never more than is owed.
 * Free of Next.js imports so scripts and tests can use it.
 */
import { eq, sql } from "drizzle-orm";
import { reportActivity } from "../lib/auth/actor";
import { modeLabel, NEW_MODES, type PaymentMode } from "../lib/payment-modes";
import { formatINRShort } from "../lib/pricing";
import { todayInIndia } from "../lib/tickets";
import { assertOpenMonth, dueSql } from "./bill-due";
import type { DB, Tx } from "./client";
import { nextFirmNumber } from "./firm-writer";
import { once } from "./request-key";
import { UserFacingError } from "./quote-writer";
import { checkPaymentLines } from "./receipt-writer";
import { bankAccounts, firms, interfirmPayments, receiptLines, receipts } from "./schema";

type Conn = DB | Tx;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export interface PayFirmInput {
  payerFirmId: string;
  payeeFirmId: string;
  amountPaise: number;
  mode: PaymentMode;
  fromBankAccountId?: string | null;
  toBankAccountId?: string | null;
  reference?: string | null;
  date?: string | null;
}

/** The open interfirm bills one firm owes another, oldest first, with what is still due on each. */
export async function openInterfirmBills(conn: Conn, payerFirmId: string, payeeFirmId: string, lock = false) {
  // Lock the bills first (paying them), so two payments at once can't both pay the same balance.
  if (lock) await conn.execute(sql`select id from sales where kind = 'INTERFIRM' and status = 'FINAL' and firm_id = ${payeeFirmId} and buyer_firm_id = ${payerFirmId} order by id for update`);
  const r = await conn.execute<{ id: string; invoice_no: string; invoice_date: string; total_paise: string; due: string }>(sql`
    select s.id, s.invoice_no, s.invoice_date::text, s.total_paise, ${dueSql("s")} as due from sales s
    where s.kind = 'INTERFIRM' and s.status = 'FINAL' and s.firm_id = ${payeeFirmId} and s.buyer_firm_id = ${payerFirmId}
    order by s.invoice_date, s.invoice_no`);
  return r.rows.map((x) => ({ id: x.id, invoiceNo: x.invoice_no, invoiceDate: x.invoice_date, totalPaise: Number(x.total_paise), duePaise: Math.max(0, Number(x.due)) })).filter((x) => x.duePaise > 0);
}

/** What the paying firm owes the receiving firm right now. */
export async function owedBetween(conn: Conn, payerFirmId: string, payeeFirmId: string) {
  return (await openInterfirmBills(conn, payerFirmId, payeeFirmId)).reduce((a, b) => a + b.duePaise, 0);
}

export async function payFirm(db: DB, v: PayFirmInput, opts: { by?: { userId?: string | null; name?: string | null }; requestKey?: string | null; today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  const date = v.date?.trim() || today;
  if (!ISO.test(date)) throw new UserFacingError("Please choose the date.");
  if (date > today) throw new UserFacingError("The date can't be in the future.");
  if (v.payerFirmId === v.payeeFirmId) throw new UserFacingError("Please choose the firm being paid.");
  if (!Number.isInteger(v.amountPaise) || v.amountPaise <= 0) throw new UserFacingError("Please enter the amount.");
  if (!NEW_MODES.includes(v.mode)) throw new UserFacingError("Please choose how it was paid.");
  return db.transaction(async (tx) =>
    once(tx, opts.requestKey, "interfirm-pay", async () => {
      const [payer] = await tx.select().from(firms).where(eq(firms.id, v.payerFirmId));
      const [payee] = await tx.select().from(firms).where(eq(firms.id, v.payeeFirmId));
      if (!payer || !payee) throw new UserFacingError("Please choose both firms.");
      await assertOpenMonth(tx, payer.id, date, "This payment");
      await assertOpenMonth(tx, payee.id, date, "This payment");
      // The paying firm's bank account (for anything but cash).
      if (v.mode !== "CASH") {
        if (!v.fromBankAccountId) throw new UserFacingError(`Please choose which ${payer.shortName} bank account it was paid from.`);
        const [a] = await tx.select().from(bankAccounts).where(eq(bankAccounts.id, v.fromBankAccountId));
        if (!a || a.firmId !== payer.id) throw new UserFacingError(`That bank account doesn't belong to ${payer.shortName}.`);
      }
      // The receiving firm's side goes through the normal payment-row checks (its bank account).
      const [line] = await checkPaymentLines(tx, payee.id, [{ mode: v.mode, amountPaise: v.amountPaise, bankAccountId: v.toBankAccountId ?? null, reference: v.reference ?? null }]);
      const bills = await openInterfirmBills(tx, payer.id, payee.id, true);
      const owed = bills.reduce((a, b) => a + b.duePaise, 0);
      if (v.amountPaise > owed) throw new UserFacingError(owed <= 0 ? `${payer.shortName} owes ${payee.shortName} nothing right now.` : `More than owed by ${formatINRShort(v.amountPaise - owed)}. ${payer.shortName} owes ${payee.shortName} ${formatINRShort(owed)}.`);
      let left = v.amountPaise;
      const paid: { saleId: string; invoiceNo: string; amountPaise: number }[] = [];
      for (const b of bills) {
        if (left <= 0) break;
        const amt = Math.min(left, b.duePaise);
        paid.push({ saleId: b.id, invoiceNo: b.invoiceNo, amountPaise: amt });
        left -= amt;
      }
      const num = await nextFirmNumber(tx, payer, "PAY", date);
      const [pay] = await tx
        .insert(interfirmPayments)
        .values({ payerFirmId: payer.id, payeeFirmId: payee.id, paymentNo: num.no, paidOn: date, amountPaise: v.amountPaise, mode: v.mode, fromBankAccountId: v.mode === "CASH" ? null : v.fromBankAccountId ?? null, toBankAccountId: line.bankAccountId ?? null, reference: line.reference ?? null, bills: paid, createdByName: opts.by?.name ?? null })
        .returning();
      const receiptNos: string[] = [];
      for (const p of paid) {
        const rn = await nextFirmNumber(tx, payee, "RCT", date);
        const [r] = await tx.insert(receipts).values({ firmId: payee.id, receiptNo: rn.no, receivedOn: date, saleId: p.saleId, totalPaise: p.amountPaise, receivedByName: opts.by?.name ?? null, createdBy: opts.by?.userId ?? null, interfirmPaymentId: pay.id }).returning();
        await tx.insert(receiptLines).values({ receiptId: r.id, lineNo: 1, mode: line.mode, amountPaise: p.amountPaise, bankAccountId: line.bankAccountId ?? null, reference: line.reference ?? `${num.no} from ${payer.shortName}` });
        receiptNos.push(rn.no);
      }
      await reportActivity(tx, { area: "Interfirm", action: "paid", summary: `${payer.shortName} paid ${payee.shortName} ${formatINRShort(v.amountPaise)} (${modeLabel(v.mode)}, ${num.no}) for ${paid.map((p) => p.invoiceNo).join(", ")}`, entityType: "interfirm_payment", entityId: pay.id });
      return { id: pay.id, paymentNo: num.no, bills: paid, receiptNos, owedAfterPaise: owed - v.amountPaise };
    }),
  );
}
