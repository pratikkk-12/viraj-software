/**
 * Phase 5: incentives (rules, Sold by, hand-added, Pay now, with salary) and service visits, against the Viraj demo data.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/current-user";
import * as s from "@/db/schema";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, isForbidden, productByName, TEST_USER_ID } from "./viraj-helpers";
import { VIRAJ_MODULES } from "@/scripts/demo-data";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
let current: CurrentUser | null = null;
let firmCookie: string | undefined;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (n: string) => (n === "erpone_firm" && firmCookie ? { value: firmCookie } : undefined), set: () => {}, delete: () => {} }) }));

const TODAY = "2026-11-20";
afterAll(async () => {
  await pool.end();
});

describe.skipIf(skip)("incentives and service visits", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let oil: s.InvItem;
  let farmer: s.Customer;
  const emp = async (name: string) => (await db.select().from(s.employees).where(eq(s.employees.name, name)))[0];
  beforeAll(async () => {
    await freshVirajData(db);
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    oil = await productByName(db, "Gearbox oil 5 L");
    [farmer] = await db.select().from(s.customers).where(eq(s.customers.mobile, "9876500004"));
    current = null;
    firmCookie = undefined;
    // Nobody is linked to the test sign-in until a test says so.
    await db.update(s.employees).set({ userId: null }).where(eq(s.employees.userId, TEST_USER_ID));
  });

  async function oilSale(qty: number, soldBy: string | null, rupees = 1_000, date = TODAY) {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    return saveAndDeliverSale(db, { firmId: F.MB.id, customerId: farmer.id, invoiceDate: date, soldByEmployeeId: soldBy, lines: [{ itemId: oil.id, qty: String(qty), ratePaise: rupees * 100, gstPct: "0" }] }, { today: TODAY });
  }
  const incentivesOf = async (saleId: string) => db.select().from(s.incentives).where(eq(s.incentives.saleId, saleId));

  it("points per unit sold; a rule change never alters points already earned; only from the rule's date", async () => {
    const { saveIncentiveRule } = await import("@/db/incentive-writer");
    const rahul = await emp("Rahul More");
    await saveIncentiveRule(db, { itemId: oil.id, points: 12, isActive: true, fromDate: "2026-06-01" });
    const before = await oilSale(2, rahul.id, 1_000, "2026-05-31");
    expect(await incentivesOf(before.id)).toHaveLength(0);
    const a = await oilSale(3, rahul.id);
    expect(a.incentives).toBe(1);
    const [ia] = await incentivesOf(a.id);
    expect(ia).toMatchObject({ employeeId: rahul.id, kind: "SALE", points: 36, earnedOn: TODAY });
    expect(ia.reason).toMatch(/Gearbox oil 5 L × 3 on MB\/.*: 12 points per unit/);
    expect(ia.reason).not.toMatch(/₹/);

    await saveIncentiveRule(db, { itemId: oil.id, points: 20, isActive: true, fromDate: "2026-06-01" });
    const b = await oilSale(3, rahul.id);
    expect((await incentivesOf(b.id))[0].points).toBe(60);
    expect((await db.select().from(s.incentives).where(eq(s.incentives.id, ia.id)))[0].points).toBe(36);

    // Off: no points. No "Sold by": no points.
    await saveIncentiveRule(db, { itemId: oil.id, points: 20, isActive: false, fromDate: "2026-06-01" });
    expect(await incentivesOf((await oilSale(1, rahul.id)).id)).toHaveLength(0);
    await saveIncentiveRule(db, { itemId: oil.id, points: 10, isActive: true, fromDate: "2026-06-01" });
    const none = await oilSale(1, null);
    expect(await incentivesOf(none.id)).toHaveLength(0);
    expect((await db.select().from(s.sales).where(eq(s.sales.id, none.id)))[0].soldByEmployeeId).toBeNull();
    await expect(saveIncentiveRule(db, { itemId: oil.id, points: 2.5, isActive: true, fromDate: "2026-06-01" })).rejects.toThrow(/whole number/);
  });

  it("Sold by must work at the selling firm", async () => {
    await expect(oilSale(1, (await emp("Priya Shinde")).id)).rejects.toThrow(/doesn't work at this firm/);
  });

  it("hand-added points need a reason, and only the Owner can add them", async () => {
    const { addIncentive } = await import("@/db/incentive-writer");
    const priya = await emp("Priya Shinde");
    await expect(addIncentive(db, { employeeId: priya.id, points: 1000, date: TODAY, reason: " " }, { today: TODAY })).rejects.toThrow(/reason/);
    const { addIncentiveAction } = await import("@/lib/actions/incentives");
    for (const role of ["Accounts", "Admin", "Branch manager"]) {
      current = dealerUser(role, "all", VIRAJ_MODULES);
      expect(await addIncentiveAction({ employeeId: priya.id, points: 100, date: TODAY, reason: "Good month for sales" }, randomUUID()), role).toMatchObject({ ok: false, message: expect.stringMatching(/permission/) });
    }
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const r = await addIncentiveAction({ employeeId: priya.id, points: 1500, date: "2026-11-01", reason: "Closed the 10-rotavator deal with Patil Farms" }, randomUUID());
    expect(r.ok).toBe(true);
    const [row] = await db.select().from(s.incentives).where(eq(s.incentives.id, (r as { data: { id: string } }).data.id));
    expect(row).toMatchObject({ kind: "MANUAL", points: 1500, reason: "Closed the 10-rotavator deal with Patil Farms" });
  });

  async function newVisit(manName: string, firm: "B3" | "MB" = "B3") {
    const { createVisit } = await import("@/db/service-writer");
    const [unit] = await db
      .select({ serial: s.serialUnits.serialNo })
      .from(s.serialUnits)
      .innerJoin(s.sales, eq(s.sales.id, s.serialUnits.saleId))
      .where(and(eq(s.serialUnits.status, "SOLD"), eq(s.sales.firmId, F[firm].id)))
      .limit(1);
    return createVisit(db, { firmId: F[firm].id, serialNo: unit.serial, visitType: "WARRANTY_REPAIR", complaint: "Gearbox noise", employeeId: (await emp(manName)).id, plannedDate: TODAY }, { today: TODAY, by: { name: "Ganesh Jadhav" } });
  }

  it("a visit numbers in the firm's SV series; Mark done twice (even at once) gives one ₹250 incentive", async () => {
    const v = await newVisit("Vijay Kale");
    expect(v.visitNo).toMatch(/^B3\/SV\/2026-27\/\d{4}$/);
    const { recordVisitResult } = await import("@/db/service-writer");
    const seal = (await db.select().from(s.serviceWorkChoices).where(eq(s.serviceWorkChoices.labelEn, "Oil seal changed")))[0];
    const go = () => recordVisitResult(db, v.id, { outcome: "DONE", workChoiceIds: [seal.id] }, { today: TODAY, by: { name: "Vijay Kale" } });
    const results = await Promise.allSettled([go(), go()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(failed.reason.message)).toMatch(/already marked done by Vijay Kale/);
    const inc = await db.select().from(s.incentives).where(eq(s.incentives.serviceVisitId, v.id));
    expect(inc).toHaveLength(1);
    expect(inc[0]).toMatchObject({ kind: "SERVICE", points: 250, employeeId: (await emp("Vijay Kale")).id });
    // The unit's history shows the visit.
    const [visit] = await db.select().from(s.serviceVisits).where(eq(s.serviceVisits.id, v.id));
    const events = await db.select().from(s.unitEvents).where(and(eq(s.unitEvents.unitId, visit.unitId!), eq(s.unitEvents.kind, "SERVICE")));
    expect(events.map((e) => e.summary).join("\n")).toMatch(/Service visit done: Oil seal changed/);
  });

  it("only a service man of the visit's firm can be chosen", async () => {
    await expect(newVisit("Mahesh Kamble")).rejects.toThrow(/doesn't work at Branch 3|Please choose a service man of this firm/);
    await expect(newVisit("Sunil Pawar")).rejects.toThrow(/choose the service man/);
  });

  it("a service man can't open, list or mark done another service man's visits, nor see others' incentives", async () => {
    const vijayVisit = await newVisit("Vijay Kale");
    const maheshVisit = await newVisit("Mahesh Kamble", "MB");
    const vijay = await emp("Vijay Kale");
    await db.update(s.employees).set({ userId: TEST_USER_ID }).where(eq(s.employees.id, vijay.id));
    current = dealerUser("Service man", [F.B3.id], VIRAJ_MODULES);
    const { getVisit, listVisits } = await import("@/lib/service-data");
    expect(await getVisit(vijayVisit.id)).toMatchObject({ visitNo: vijayVisit.visitNo, canMarkDone: true });
    expect(await getVisit(maheshVisit.id)).toBeNull();
    const list = await listVisits();
    expect(list.own).toBe(true);
    expect([...list.open, ...list.done].every((v) => v.serviceMan === "Vijay Kale")).toBe(true);
    expect(JSON.stringify(list)).not.toMatch(/Paise|price|rate/i);
    const { recordVisitResultAction, createVisitAction } = await import("@/lib/actions/service");
    const [tile] = await db.select().from(s.serviceWorkChoices).limit(1);
    expect(await recordVisitResultAction(maheshVisit.id, { outcome: "DONE", workChoiceIds: [tile.id] }, randomUUID())).toMatchObject({ ok: false, message: "This visit could not be found." });
    expect(await createVisitAction({ visitType: "FREE_SERVICE", complaint: "x", employeeId: vijay.id, plannedDate: TODAY }, randomUUID())).toMatchObject({ ok: false, message: expect.stringMatching(/permission/) });
    const mine = await recordVisitResultAction(vijayVisit.id, { outcome: "DONE", workChoiceIds: [tile.id] }, randomUUID());
    expect(mine).toMatchObject({ ok: true, data: { points: 250 } });

    const { listPoints } = await import("@/lib/incentives-data");
    const inc = await listPoints({ employee: (await emp("Mahesh Kamble")).id });
    expect(inc.manage).toBe(false);
    expect(inc.all).toBe(false);
    expect(inc.picked?.id).toBe(vijay.id);
    expect(inc.employees).toEqual([]);
    expect(inc.rows.length).toBeGreaterThan(0);
    expect(inc.rows.every((r) => r.employeeId === vijay.id)).toBe(true);

    // Not linked to an employee: nothing at all.
    await db.update(s.employees).set({ userId: null }).where(eq(s.employees.id, vijay.id));
    expect(await listPoints()).toMatchObject({ linked: false, rows: [] });
    expect(await getVisit(vijayVisit.id)).toBeNull();
    // Salary and pay pages are not theirs.
    const { listEmployees } = await import("@/lib/payroll-data");
    await expect(listEmployees()).rejects.toSatisfy(isForbidden);
  });

  it("the demo has rules, Sold by on sales, about 40 visits and points paid out with salaries", async () => {
    expect((await db.select().from(s.incentiveRules)).length).toBeGreaterThanOrEqual(4);
    const visits = await db.select().from(s.serviceVisits);
    expect(visits.length).toBeGreaterThanOrEqual(40);
    expect(visits.some((v) => v.status === "OPEN")).toBe(true);
    const soldBy = await db.select({ id: s.sales.id }).from(s.sales).where(and(eq(s.sales.kind, "RETAIL")));
    const withSeller = (await db.select().from(s.sales)).filter((x) => x.soldByEmployeeId);
    expect(withSeller.length).toBeGreaterThan(soldBy.length / 2);
    const inc = await db.select().from(s.incentives);
    expect(inc.some((r) => r.kind === "SALE" && r.points === 500)).toBe(true);
    expect(inc.some((r) => r.kind === "SERVICE" && r.points === 250)).toBe(true);
    expect((await db.select().from(s.pointPayouts)).length).toBeGreaterThan(10);
  });
});
