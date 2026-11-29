import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { startCount } from "@/db/count-writer";
import { createFirm, ensurePrimaryFirm, updateFirm } from "@/db/firm-writer";
import { verifyInventory } from "@/db/inv-verify";
import * as s from "@/db/schema";
import { completeCount, issueStock, receiveStock, reverseDocument } from "@/db/stock-writer";
import { readAccess } from "@/lib/auth/access";
import { can } from "@/lib/auth/can";
import { ensureDefaultRoles, setUserRoles } from "@/db/role-writer";
import { freshDemoData, testDb } from "./helpers";
import { invSetup, item } from "./inv-helpers";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
const opts = { today: "2026-11-20" };
afterAll(async () => {
  await pool.end();
});

const B2 = {
  code: "B2",
  shortName: "Branch 2",
  legalName: "Viraj Agro Products, Branch 2",
  gstin: "27AAKFV1234B1Z2",
  address: "Shop 4, Market Yard, Baramati 413 102",
  salesPrefix: "B2",
  purchasePrefix: "B2/PUR",
  deliveryPrefix: "B2/DN",
  expensePrefix: "B2/EXP",
};

const stockOf = async (firmId: string, itemId: string) => (await db.select().from(s.invStock).where(and(eq(s.invStock.firmId, firmId), eq(s.invStock.itemId, itemId))))[0];

