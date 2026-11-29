/**
 * Stock counts (brief section 7): start a count (freezing each item's quantity), save counted
 * quantities as staff go, or discard an open count. Completing a count changes stock, so it
 * lives in stock-writer.ts (`completeCount`). Kept free of Next.js imports.
 */
import { and, asc, eq, sql } from "drizzle-orm";
import { formatQuoteNo, financialYear } from "@/lib/pricing";
import { D, parseQty } from "@/lib/inventory/numbers";
import { todayInIndia } from "@/lib/tickets";
import type { DB, Tx } from "./client";
import { nextInvSeq } from "./inv-master-writer";
import { UserFacingError } from "./quote-writer";
import { resolveFirm } from "./firm-writer";
import { departments, firms, invBatches, invCategories, invCountLines, invCounts, invCountScans, invItemDepartments, invItems, invStock, sales, serialUnits, settings, teamMembers } from "./schema";
import { normalizeSerial } from "../lib/serials";

export interface CountScope {
  /** The firm whose shelf is counted (default: the primary firm). */
  firmId?: string | null;
  categoryId?: string | null;
  deptCode?: string | null;
}

/** Count numbers follow the adjustment prefix: ACDRI/ADJ -> ACDRI/CNT/2026-27/0001. */
export const countPrefix = (adjPrefix: string | null | undefined) => (adjPrefix || "ACDRI/ADJ").replace(/[^/]+$/, "CNT");

export async function startCount(db: DB | Tx, input: CountScope & { doneBy?: string | null }, opts: { today?: string } = {}) {
  const today = opts.today ?? todayInIndia();
  return db.transaction(async (tx) => {
    // Counts start one after another, so two open counts never share an item (or adjust it twice).
    await tx.execute(sql`select pg_advisory_xact_lock(4242102)`);

    const firm = await resolveFirm(tx, input.firmId);
    let label = "All items";
    const where = [sql`(${invItems.isActive} or coalesce(${invStock.qtyOnHand}, 0) > 0)`];
    if (input.categoryId) {
      const [c] = await tx.select({ name: invCategories.name }).from(invCategories).where(eq(invCategories.id, input.categoryId));
      if (!c) throw new UserFacingError("That category could not be found.");
      label = `Category: ${c.name}`;
      where.push(eq(invItems.categoryId, input.categoryId));
    } else if (input.deptCode) {
      const [d] = await tx.select({ name: departments.name }).from(departments).where(eq(departments.code, input.deptCode));
      if (!d) throw new UserFacingError("That department could not be found.");
      label = `Department: ${d.name}`;
      where.push(sql`exists(select 1 from ${invItemDepartments} where ${invItemDepartments.itemId} = ${invItems.id} and ${invItemDepartments.deptCode} = ${input.deptCode})`);
    }
    let doneBy: string | null = null;
    if (input.doneBy) {
      const [m] = await tx.select({ id: teamMembers.id }).from(teamMembers).where(eq(teamMembers.id, input.doneBy));
      if (!m) throw new UserFacingError("That team member could not be found.");
      doneBy = m.id;
    }

    // Lock the items while their quantities are frozen, so nothing moves half-way through.
    const items = await tx
      .select({ id: invItems.id, qty: sql<string>`coalesce(${invStock.qtyOnHand}, 0)::text`, track: invItems.trackBatches })
      .from(invItems)
      .leftJoin(invStock, and(eq(invStock.itemId, invItems.id), eq(invStock.firmId, firm.id)))
      .where(and(...where))
      .orderBy(asc(invItems.id))
      .for("update", { of: invItems });
    if (!items.length) throw new UserFacingError("There are no items to count with this choice.");
    const overlap = await tx.execute<{ count_no: string; names: string[] }>(sql`
      select c.count_no, array_agg(distinct i.name order by i.name) as names
      from ${invCountLines} l join ${invCounts} c on c.id = l.count_id join ${invItems} i on i.id = l.item_id
      where c.status = 'IN_PROGRESS' and c.firm_id = ${firm.id} and l.item_id = any(${sql.param(items.map((i) => i.id))}::uuid[])
      group by c.count_no order by c.count_no`);
    if (overlap.rows.length) {
      const parts = overlap.rows.map((o) => {
        const shown = o.names.slice(0, 5).join(", ");
        return `Count ${o.count_no} is open and already includes ${shown}${o.names.length > 5 ? ` and ${o.names.length - 5} more` : ""}.`;
      });
      throw new UserFacingError(`${parts.join(" ")} Complete or discard it first, or count a different category or department.`);
    }
    const batches = await tx
      .select()
      .from(invBatches)
      .where(sql`${invBatches.firmId} = ${firm.id} and ${invBatches.itemId} = any(${sql.param(items.filter((i) => i.track).map((i) => i.id))}::uuid[]) and ${invBatches.qtyOnHand} > 0`)
      .orderBy(asc(invBatches.id))
      .for("update");

    const [set] = await tx.select({ p: settings.invAdjPrefix }).from(settings).where(eq(settings.id, 1));
    const fy = financialYear(new Date(`${today}T00:00:00`));
    const countNo = firm.isPrimary
      ? formatQuoteNo(countPrefix(set?.p), fy, await nextInvSeq(tx, `CNT:${fy}`))
      : formatQuoteNo(`${firm.code}/CNT`, fy, await nextInvSeq(tx, `${firm.code}:CNT:${fy}`));
    const [count] = await tx.insert(invCounts).values({ firmId: firm.id, countNo, filter: { ...input, firmId: undefined, doneBy: undefined, label }, doneBy }).returning();

    const lines: (typeof invCountLines.$inferInsert)[] = [];
    for (const i of items) {
      const own = batches.filter((b) => b.itemId === i.id);
      // Batch-tracked items are counted batch by batch; with no batch in stock, the item is one line (expected 0).
      if (i.track && own.length) for (const b of own) lines.push({ countId: count.id, itemId: i.id, batchId: b.id, systemQty: b.qtyOnHand });
      else lines.push({ countId: count.id, itemId: i.id, batchId: null, systemQty: i.qty });
    }
    await tx.insert(invCountLines).values(lines);
    return { id: count.id, countNo, lines: lines.length };
  });
}

