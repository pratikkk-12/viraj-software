/** Claims to the maker, for pages (warranty.claims only: makers and part costs are restricted like suppliers). */
import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { firms, invItems, invSuppliers, serviceVisits, warrantyClaims } from "@/db/schema";
import { can } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import { need } from "@/lib/auth/guard";
import { firmAllowed, getFirmContext } from "@/lib/firm-context";
import { todayInIndia } from "@/lib/tickets";

export const CLAIM_STATUS: Record<string, string> = { DRAFT: "Draft", SENT: "Sent", SETTLED: "Settled" };

export async function listClaims() {
  await connection();
  await need(["warranty.claims"]);
  const ctx = await getFirmContext();
  if (!ctx.inView.length) return [];
  const rows = await db
    .select({ c: warrantyClaims, firm: firms.shortName, maker: invSuppliers.name, item: invItems.name })
    .from(warrantyClaims)
    .innerJoin(firms, eq(firms.id, warrantyClaims.firmId))
    .leftJoin(invSuppliers, eq(invSuppliers.id, warrantyClaims.supplierId))
    .leftJoin(invItems, eq(invItems.id, warrantyClaims.itemId))
    .where(inArray(warrantyClaims.firmId, ctx.inView))
    .orderBy(desc(warrantyClaims.createdAt));
  return rows.map((r) => ({ id: r.c.id, claimNo: r.c.claimNo, date: r.c.claimDate, firm: r.firm, maker: r.maker, item: r.item, serialNo: r.c.serialNo, status: r.c.status, statusLabel: CLAIM_STATUS[r.c.status] ?? r.c.status, costPaise: r.c.totalCostPaise, creditPaise: r.c.creditPaise }));
}

/** One claim (the PDF uses the same). */
export async function getClaim(id: string, me?: CurrentUser) {
  await connection();
  const who = me ?? (await need(["warranty.claims"]));
  if (!can(who, "warranty.claims") || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await db
    .select({ c: warrantyClaims, firm: firms, maker: invSuppliers, item: invItems.name, model: invItems.model, visitNo: serviceVisits.visitNo })
    .from(warrantyClaims)
    .innerJoin(firms, eq(firms.id, warrantyClaims.firmId))
    .innerJoin(serviceVisits, eq(serviceVisits.id, warrantyClaims.visitId))
    .leftJoin(invSuppliers, eq(invSuppliers.id, warrantyClaims.supplierId))
    .leftJoin(invItems, eq(invItems.id, warrantyClaims.itemId))
    .where(eq(warrantyClaims.id, id));
  if (!r || !firmAllowed(who, r.c.firmId)) return null;
  return { ...r.c, firm: r.firm, maker: r.maker, item: r.item, model: r.model, visitNo: r.visitNo, statusLabel: CLAIM_STATUS[r.c.status] ?? r.c.status };
}
export type ClaimDetail = NonNullable<Awaited<ReturnType<typeof getClaim>>>;

/** Warranty page tiles: claims open and claimed this year (₹), for warranty.claims only. */
export async function claimTiles() {
  const me = await need(["warranty.view", "warranty.claims"]);
  if (!can(me, "warranty.claims")) return null;
  const ctx = await getFirmContext();
  if (!ctx.inView.length) return null;
  const t = todayInIndia();
  const fyStart = `${Number(t.slice(5, 7)) >= 4 ? t.slice(0, 4) : Number(t.slice(0, 4)) - 1}-04-01`;
  const [{ open, year }] = await db
    .select({ open: sql<number>`count(*) filter (where ${warrantyClaims.status} <> 'SETTLED')::int`, year: sql<string>`coalesce(sum(${warrantyClaims.totalCostPaise}) filter (where ${warrantyClaims.claimDate} >= ${fyStart}), 0)` })
    .from(warrantyClaims)
    .where(and(inArray(warrantyClaims.firmId, ctx.inView)));
  return { open, yearPaise: Number(year) };
}
