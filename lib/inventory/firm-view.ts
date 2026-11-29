/**
 * Stock as seen by the firms on screen (one firm, or all of the person's firms in the group view).
 * Used by the Inventory loaders so every list, count, chart and download follows the firm picker.
 */
import "server-only";
import { getTableColumns, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { invItems } from "@/db/schema";
import { getFirmContext } from "@/lib/firm-context";

const ITEM_COLS = Object.values(getTableColumns(invItems))
  .map((c) => c.name)
  .filter((n) => n !== "qty_on_hand" && n !== "avg_cost");

/** `col = any(firm ids)` for raw SQL, e.g. inFirms("d.firm_id", ids). */
export const inFirms = (col: string, ids: string[]): SQL => sql`${sql.raw(col)} = any(${sql.param(ids)}::uuid[])`;

/**
 * inv_items with qty_on_hand / avg_cost replaced by the stock of these firms (Available, and the
 * average cost weighted by quantity), plus qty_in_transit. Use it in place of `inv_items`:
 * sql`from ${itemsInFirms(ids)} i`.
 */
export function itemsInFirms(ids: string[]): SQL {
  const cols = ITEM_COLS.map((c) => `x.${c}`).join(", ");
  return sql`(select ${sql.raw(cols)},
      coalesce(s.qty, 0)::numeric(14,3) as qty_on_hand,
      coalesce(s.transit, 0)::numeric(14,3) as qty_in_transit,
      coalesce(case when s.qty > 0 then round(s.val / s.qty, 4) else s.last_avg end, 0)::numeric(14,4) as avg_cost
    from inv_items x
    left join (
      select item_id, sum(qty_on_hand) as qty, sum(qty_in_transit) as transit, sum(qty_on_hand * avg_cost) as val,
        max(avg_cost) filter (where avg_cost > 0) as last_avg
      from inv_stock where ${inFirms("firm_id", ids)} group by item_id
    ) s on s.item_id = x.id)`;
}

export interface FirmStock {
  qty: string;
  transit: string;
  avg: string;
}

/** Each item's stock in these firms. Items with no stock row are missing (= 0). */
export async function firmStockMap(ids: string[]): Promise<Map<string, FirmStock>> {
  const r = await db.execute<{ id: string; qty: string; transit: string; avg: string }>(sql`select i.id, i.qty_on_hand as qty, i.qty_in_transit as transit, i.avg_cost as avg from ${itemsInFirms(ids)} i`);
  return new Map(r.rows.map((x) => [x.id, { qty: x.qty, transit: x.transit, avg: x.avg }]));
}

/** The firms on screen (for loaders). */
export async function stockView() {
  const ctx = await getFirmContext();
  return { ids: ctx.inView, current: ctx.current, multi: ctx.multi, group: !ctx.current };
}