/** Saves one counted quantity (or clears it with null). Refused once the count is complete. */
export async function saveCountLine(db: DB | Tx, lineId: number, counted: string | null) {
  let value: string | null = null;
  if (counted != null && counted.trim() !== "") {
    value = parseQty(counted);
    if (value == null || D(value).lt(0)) throw new UserFacingError("Please enter a number of 0 or more, e.g. 12 or 2.5.");
  }
  return db.transaction(async (tx) => {
    const [line] = await tx
      .select({ id: invCountLines.id, status: invCounts.status })
      .from(invCountLines)
      .innerJoin(invCounts, eq(invCounts.id, invCountLines.countId))
      .where(eq(invCountLines.id, lineId))
      .for("update", { of: invCounts });
    if (!line) throw new UserFacingError("That line could not be found. Please refresh the page.");
    if (line.status !== "IN_PROGRESS") throw new UserFacingError("This count is complete and can't be changed.");
    await tx
      .update(invCountLines)
      .set({ countedQty: value, countedAt: value == null ? null : new Date() })
      .where(eq(invCountLines.id, lineId));
    return { counted: value };
  });
}

/** Throws away an open count (nothing in stock changes). */
export async function discardCount(db: DB | Tx, countId: string) {
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(invCounts).where(eq(invCounts.id, countId)).for("update");
    if (!c) throw new UserFacingError("That count could not be found.");
    if (c.status !== "IN_PROGRESS") throw new UserFacingError("A completed count can't be discarded. Reverse its stock adjustment instead.");
    await tx.delete(invCounts).where(eq(invCounts.id, countId));
    return { countNo: c.countNo };
  });
}

/**
 * Stock count by scanning (items with serial numbers): records one scan of a unit on the shelf and
 * says what it is: counted (expected here), or unexpected (recorded elsewhere, sold, or unknown).
 * A unit scanned twice in the same count is ignored ("Already scanned"). Nothing in stock changes.
 */
export async function scanUnitForCount(db: DB | Tx, countId: string, text: string, opts: { byName?: string | null } = {}) {
  const serial = normalizeSerial(text);
  if (!serial) throw new UserFacingError("Nothing was read. Try again, or type the serial number.");
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(invCounts).where(eq(invCounts.id, countId)).for("update");
    if (!c) throw new UserFacingError("That count could not be found.");
    if (c.status !== "IN_PROGRESS") throw new UserFacingError("This count is complete and can't be changed.");
    const units = await tx
      .select({ id: serialUnits.id, itemId: serialUnits.itemId, firmId: serialUnits.firmId, status: serialUnits.status, saleId: serialUnits.saleId, item: invItems.name, firm: firms.shortName })
      .from(serialUnits)
      .innerJoin(invItems, eq(invItems.id, serialUnits.itemId))
      .innerJoin(firms, eq(firms.id, serialUnits.firmId))
      .where(eq(serialUnits.serialNo, serial));
    const lineItems = new Set((await tx.select({ itemId: invCountLines.itemId }).from(invCountLines).where(eq(invCountLines.countId, countId))).map((l) => l.itemId));
    const u = units.find((x) => x.firmId === c.firmId && lineItems.has(x.itemId)) ?? units[0];
    const added = await tx.insert(invCountScans).values({ countId, serialNo: serial, unitId: u?.id ?? null, byName: opts.byName ?? null }).onConflictDoNothing().returning({ id: invCountScans.id });
    if (!added.length) return { ok: false as const, duplicate: true, message: `${serial}: Already scanned` };
    if (!u) return { ok: false as const, message: `${serial}: no unit has this serial number (unexpected)` };
    if (u.status === "SOLD") {
      const [s] = await tx.select({ no: sales.invoiceNo }).from(sales).where(eq(sales.id, u.saleId ?? "00000000-0000-0000-0000-000000000000"));
      return { ok: false as const, message: `${serial} is recorded as sold${s?.no ? ` (invoice ${s.no})` : ""}: unexpected here` };
    }
    if (u.firmId !== c.firmId) return { ok: false as const, message: `${serial} is recorded at ${u.firm}: unexpected here` };
    if (u.status === "IN_TRANSIT") return { ok: false as const, message: `${serial} is recorded as in transit: unexpected here` };
    if (!lineItems.has(u.itemId)) return { ok: false as const, message: `${serial} (${u.item}) is not part of this count` };
    return { ok: true as const, message: `${serial} counted (${u.item})` };
  });
}
