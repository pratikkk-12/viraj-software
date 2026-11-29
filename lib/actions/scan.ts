"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { unitNotAvailableReason } from "@/db/unit-writer";
import { firms, invItems, serialUnits } from "@/db/schema";
import { allow } from "@/lib/auth/guard";
import { getFirmContext } from "@/lib/firm-context";
import { serialFromScan, unitPath } from "@/lib/serials";
import { UUID_RE } from "@/lib/inventory/uuid";

export type ScanLookup = { ok: true; href: string; message: string } | { ok: false; message: string };

const VIEWERS = ["inventory.view", "warranty.view", "sales.create", "stock.receive", "interfirm.bill"] as const;

/**
 * The standalone Scan: a unit's QR label (its link, or its serial from a barcode scanner) opens the
 * unit page; a bin label opens the item.
 */
export async function lookupScanAction(text: string): Promise<ScanLookup> {
  const g = await allow([...VIEWERS]);
  if (!g.ok) return { ok: false, message: g.message };
  const t = z.string().max(300).parse(text ?? "").trim();
  const item = t.match(/\/inventory\/items\/([0-9a-f-]{36})/i)?.[1];
  if (item && UUID_RE.test(item)) {
    const [i] = await db.select({ id: invItems.id, name: invItems.name }).from(invItems).where(eq(invItems.id, item));
    return i ? { ok: true, href: `/inventory/items/${i.id}`, message: `${i.name}: opening the item` } : { ok: false, message: "This bin label's item no longer exists." };
  }
  const serial = serialFromScan(t);
  if (!serial) return { ok: false, message: "Nothing was read. Try again, or type the serial number." };
  const [u] = await db.select({ id: serialUnits.id }).from(serialUnits).where(eq(serialUnits.serialNo, serial)).limit(1);
  if (!u) return { ok: false, message: `No unit has the serial number ${serial}. Check the label, or type it again.` };
  return { ok: true, href: unitPath(serial), message: `${serial}: opening the unit` };
}

export interface ScannedUnit {
  id: string;
  serialNo: string;
  itemId: string;
  itemName: string;
  model: string | null;
  sellingPricePaise: number | null;
}

/**
 * A unit scanned into a sale (customer or interfirm): only Available units of the firm on screen
 * are accepted. Anything else is refused with the plain reason, e.g.
 * "RT-101 is already sold (invoice B2/2026-27/0081)". The save checks again, with the units locked.
 */
export async function checkUnitForSaleAction(text: string, purpose: "sale" | "interfirm"): Promise<{ ok: true; unit: ScannedUnit; message: string } | { ok: false; message: string }> {
  const g = await allow(purpose === "sale" ? "sales.create" : "interfirm.bill");
  if (!g.ok) return { ok: false, message: g.message };
  const ctx = await getFirmContext();
  if (!ctx.current) return { ok: false, message: "Choose one firm at the top of the screen first." };
  const serial = serialFromScan(z.string().max(300).parse(text ?? ""));
  const rows = await db
    .select({ u: serialUnits, itemName: invItems.name, model: invItems.model, sell: invItems.sellingPricePaise })
    .from(serialUnits)
    .innerJoin(invItems, eq(invItems.id, serialUnits.itemId))
    .where(eq(serialUnits.serialNo, serial));
  if (!rows.length) return { ok: false, message: `No unit has the serial number ${serial}.` };
  // Prefer the one in this firm (the same serial can exist for two different products).
  const pick = rows.find((r) => r.u.firmId === ctx.current!.id && r.u.status === "AVAILABLE") ?? rows[0];
  const why = await unitNotAvailableReason(db, pick.u, ctx.current.id);
  if (why) return { ok: false, message: why };
  return {
    ok: true,
    unit: { id: pick.u.id, serialNo: pick.u.serialNo, itemId: pick.u.itemId, itemName: pick.itemName, model: pick.model, sellingPricePaise: pick.sell },
    message: `${pick.u.serialNo} added (${pick.itemName})`,
  };
}

/** Where a scanned unit is, for the stock count by scanning (no costs, no suppliers). */
export async function whereIsUnitAction(text: string): Promise<{ ok: true; unit: { id: string; serialNo: string; itemName: string; firmId: string; firm: string; status: string } } | { ok: false; message: string }> {
  const g = await allow("inventory.count");
  if (!g.ok) return { ok: false, message: g.message };
  const serial = serialFromScan(z.string().max(300).parse(text ?? ""));
  const [r] = await db
    .select({ id: serialUnits.id, serialNo: serialUnits.serialNo, itemName: invItems.name, firmId: serialUnits.firmId, firm: firms.shortName, status: serialUnits.status })
    .from(serialUnits)
    .innerJoin(invItems, eq(invItems.id, serialUnits.itemId))
    .innerJoin(firms, and(eq(firms.id, serialUnits.firmId)))
    .where(eq(serialUnits.serialNo, serial))
    .limit(1);
  if (!r) return { ok: false, message: `No unit has the serial number ${serial}.` };
  return { ok: true, unit: r };
}
