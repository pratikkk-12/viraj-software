/**
 * The Accountant's login (Settings > Accountant view): costs at the Owner's % (rounded to the rupee,
 * totals = quantity × that unit cost), real costs for everyone else, nothing adjusted ever saved or
 * put on bills, GST, CA or statements, view only, and only the Owner sees and changes the %.
 */
import fs from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import type { CurrentUser } from "@/lib/auth/current-user";
import { VIRAJ_MODULES } from "@/scripts/demo-data";
import { testDb } from "./helpers";
import { dealerUser, freshVirajData } from "./viraj-helpers";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
let current: CurrentUser | null = null;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));

afterAll(async () => {
  await pool.end();
});

const as = (role: string) => {
  current = dealerUser(role, "all", VIRAJ_MODULES);
};
/** Real unit cost (rupees) × (1 + pct), rounded to the rupee. */
const up = (unit: string | number, pct: number) => Math.round(Number(unit) * (1 + pct / 100));
const valueAt = (qty: string | number, unitRupees: number) => Math.round(Number(qty) * unitRupees * 100);
const refusedMsg = /^(You don't have permission to|You can only do this in your own departments)/;
const isForbidden = (e: unknown) => (e as { digest?: string })?.digest === "NEXT_HTTP_ERROR_FALLBACK;403";
const setPct = async (pct: number) => db.update(s.settings).set({ accountantCostPct: pct.toFixed(2) }).where(eq(s.settings.id, 1));

describe.skipIf(skip)("Accountant view: adjusted costs", () => {
  const I = () => import("@/lib/inventory-data");

  beforeAll(async () => {
    await freshVirajData(db);
    await setPct(10);
  }, 180_000);

  it("the Accountant sees cost × 1.10 rounded to the rupee, and his totals are that unit cost × quantity", async () => {
    const { listInvItems, getInvItem, getInvOverview, getItemHistory } = await I();
    as("Owner");
    const real = await listInvItems();
    as("Accountant");
    const mine = await listInvItems();
    const withStock = real.filter((r) => Number(r.qty) > 0 && Number(r.avgCost) > 0);
    expect(withStock.length).toBeGreaterThan(3);
    for (const r of withStock) {
      const m = mine.find((x) => x.id === r.id)!;
      expect(Number(m.avgCost), r.name).toBe(up(r.avgCost, 10));
      expect(m.valuePaise, r.name).toBe(valueAt(r.qty, up(r.avgCost, 10)));
      expect(m.qty).toBe(r.qty); // quantities stay real
    }
    // The overview's stock value is the sum of his rows (worked out in SQL at the same rate).
    const ov = await getInvOverview();
    expect(ov.cards.valuePaise).toBe(mine.reduce((a, r) => a + (r.valuePaise ?? 0), 0));
    as("Owner");
    expect((await getInvOverview()).cards.valuePaise).toBe(real.reduce((a, r) => a + (r.valuePaise ?? 0), 0));

    // One product: purchase rate, average cost, value, per firm, and its history.
    const pick = withStock[0];
    const owner = (await getInvItem(pick.id))!;
    const ownerHist = await getItemHistory(pick.id);
    as("Accountant");
    const acc = (await getInvItem(pick.id))!;
    expect(Number(acc.item.avgCost)).toBe(up(owner.item.avgCost, 10));
    if (owner.item.lastPurchaseRate) expect(Number(acc.item.lastPurchaseRate)).toBe(up(owner.item.lastPurchaseRate, 10));
    expect(acc.item.valuePaise).toBe(valueAt(owner.item.qtyOnHand, up(owner.item.avgCost, 10)));
    for (const f of acc.byFirm) expect(f.valuePaise).toBe(valueAt(f.qty, Number(f.avgCost)));
    expect(acc.prices).toEqual([]); // supplier names and rates: not his
    const hist = await getItemHistory(pick.id);
    expect(hist.length).toBe(ownerHist.length);
    for (const [k, h] of hist.entries()) {
      const o = ownerHist[k];
      expect(Number(h.unitCost)).toBe(up(o.unitCost, 10));
      expect(Math.abs(h.valuePaise ?? NaN)).toBe(valueAt(Number(o.qtyIn) || Number(o.qtyOut), up(o.unitCost, 10)));
    }
  });

  it("the dashboard: his stock value is quantity × the rounded unit cost per firm, and no interfirm amounts", async () => {
    const { getDashboard } = await import("@/lib/dealer-data");
    const f = { from: "2000-01-01", to: "2100-01-01" };
    as("Accountant");
    const acc = await getDashboard(f);
    // The firms on his screen.
    const shown = acc.stockByFirm.map((x) => x.firm);
    const rows = (await db.execute<{ qty: string; avg: string }>(sql`select st.qty_on_hand as qty, st.avg_cost as avg from inv_stock st join firms f on f.id = st.firm_id where f.short_name = any(${sql.param(shown)}::text[])`)).rows;
    const expected = rows.reduce((a, r) => a + valueAt(r.qty, up(r.avg, 10)), 0);
    const real = rows.reduce((a, r) => a + Math.round(Number(r.qty) * Number(r.avg) * 100), 0);
    expect(acc.cards.stockValuePaise).toBe(expected);
    expect(acc.interfirm).toBe(false);
    expect(acc.cards.interfirmPaise).toBeNull();
    expect(acc.owed).toEqual([]);
    expect(acc.byMonth.every((m) => m.interfirm === 0)).toBe(true);
    as("Owner");
    const own = await getDashboard(f);
    expect(own.cards.stockValuePaise).toBe(real);
    expect(own.cards.retailPaise).toBe(acc.cards.retailPaise); // sales stay real
    expect(own.cards.unitsAvailable).toBe(acc.cards.unitsAvailable);
  });

  it("a serial number: purchase rate at his rate, interfirm rates left out", async () => {
    const { getUnitPage } = await import("@/lib/units-data");
    const [raw] = (await db.execute<{ serial_no: string; cost_paise: string }>(sql`
      select u.serial_no, u.cost_paise from serial_units u where u.cost_paise > 0
        and exists (select 1 from unit_events e where e.unit_id = u.id and e.kind like 'INTERFIRM%') limit 1`)).rows;
    const u = { serial_no: raw.serial_no, cost_paise: Number(raw.cost_paise) };
    expect(u).toBeTruthy();
    as("Accountant");
    const acc = (await getUnitPage(u.serial_no)).units[0];
    expect(acc.costPaise).toBe(up(u.cost_paise / 100, 10) * 100);
    for (const e of acc.timeline) {
      if (e.kind.startsWith("INTERFIRM")) expect(e.restricted?.ratePaise).toBeUndefined();
    }
    as("Owner");
    expect((await getUnitPage(u.serial_no)).units[0].costPaise).toBe(u.cost_paise);
  });

  it("Owner, Accounts and CA see the real costs on the same pages", async () => {
    const { listInvItems } = await I();
    const { firmStockMap, stockView } = await import("@/lib/inventory/firm-view");
    for (const role of ["Owner", "Accounts", "CA"]) {
      as(role);
      // The stock as saved, for the firms on their screen.
      const real = await firmStockMap((await stockView()).ids);
      const rows = await listInvItems();
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) expect(r.avgCost, `${role} ${r.name}`).toBe(real.get(r.id)?.avg ?? "0");
    }
  });

  it("setting 15% changes his numbers straight away; 0 shows the real costs; every change is logged; only the Owner may", async () => {
    const { setAccountantCostPctAction } = await import("@/lib/actions/accountant-view");
    const { getAccountantViewSettings } = await import("@/lib/firms-data");
    const { listInvItems } = await I();
    as("Owner");
    const real = (await listInvItems()).filter((r) => Number(r.avgCost) > 0);
    expect((await setAccountantCostPctAction("15")).ok).toBe(true);
    as("Accountant");
    let mine = await listInvItems();
    for (const r of real) expect(Number(mine.find((x) => x.id === r.id)!.avgCost)).toBe(up(r.avgCost, 15));
    // Refused for everyone but the Owner (Admin and Accounts included), and out of range is refused.
    for (const role of ["Accountant", "Accounts", "Admin", "CA", "Branch manager"]) {
      as(role);
      const r = await setAccountantCostPctAction("20");
      expect(r.ok, role).toBe(false);
      await expect(getAccountantViewSettings()).rejects.toSatisfy(isForbidden);
    }
    as("Owner");
    expect((await setAccountantCostPctAction("51")).ok).toBe(false);
    expect((await setAccountantCostPctAction("-1")).ok).toBe(false);
    expect((await setAccountantCostPctAction("12.5")).ok).toBe(true);
    expect((await setAccountantCostPctAction("0")).ok).toBe(true);
    as("Accountant");
    mine = await listInvItems();
    for (const r of real) {
      const m = mine.find((x) => x.id === r.id)!;
      expect(m.avgCost).toBe(r.avgCost);
      expect(m.valuePaise).toBe(r.valuePaise);
    }
    as("Owner");
    const log = await getAccountantViewSettings();
    expect(log.pct).toBe(0);
    expect(log.changes.slice(0, 3).map((c) => [c.oldPct, c.newPct])).toEqual([[12.5, 0], [15, 12.5], [10, 15]]);
    expect(log.changes[0].byName).toBe("Test Owner");
    // The Settings tab is the Owner's alone.
    const { SETTINGS_TABS } = await import("@/lib/settings-tabs");
    const { DEALER_ROLES } = await import("@/lib/auth/permissions");
    const tab = SETTINGS_TABS.find((t) => t.href === "/settings/accountant")!;
    expect(DEALER_ROLES.filter((r) => tab.perms.some((p) => r.permissions.includes(p))).map((r) => r.name)).toEqual(["Owner"]);
    await setPct(10);
  });

  it("the Accountant can't open CA exports, GST and e-invoice or e-way bill files, supplier bills or interfirm bills, by link or download", async () => {
    as("Accountant");
    const call = async (file: string, url: string, params: Record<string, string> = {}) => {
      const mod = (await import(/* @vite-ignore */ path.resolve(__dirname, "../app/api", file))) as { GET: (r: Request, c: unknown) => Promise<Response> };
      return (await mod.GET(new Request(`http://localhost${url}`), { params: Promise.resolve(params) })).status;
    };
    const firms = await db.select().from(s.firms);
    expect(await call("ca/export/route.ts", "/api/ca/export?firm=all&from=2025-04-01&to=2027-03-31")).toBe(403);
    expect(await call("statements/route.tsx", `/api/statements?a=${firms[0].id}&b=${firms[1].id}`)).toBe(403);
    const [interfirm] = await db.select({ id: s.sales.id }).from(s.sales).where(sql`${s.sales.kind} = 'INTERFIRM' and ${s.sales.status} = 'FINAL'`).limit(1);
    expect(interfirm).toBeTruthy();
    expect(await call("sales/[id]/pdf/route.tsx", `/api/sales/${interfirm.id}/pdf`, { id: interfirm.id })).toBe(404);
    const { getInvoiceView } = await import("@/lib/sales-data");
    expect(await getInvoiceView(interfirm.id)).toBeNull();
    const [bill] = await db.select({ id: s.files.id }).from(s.files).where(eq(s.files.kind, "BILL")).limit(1);
    if (bill) expect(await call("files/[id]/route.ts", `/api/files/${bill.id}`, { id: bill.id })).toBe(403);
    expect(await call("inventory/reorder/excel/route.ts", "/api/inventory/reorder/excel?supplier=&lines=")).toBe(403);
    expect(await call("inventory/reorder/pdf/route.tsx", "/api/inventory/reorder/pdf?supplier=&lines=")).toBe(403);
    const { getPurchase, listPurchases } = await import("@/lib/units-data");
    const [pur] = await db.select({ id: s.purchases.id }).from(s.purchases).limit(1);
    await expect(getPurchase(pur.id)).rejects.toSatisfy(isForbidden);
    await expect(listPurchases()).rejects.toSatisfy(isForbidden);
    const { downloadEinvFileAction } = await import("@/lib/actions/einvoice");
    const { downloadEwbFileAction } = await import("@/lib/actions/ewaybill");
    for (const r of [await downloadEinvFileAction([interfirm.id]), await downloadEwbFileAction([interfirm.id])]) expect((r as { message?: string }).message).toMatch(refusedMsg);
    // Retail bills stay as printed (real selling prices), for him as for the Owner.
    const [retail] = await db.select({ id: s.sales.id }).from(s.sales).where(sql`${s.sales.kind} = 'RETAIL' and ${s.sales.status} = 'FINAL'`).limit(1);
    const accBill = await getInvoiceView(retail.id);
    as("Owner");
    expect(accBill).toEqual(await getInvoiceView(retail.id));
  });

  it("no adjusted number is ever saved", async () => {
    const snapshot = async () =>
      (await db.execute(sql`select
        (select coalesce(sum(avg_cost), 0) from inv_stock) as a, (select coalesce(sum(avg_cost), 0) from inv_items) as b,
        (select coalesce(sum(coalesce(last_purchase_rate, 0)), 0) from inv_items) as c, (select coalesce(sum(coalesce(cost_paise, 0)), 0) from serial_units) as d,
        (select coalesce(sum(unit_cost), 0) || '/' || coalesce(sum(value), 0) from inv_movements) as e, (select count(*) from inv_movements) as f,
        (select coalesce(sum(total_paise), 0) from sales) as g`)).rows[0];
    const before = await snapshot();
    const { listInvItems, getInvOverview, getInvItem, getItemHistory, listInvDocuments } = await I();
    const { getDashboard } = await import("@/lib/dealer-data");
    as("Accountant");
    const items = await listInvItems();
    await getInvOverview();
    await getInvItem(items[0].id);
    await getItemHistory(items[0].id);
    await listInvDocuments({});
    await getDashboard({ from: "2000-01-01", to: "2100-01-01" });
    expect(await snapshot()).toEqual(before);
  });

  it("every save, change and delete refuses the Accountant", async () => {
    as("Accountant");
    // Reads that he may use (search a customer, look at a unit) and sign-in housekeeping.
    // (Choosing the firm on screen and looking up a scanned serial number change nothing.)
    const READS = new Set(["searchCustomersAction", "changedSinceAction", "earliestSlotForServiceAction", "visitSerialAction", "chooseFirmAction", "lookupScanAction"]);
    const SKIP_FILES = new Set(["auth.ts", "session.ts", "profile.ts", "live.ts", "floor.ts"]);
    const dir = path.resolve(__dirname, "../lib/actions");
    const notRefused: string[] = [];
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".ts") && !x.endsWith(".test.ts") && !SKIP_FILES.has(x))) {
      const mod = (await import(/* @vite-ignore */ path.join(dir, f))) as Record<string, unknown>;
      for (const [name, fn] of Object.entries(mod)) {
        if (typeof fn !== "function" || READS.has(name)) continue;
        let result: unknown;
        let thrown: unknown;
        try {
          result = await (fn as () => Promise<unknown>)();
        } catch (e) {
          thrown = e;
        }
        const msg = (result as { message?: string } | undefined)?.message;
        const refused = thrown ? isForbidden(thrown) : typeof msg === "string" && refusedMsg.test(msg);
        if (!refused) notRefused.push(`${f}: ${name}`);
      }
    }
    expect(notRefused).toEqual([]);
  }, 120_000);

  it("the role editor never shows the Accountant's cost permission, and saving his role keeps it", async () => {
    const { ensureDefaultRoles, saveRole } = await import("@/db/role-writer");
    const { DEALER_ROLES } = await import("@/lib/auth/permissions");
    const roles = await ensureDefaultRoles(db, DEALER_ROLES);
    const id = roles.Accountant;
    as("Admin");
    const { getRole } = await import("@/lib/users-data");
    const r = (await getRole(id))!;
    expect(r.permissions).not.toContain("money.accountant_costs");
    await saveRole(db, id, { name: r.name, description: r.description, scopeOwnDepartments: false, permissions: r.permissions });
    const kept = await db.select().from(s.rolePermissions).where(eq(s.rolePermissions.roleId, id));
    expect(kept.map((p) => p.permission)).toContain("money.accountant_costs");
    // No other dealer role (Owner and Admin included) has it.
    expect(DEALER_ROLES.filter((x) => (x.permissions as string[]).includes("money.accountant_costs")).map((x) => x.name)).toEqual(["Accountant"]);
    const { browserGrants } = await import("@/lib/auth/can");
    expect(Object.keys(browserGrants(dealerUser("Accountant", "all", VIRAJ_MODULES).grants))).not.toContain("money.accountant_costs");
  });

  it("adjusted numbers come only from the stock, unit and dashboard loaders: never bills, notes, receipts, GST, e-invoice, e-way bill, statements, interfirm or CA files", () => {
    const root = path.resolve(__dirname, "..");
    const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "node_modules" || e.name.startsWith(".") ? [] : e.isDirectory() ? files(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
    const users = [...files(path.join(root, "lib")), ...files(path.join(root, "app")), ...files(path.join(root, "db")), ...files(path.join(root, "components"))]
      .filter((f) => !f.endsWith("lib/cost-view.ts") && /\b(markUpCosts|markUpPaise|markUpRupees|unitCostSql)\b/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(root, f))
      .sort();
    expect(users).toEqual(["lib/dealer-data.ts", "lib/inventory-data.ts", "lib/units-data.ts"]);
    // And none of the document makers can reach the Accountant's costs.
    for (const f of ["lib/ca-registers.ts", "lib/statements-data.ts", "lib/receipts-data.ts", "lib/einvoice-data.ts", "lib/ewaybill-data.ts", ...fs.readdirSync(path.join(root, "lib/pdf")).map((x) => `lib/pdf/${x}`)]) {
      // Type-only imports carry no numbers.
      const src = fs.readFileSync(path.join(root, f), "utf8").replace(/^import type .*$/gm, "");
      expect(src, f).not.toMatch(/cost-view|inventory-data|units-data|dealer-data/);
    }
  });
});