describe.skipIf(skip)("firms (database)", () => {
  let x: Awaited<ReturnType<typeof invSetup>>;
  beforeEach(async () => {
    await freshDemoData(db);
    x = await invSetup(db);
  });
  afterEach(async () => {
    expect(await verifyInventory(db)).toEqual([]);
  });

  it("the primary firm always exists and holds single-firm stock", async () => {
    const p = await ensurePrimaryFirm(db);
    expect(p).toMatchObject({ id: s.DEFAULT_FIRM_ID, isPrimary: true });
    const r = await receiveStock(db, { supplierId: x.supplier.id, lines: [{ itemId: x.gloves.id, qty: "200", rate: "2" }] }, opts);
    const [doc] = await db.select().from(s.invDocuments).where(eq(s.invDocuments.id, r.id));
    expect(doc.firmId).toBe(s.DEFAULT_FIRM_ID);
    expect(r.docNo).toBe("DMC/IN/2026-27/0001"); // the Settings prefix, as before
  });

  it("each firm has its own stock, average cost and number series; the item holds the group total", async () => {
    const b2 = await createFirm(db, B2);
    expect(b2.stateCode).toBe("27"); // from the GSTIN
    await receiveStock(db, { supplierId: x.supplier.id, lines: [{ itemId: x.gloves.id, qty: "100", rate: "2" }] }, opts);
    const r = await receiveStock(db, { firmId: b2.id, supplierId: x.supplier.id, lines: [{ itemId: x.gloves.id, qty: "300", rate: "4" }] }, opts);
    expect(r.docNo).toBe("B2/PUR/2026-27/0001");
    expect(await stockOf(s.DEFAULT_FIRM_ID, x.gloves.id)).toMatchObject({ qtyOnHand: "100.000", avgCost: "2.0000" });
    expect(await stockOf(b2.id, x.gloves.id)).toMatchObject({ qtyOnHand: "300.000", avgCost: "4.0000" });
    // Group: 400 at (100x2 + 300x4) / 400 = 3.50
    expect(await item(db, x.gloves.id)).toMatchObject({ qtyOnHand: "400.000", avgCost: "3.5000" });

    // Using stock in one firm never touches the other; you can't use more than that firm has.
    await expect(issueStock(db, { firmId: s.DEFAULT_FIRM_ID, purposeId: x.purpose("Trial run"), lines: [{ itemId: x.gloves.id, qty: "150" }] }, opts)).rejects.toThrow(/Only 100 pcs/);
    const u = await issueStock(db, { firmId: b2.id, purposeId: x.purpose("Trial run"), lines: [{ itemId: x.gloves.id, qty: "50" }] }, opts);
    expect(u.docNo).toBe("B2/OUT/2026-27/0001");
    expect(u.valuePaise).toBe(200_00); // 50 x ₹4, B2's own average
    expect(await stockOf(s.DEFAULT_FIRM_ID, x.gloves.id)).toMatchObject({ qtyOnHand: "100.000" });
    expect(await stockOf(b2.id, x.gloves.id)).toMatchObject({ qtyOnHand: "250.000" });

    // A reversal goes back to the record's own firm.
    const rev = await reverseDocument(db, u.id, "Wrong quantity entered", opts);
    expect(rev.docNo).toBe("B2/OUT/2026-27/0002");
    expect(await stockOf(b2.id, x.gloves.id)).toMatchObject({ qtyOnHand: "300.000" });
  });

  it("a stock count counts one firm's shelf and adjusts only that firm", async () => {
    const b2 = await createFirm(db, B2);
    await receiveStock(db, { supplierId: x.supplier.id, lines: [{ itemId: x.gloves.id, qty: "100", rate: "2" }] }, opts);
    await receiveStock(db, { firmId: b2.id, supplierId: x.supplier.id, lines: [{ itemId: x.gloves.id, qty: "300", rate: "4" }] }, opts);
    const c = await startCount(db, { firmId: b2.id }, opts);
    expect(c.countNo).toBe("B2/CNT/2026-27/0001");
    const lines = await db.select().from(s.invCountLines).where(eq(s.invCountLines.countId, c.id));
    const gl = lines.find((l) => l.itemId === x.gloves.id)!;
    expect(gl.systemQty).toBe("300.000");
    await db.update(s.invCountLines).set({ countedQty: "290" }).where(eq(s.invCountLines.id, gl.id));
    const done = await completeCount(db, c.id, opts);
    expect(done.adjustment?.docNo).toBe("B2/ADJ/2026-27/0001");
    expect(await stockOf(b2.id, x.gloves.id)).toMatchObject({ qtyOnHand: "290.000" });
    expect(await stockOf(s.DEFAULT_FIRM_ID, x.gloves.id)).toMatchObject({ qtyOnHand: "100.000" });
  });

  it("firm details are checked on the server: GSTIN, unique code, at least one active firm", async () => {
    await expect(createFirm(db, { ...B2, gstin: "27AAKFV1234" })).rejects.toThrow(/too short/);
    const b2 = await createFirm(db, B2);
    await expect(createFirm(db, { ...B2, shortName: "Another" })).rejects.toThrow(/already used by Branch 2/);
    await updateFirm(db, b2.id, { ...B2, isActive: false });
    const p = await ensurePrimaryFirm(db);
    await expect(updateFirm(db, p.id, { code: p.code, shortName: p.shortName, legalName: p.legalName, gstin: p.gstin, address: p.address || "Pune office", salesPrefix: "HO", purchasePrefix: "HO/PUR", deliveryPrefix: "HO/DN", expensePrefix: "HO/EXP", isActive: false })).rejects.toThrow(/At least one firm must stay active/);
  });

  it("module switches: a module that is off takes its permissions away from everyone, on the server", async () => {
    const roles = await ensureDefaultRoles(db);
    const [tm] = await db.insert(s.teamMembers).values({ name: "Mod Tester" }).returning();
    const [au] = await db.insert(s.authUsers).values({ id: "mod-tester", name: "Mod Tester", email: "mod@example.com", emailVerified: true }).returning();
    const [u] = await db.insert(s.appUsers).values({ authUserId: au.id, teamMemberId: tm.id, fullName: "Mod Tester", email: "mod@example.com", canSignIn: true }).returning();
    await setUserRoles(db, u.id, [roles.Admin]);
    let a = await readAccess(db, au.id);
    expect(can(a, "quotes.edit")).toBe(true);
    await db.update(s.settings).set({ modulesOn: ["customers", "inventory", "sales"] }).where(eq(s.settings.id, 1));
    a = await readAccess(db, au.id);
    for (const p of ["quotes.view", "quotes.edit", "crm.view", "orders.view", "planning.view", "ratecard.view", "insights.crm"] as const) expect(can(a, p)).toBe(false);
    for (const p of ["customers.view", "inventory.view", "sales.create", "settings.edit", "users.manage"] as const) expect(can(a, p)).toBe(true);
  });
});
