/**
 * Firms: the primary firm (where single-firm data lives), adding and changing firms, and each
 * firm's running numbers. Kept free of Next.js imports so scripts and tests can use it.
 */
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { firmFormSchema, type FirmFormInput } from "../lib/firms";
import { financialYear, formatQuoteNo } from "../lib/pricing";
import type { DB, Tx } from "./client";
import { nextInvSeq } from "./inv-master-writer";
import { UserFacingError } from "./quote-writer";
import { DEFAULT_FIRM_ID, firms, settings, type Firm } from "./schema";

export type StockFirm = Pick<Firm, "id" | "code" | "isPrimary" | "purchasePrefix" | "salesPrefix" | "deliveryPrefix" | "expensePrefix">;

/**
 * Makes sure the primary firm exists (from Settings > Organisation profile). Every single-firm
 * record belongs to it. Safe to run any number of times.
 */
export async function ensurePrimaryFirm(db: DB | Tx): Promise<Firm> {
  const [have] = await db.select().from(firms).where(eq(firms.id, DEFAULT_FIRM_ID));
  if (have) return have;
  const [s] = await db.select().from(settings).where(eq(settings.id, 1));
  const code = "HO";
  await db
    .insert(firms)
    .values({
      id: DEFAULT_FIRM_ID,
      code,
      shortName: "Head office",
      legalName: s?.orgName ?? "Head office",
      gstin: s?.orgGstin || null,
      stateCode: s?.orgGstin?.slice(0, 2) || s?.homeStateCode || "27",
      address: s?.orgAddress ?? "",
      phone: s?.orgPhone ?? null,
      email: s?.orgEmail ?? null,
      salesPrefix: code,
      purchasePrefix: s?.invInPrefix ?? `${code}/PUR`,
      deliveryPrefix: `${code}/DN`,
      expensePrefix: `${code}/EXP`,
      isPrimary: true,
      sortOrder: 0,
    })
    .onConflictDoNothing();
  const [row] = await db.select().from(firms).where(eq(firms.id, DEFAULT_FIRM_ID));
  return row;
}

/** The firm to post to: the one given (it must exist and be active), else the primary firm. */
export async function resolveFirm(db: DB | Tx, firmId: string | null | undefined): Promise<Firm> {
  if (!firmId || firmId === DEFAULT_FIRM_ID) return ensurePrimaryFirm(db);
  const [f] = await db.select().from(firms).where(eq(firms.id, firmId));
  if (!f) throw new UserFacingError("That firm could not be found. Please refresh the page.");
  if (!f.isActive) throw new UserFacingError(`${f.shortName} is inactive. Switch it back on in Settings > Firms first.`);
  return f;
}

export async function listFirms(db: DB | Tx, opts: { activeOnly?: boolean } = {}) {
  return db
    .select()
    .from(firms)
    .where(opts.activeOnly ? eq(firms.isActive, true) : undefined)
    .orderBy(asc(firms.sortOrder), asc(firms.shortName));
}

/** Series named by the firm's code: receipts (B2/RCT/...), service visits (B3/SV/...), crane jobs (MB/CRN/...). */
export type CodeSeries = "RCT" | "SV" | "CRN" | "PAY" | "WC";

/** The next number in a firm's series, e.g. "B2/2026-27/0081" (sales), "B2/DN/2026-27/0012" or "B2/RCT/2026-27/0001". */
export async function nextFirmNumber(tx: Tx | DB, firm: StockFirm, series: "SALE" | "PUR" | "DN" | "EXP" | CodeSeries, date: string): Promise<{ no: string; fy: string; seq: number }> {
  const fy = financialYear(new Date(`${date}T00:00:00`));
  const prefix = series === "SALE" ? firm.salesPrefix : series === "PUR" ? firm.purchasePrefix : series === "DN" ? firm.deliveryPrefix : series === "EXP" ? firm.expensePrefix : `${firm.code}/${series}`;
  // Purchases share the "Stock received" counter, so a purchase record and its stock record have one number.
  const key = series === "PUR" ? (firm.isPrimary ? `IN:${fy}` : `${firm.code}:IN:${fy}`) : `${firm.code}:${series}:${fy}`;
  const seq = await nextInvSeq(tx, key);
  return { no: formatQuoteNo(prefix, fy, seq), fy, seq };
}

async function checkUnique(tx: Tx, id: string | null, v: { code: string; gstin?: string | null }) {
  const [clash] = await tx
    .select({ id: firms.id, shortName: firms.shortName })
    .from(firms)
    .where(and(sql`upper(${firms.code}) = ${v.code}`, id ? ne(firms.id, id) : undefined));
  if (clash) throw new UserFacingError(`The code ${v.code} is already used by ${clash.shortName}. Choose another.`);
}

export async function createFirm(db: DB, input: FirmFormInput) {
  const parsed = firmFormSchema.safeParse(input);
  if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check the firm's details.");
  const v = parsed.data;
  return db.transaction(async (tx) => {
    await ensurePrimaryFirm(tx);
    await checkUnique(tx, null, v);
    const [{ max }] = await tx.select({ max: sql<number>`coalesce(max(${firms.sortOrder}), 0)` }).from(firms);
    const [row] = await tx
      .insert(firms)
      .values({ ...v, sortOrder: Number(max) + 1 })
      .returning();
    return row;
  });
}

export async function updateFirm(db: DB, id: string, input: FirmFormInput) {
  const parsed = firmFormSchema.safeParse(input);
  if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Please check the firm's details.");
  const v = parsed.data;
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(firms).where(eq(firms.id, id)).for("update");
    if (!before) throw new UserFacingError("This firm could not be found. Please refresh the page.");
    await checkUnique(tx, id, v);
    if (!v.isActive && before.isActive) {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(firms).where(and(eq(firms.isActive, true), ne(firms.id, id)));
      if (!n) throw new UserFacingError("At least one firm must stay active.");
    }
    const [row] = await tx.update(firms).set(v).where(eq(firms.id, id)).returning();
    return row;
  });
}
