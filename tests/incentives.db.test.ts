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

  it("fixed and % rules; a rule change never alters incentives already earned; only from the rule's date", async () => {
    const { saveIncentiveRule } = await import("@/db/incentive-writer");
    const rahul = await emp("Rahul More");
    await saveIncentiveRule(db, { itemId: oil.id, kind: "FIXED", amountPaise: 12_50, isActive: true, fromDate: "2026-06-01" });
    const before = await oilSale(2, rahul.id, 1_000, "2026-05-31");
    expect(await incentivesOf(before.id)).toHaveLength(0);
    const a = await oilSale(3, rahul.id);
    expect(a.incentives).toBe(1);
    const [ia] = await incentivesOf(a.id);
    expect(ia).toMatchObject({ employeeId: rahul.id, kind: "SALE", amountPaise: 37_50, status: "EARNED", earnedOn: TODAY });
    expect(ia.reason).toMatch(/Gearbox oil 5 L × 3 on MB\/.*: ₹12.50 per unit/);

    // Change to 1.5% of the price before GST: ₹1,234.56 × 3 = ₹3,703.68 → 1.5% = ₹55.5552 → ₹55.56.
    await saveIncentiveRule(db, { itemId: oil.id, kind: "PCT", pct: "1.5", isActive: true, fromDate: "2026-06-01" });
    const b = await oilSale(3, rahul.id, 1_234.56);
    expect((await incentivesOf(b.id))[0].amountPaise).toBe(55_56);
    expect((await db.select().from(s.incentives).where(eq(s.incentives.id, ia.id)))[0].amountPaise).toBe(37_50);

    // Off: no incentive. No "Sold by": no incentive.
    await saveIncentiveRule(db, { itemId: oil.id, kind: "PCT", pct: "1.5", isActive: false, fromDate: "2026-06-01" });
    expect(await incentivesOf((await oilSale(1, rahul.id)).id)).toHaveLength(0);
    await saveIncentiveRule(db, { itemId: oil.id, kind: "FIXED", amountPaise: 10_00, isActive: true, fromDate: "2026-06-01" });
    const none = await oilSale(1, null);
    expect(await incentivesOf(none.id)).toHaveLength(0);
    expect((await db.select().from(s.sales).where(eq(s.sales.id, none.id)))[0].soldByEmployeeId).toBeNull();
  });

  it("Sold by must work at the selling firm", async () => {
    await expect(oilSale(1, (await emp("Priya Shinde")).id)).rejects.toThrow(/doesn't work at this firm/);
  });

  it("a hand-added incentive needs a reason and incentives.manage", async () => {
    const { addIncentive } = await import("@/db/incentive-writer");
    const priya = await emp("Priya Shinde");
    await expect(addIncentive(db, { employeeId: priya.id, amountPaise: 1_000_00, date: TODAY, reason: " " }, { today: TODAY })).rejects.toThrow(/reason/);
    const { addIncentiveAction } = await import("@/lib/actions/incentives");
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    expect(await addIncentiveAction({ employeeId: priya.id, amountPaise: 100_00, date: TODAY, reason: "Good month for sales" }, randomUUID())).toMatchObject({ ok: false, message: expect.stringMatching(/permission/) });
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const r = await addIncentiveAction({ employeeId: priya.id, amountPaise: 1_500_00, date: "2026-11-01", reason: "Closed the 10-rotavator deal with Patil Farms" }, randomUUID());
    expect(r.ok).toBe(true);
    const [row] = await db.select().from(s.incentives).where(eq(s.incentives.id, (r as { data: { id: string } }).data.id));
    expect(row).toMatchObject({ kind: "MANUAL", amountPaise: 1_500_00, status: "EARNED", reason: "Closed the 10-rotavator deal with Patil Farms" });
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
    expect(inc[0]).toMatchObject({ kind: "SERVICE", amountPaise: 250_00, employeeId: (await emp("Vijay Kale")).id });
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

    const { listIncentives } = await import("@/lib/incentives-data");
    const inc = await listIncentives({ employee: (await emp("Mahesh Kamble")).id });
    expect(inc.manage).toBe(false);
    expect(inc.rows.length).toBeGreaterThan(0);
    expect(inc.rows.every((r) => r.employeeId === vijay.id)).toBe(true);

    // Not linked to an employee: nothing at all.
    await db.update(s.employees).set({ userId: null }).where(eq(s.employees.id, vijay.id));
    expect(await listIncentives()).toMatchObject({ linked: false, rows: [] });
    expect(await getVisit(vijayVisit.id)).toBeNull();
    // Salary and pay pages are not theirs.
    const { listEmployees } = await import("@/lib/payroll-data");
    await expect(listEmployees()).rejects.toSatisfy(isForbidden);
  });

  it("paid incentives are locked; a salary that includes incentives marks them paid in the same transaction", async () => {
    const { addIncentive, payIncentivesNow } = await import("@/db/incentive-writer");
    const { paySalary } = await import("@/db/payroll-writer");
    const amol = await emp("Amol Chavan");
    const a = await addIncentive(db, { employeeId: amol.id, amountPaise: 700_00, date: "2026-02-10", reason: "Sample: extra Sunday visits" }, { today: TODAY });
    const b = await addIncentive(db, { employeeId: amol.id, amountPaise: 300_00, date: "2026-02-12", reason: "Sample: helped at the mela stall" }, { today: TODAY });
    // A salary whose payment rows don't add up fails as a whole: the incentives stay Earned.
    await expect(paySalary(db, { employeeId: amol.id, month: "2025-02", date: "2025-03-05", salaryPaise: 15_000_00, incentiveIds: [a.id, b.id], payments: [{ mode: "CASH", amountPaise: 15_000_00 }] }, { today: TODAY })).rejects.toThrow(/add up to/);
    expect((await db.select().from(s.incentives).where(eq(s.incentives.id, a.id)))[0].status).toBe("EARNED");
    const sal = await paySalary(db, { employeeId: amol.id, month: "2025-02", date: "2025-03-05", salaryPaise: 15_000_00, incentiveIds: [a.id, b.id], payments: [{ mode: "CASH", amountPaise: 16_000_00 }] }, { today: TODAY });
    expect(sal.netPaidPaise).toBe(16_000_00);
    const rows = await db.select().from(s.incentives).where(eq(s.incentives.paidExpenseId, sal.id));
    expect(rows.map((r) => r.status)).toEqual(["PAID", "PAID"]);
    expect((await db.select().from(s.expenses).where(eq(s.expenses.id, sal.id)))[0]).toMatchObject({ incentivesPaise: 1_000_00, amountPaise: 16_000_00 });
    // Paid: can't be paid again, with a salary or Pay now.
    await expect(paySalary(db, { employeeId: amol.id, month: "2025-03", date: "2025-04-05", salaryPaise: 15_000_00, incentiveIds: [a.id], payments: [{ mode: "CASH", amountPaise: 15_700_00 }] }, { today: TODAY })).rejects.toThrow(/already paid/);
    await expect(payIncentivesNow(db, { employeeId: amol.id, incentiveIds: [b.id], date: TODAY, payments: [{ mode: "CASH", amountPaise: 300_00 }] }, { today: TODAY })).rejects.toThrow(/already paid/);
    // Someone else's incentive can't be paid to this employee.
    const other = await addIncentive(db, { employeeId: (await emp("Vijay Kale")).id, amountPaise: 100_00, date: TODAY, reason: "Sample: not Amol's" }, { today: TODAY });
    await expect(payIncentivesNow(db, { employeeId: amol.id, incentiveIds: [other.id], date: TODAY, payments: [{ mode: "CASH", amountPaise: 100_00 }] }, { today: TODAY })).rejects.toThrow(/could not be found for this employee/);
  });

  it("Pay now pays once per request key and hides from people without payroll.view", async () => {
    const { addIncentive } = await import("@/db/incentive-writer");
    const { payIncentivesNowAction } = await import("@/lib/actions/incentives");
    const mall = await emp("Mallikarjun Hiremath");
    const i = await addIncentive(db, { employeeId: mall.id, amountPaise: 450_00, date: TODAY, reason: "Sample: Belagavi demo day" }, { today: TODAY });
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const key = randomUUID();
    const today = (await import("@/lib/tickets")).todayInIndia();
    const go = () => payIncentivesNowAction({ employeeId: mall.id, incentiveIds: [i.id], date: today, payments: [{ mode: "CASH", amountPaise: 450_00 }] }, key);
    const [x, y] = await Promise.all([go(), go()]);
    expect(x.ok && y.ok).toBe(true);
    expect((x as { data: { id: string } }).data.id).toBe((y as { data: { id: string } }).data.id);
    expect(await db.select().from(s.expenses).where(and(eq(s.expenses.employeeId, mall.id), eq(s.expenses.category, "Incentive")))).toHaveLength(1);
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    const { listExpenses } = await import("@/lib/dealer-data");
    expect((await listExpenses()).rows.some((r) => r.category === "Incentive")).toBe(false);
  });

  it("the demo has rules, Sold by on sales, about 40 visits and incentives paid with salaries", async () => {
    expect((await db.select().from(s.incentiveRules)).length).toBeGreaterThanOrEqual(4);
    const visits = await db.select().from(s.serviceVisits);
    expect(visits.length).toBeGreaterThanOrEqual(40);
    expect(visits.some((v) => v.status === "OPEN")).toBe(true);
    const soldBy = await db.select({ id: s.sales.id }).from(s.sales).where(and(eq(s.sales.kind, "RETAIL")));
    const withSeller = (await db.select().from(s.sales)).filter((x) => x.soldByEmployeeId);
    expect(withSeller.length).toBeGreaterThan(soldBy.length / 2);
    const inc = await db.select().from(s.incentives);
    expect(inc.some((r) => r.kind === "SALE" && r.status === "PAID")).toBe(true);
    expect(inc.some((r) => r.kind === "SERVICE" && r.amountPaise === 250_00)).toBe(true);
  });
});
