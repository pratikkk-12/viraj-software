/**
 * Firms' bank accounts (Settings > Firms > Bank accounts). Added, changed and switched off; never
 * deleted, so receipts always keep the account they named. At most one per firm is printed on
 * invoices: choosing another one moves the mark. Free of Next.js imports (scripts and tests use it).
 */
import { and, eq, ne } from "drizzle-orm";
import type { DB, Tx } from "./client";
import { UserFacingError } from "./quote-writer";
import { bankAccounts, firms } from "./schema";

export interface BankAccountInput {
  nickname: string;
  bankName: string;
  accountNo: string;
  ifsc: string;
  branch?: string | null;
  upiId?: string | null;
  printOnInvoice?: boolean;
  isActive?: boolean;
}

export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const UPI_REGEX = /^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9.]{1,}$/;

export function cleanBankAccount(v: BankAccountInput) {
  const nickname = v.nickname.trim().replace(/\s+/g, " ");
  if (nickname.length < 2 || nickname.length > 40) throw new UserFacingError("Please give the account a short name, e.g. SBI Current.");
  const bankName = v.bankName.trim().replace(/\s+/g, " ");
  if (bankName.length < 2 || bankName.length > 80) throw new UserFacingError("Please enter the bank's name.");
  const accountNo = v.accountNo.replace(/[\s-]/g, "");
  if (!/^\d{6,20}$/.test(accountNo)) throw new UserFacingError("The account number should have 6 to 20 digits.");
  const ifsc = v.ifsc.trim().toUpperCase();
  if (!IFSC_REGEX.test(ifsc)) throw new UserFacingError("The IFSC doesn't look right (example: SBIN0001234).");
  const upiId = v.upiId?.trim() || null;
  if (upiId && !UPI_REGEX.test(upiId)) throw new UserFacingError("The UPI ID doesn't look right (example: viraj@sbi).");
  const branch = v.branch?.trim().slice(0, 80) ?? "";
  return { nickname, bankName, accountNo, ifsc, upiId, branch, printOnInvoice: !!v.printOnInvoice, isActive: v.isActive ?? true };
}

/** Adds (id null) or changes a bank account of a firm. */
export async function saveBankAccount(db: DB, firmId: string, id: string | null, input: BankAccountInput) {
  const v = cleanBankAccount(input);
  if (v.printOnInvoice && !v.isActive) throw new UserFacingError("A switched-off account can't be printed on invoices.");
  return db.transaction(async (tx) => {
    const [firm] = await tx.select({ id: firms.id }).from(firms).where(eq(firms.id, firmId));
    if (!firm) throw new UserFacingError("That firm could not be found. Please refresh the page.");
    if (id) {
      const [before] = await tx.select().from(bankAccounts).where(eq(bankAccounts.id, id)).for("update");
      if (!before || before.firmId !== firmId) throw new UserFacingError("That bank account could not be found. Please refresh the page.");
    }
    // Only one printed account per firm: the new choice takes the mark.
    if (v.printOnInvoice) await tx.update(bankAccounts).set({ printOnInvoice: false }).where(and(eq(bankAccounts.firmId, firmId), id ? ne(bankAccounts.id, id) : undefined));
    const [row] = id
      ? await tx.update(bankAccounts).set(v).where(eq(bankAccounts.id, id)).returning()
      : await tx.insert(bankAccounts).values({ ...v, firmId }).returning();
    return row;
  });
}

/** Switch an account off (it stays on old receipts) or back on. */
export async function setBankAccountActive(db: DB | Tx, id: string, active: boolean) {
  const [row] = await db
    .update(bankAccounts)
    .set(active ? { isActive: true } : { isActive: false, printOnInvoice: false })
    .where(eq(bankAccounts.id, id))
    .returning();
  if (!row) throw new UserFacingError("That bank account could not be found. Please refresh the page.");
  return row;
}
