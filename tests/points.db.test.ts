/**
 * Incentives as points: points per visit type, Owner-only settings and payouts, the balance, paying
 * out with a salary, privacy (a service man sees only his own), and turning old rupee incentives into points.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import type { CurrentUser } from "@/lib/auth/current-user";
import { VIRAJ_MODULES } from "@/scripts/demo-data";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, isForbidden, TEST_USER_ID } from "./viraj-helpers";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
let current: CurrentUser | null = null;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));

const TODAY = "2026-11-20";
afterAll(async () => {
  await pool.end();
});

describe.skipIf(skip)("incentives as points", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  const emp = async (name: string) => (await db.select().from(s.employees).where(eq(s.employees.name, name)))[0];
  const balance = async (name: string) => (await import("@/db/incentive-writer")).pointBalance(db, (await emp(name)).id);
  beforeAll(async () => {
    await freshVirajData(db);
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    current = null;
    await db.update(s.employees).set({ userId: null }).where(eq(s.employees.userId, TEST_USER_ID));
  });

  async function doneVisit(type: string) {
    const { createVisit, recordVisitResult } = await import("@/db/service-writer");
    const [unit] = await db
      .select({ serial: s.serialUnits.serialNo })
      .from(s.serialUnits)
      .innerJoin(s.sales, eq(s.sales.id, s.serialUnits.saleId))
      .where(and(eq(s.serialUnits.status, "SOLD"), eq(s.sales.firmId, F.B3.id)))
      .limit(1);
    const v = await createVisit(db, { firmId: F.B3.id, serialNo: unit.serial, visitType: type, complaint: "Check-up", employeeId: (await emp("Vijay Kale")).id, plannedDate: TODAY }, { today: TODAY });
    const [tile] = await db.select().from(s.serviceWorkChoices).limit(1);
    const r = await recordVisitResult(db, v.id, { outcome: "DONE", workChoiceIds: [tile.id] }, { today: TODAY });
    return { id: v.id, points: r.points };
  }

  it("points per visit type; changing them never changes points already earned", async () => {
    const before = await doneVisit("FREE_SERVICE");
    expect(before.points).toBe(250);
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const { saveVisitPointsAction } = await import("@/lib/actions/incentives");
    expect(await saveVisitPointsAction({ WARRANTY_REPAIR: 250, FREE_SERVICE: 150, PAID_SERVICE: 300, INSTALLATION: 250 })).toMatchObject({ ok: true });
    expect((await doneVisit("FREE_SERVICE")).points).toBe(150);
    expect((await doneVisit("PAID_SERVICE")).points).toBe(300);
    const [old] = await db.select().from(s.incentives).where(eq(s.incentives.serviceVisitId, before.id));
    expect(old.points).toBe(250);
    expect(await saveVisitPointsAction({ WARRANTY_REPAIR: 250, FREE_SERVICE: 1.5, PAID_SERVICE: 300, INSTALLATION: 250 })).toMatchObject({ ok: false });
    await saveVisitPointsAction({ WARRANTY_REPAIR: 250, FREE_SERVICE: 250, PAID_SERVICE: 250, INSTALLATION: 250 });
  });

  it("only the Owner can change point settings or pay out: everyone else is refused on the server, Accounts too", async () => {
    const a = await import("@/lib/actions/incentives");
    const { paySalaryAction } = await import("@/lib/actions/payroll");
    const rahul = await emp("Rahul More");
    const [item] = await db.select().from(s.invItems).limit(1);
    for (const role of ["Accounts", "Admin", "Branch manager", "Salesperson", "Service man"]) {
      current = dealerUser(role, "all", VIRAJ_MODULES);
      const refused = { ok: false, message: expect.stringMatching(/permission/) };
      expect(await a.saveVisitPointsAction({ WARRANTY_REPAIR: 1, FREE_SERVICE: 1, PAID_SERVICE: 1, INSTALLATION: 1 }), role).toMatchObject(refused);
      expect(await a.savePointValueAction(200), role).toMatchObject(refused);
      expect(await a.saveIncentiveRuleAction({ itemId: item.id, points: 1, isActive: true, fromDate: TODAY }), role).toMatchObject(refused);
      expect(await a.payOutPointsAction({ employeeId: rahul.id, points: 1, amountPaise: 100, date: TODAY, payments: [{ mode: "CASH", amountPaise: 100 }] }, randomUUID()), role).toMatchObject(refused);
      // Admin may pay salaries, but not pay out points with one.
      expect(await paySalaryAction({ employeeId: rahul.id, month: "2024-01", date: TODAY, salaryPaise: 0, points: 1, pointsPaise: 100, payments: [{ mode: "CASH", amountPaise: 100 }] }, randomUUID()), role).toMatchObject(refused);
    }
  });

  it("pay out: never more than the balance; a double click pays once; the balance adds up", async () => {
    const { addIncentive } = await import("@/db/incentive-writer");
    const mall = await emp("Mallikarjun Hiremath");
    const start = await balance("Mallikarjun Hiremath");
    await addIncentive(db, { employeeId: mall.id, points: 1500, date: TODAY, reason: "Sample: Belagavi demo day" }, { today: TODAY });
    expect(await balance("Mallikarjun Hiremath")).toBe(start + 1500);
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const { payOutPointsAction } = await import("@/lib/actions/incentives");
    const today = (await import("@/lib/tickets")).todayInIndia();
    const pay = (points: number, rupees: number, key = randomUUID()) => payOutPointsAction({ employeeId: mall.id, points, amountPaise: rupees * 100, date: today, payments: [{ mode: "CASH", amountPaise: rupees * 100 }] }, key);
    expect(await pay(start + 1501, 10)).toMatchObject({ ok: false, message: expect.stringMatching(/has only .* points to pay out/) });
    const key = randomUUID();
    const [x, y] = await Promise.all([pay(1000, 1000, key), pay(1000, 1000, key)]);
    expect(x.ok && y.ok).toBe(true);
    expect((x as { data: { id: string } }).data.id).toBe((y as { data: { id: string } }).data.id);
    expect(await balance("Mallikarjun Hiremath")).toBe(start + 500);
    // The rupees can differ from the suggestion; stored in paise.
    expect(await pay(500, 450)).toMatchObject({ ok: true, data: { balance: start } });
    const outs = await db.select().from(s.pointPayouts).where(eq(s.pointPayouts.employeeId, mall.id));
    expect(outs.filter((o) => o.paidOn === today).map((o) => [o.points, o.amountPaise])).toEqual(expect.arrayContaining([[1000, 1_000_00], [500, 450_00]]));
    expect(await db.select().from(s.expenses).where(and(eq(s.expenses.employeeId, mall.id), eq(s.expenses.category, "Points payout")))).toHaveLength(2);
    // Accounts never sees the payout among expenses.
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    const { listExpenses } = await import("@/lib/dealer-data");
    expect((await listExpenses()).rows.some((r) => r.category === "Points payout")).toBe(false);
  });

  it("paying out with a salary records the payout in the same transaction (a failed salary pays nothing)", async () => {
    const { addIncentive } = await import("@/db/incentive-writer");
    const { paySalary } = await import("@/db/payroll-writer");
    const amol = await emp("Amol Chavan");
    await addIncentive(db, { employeeId: amol.id, points: 1000, date: "2025-02-10", reason: "Sample: extra Sunday visits" }, { today: TODAY });
    const start = await balance("Amol Chavan");
    // Payment rows don't add up: nothing is saved, the points stay.
    await expect(paySalary(db, { employeeId: amol.id, month: "2025-02", date: "2025-03-05", salaryPaise: 15_000_00, points: 1000, pointsPaise: 1_000_00, payments: [{ mode: "CASH", amountPaise: 15_000_00 }] }, { today: TODAY })).rejects.toThrow(/add up to/);
    expect(await balance("Amol Chavan")).toBe(start);
    await expect(paySalary(db, { employeeId: amol.id, month: "2025-02", date: "2025-03-05", salaryPaise: 15_000_00, points: start + 1, pointsPaise: 1_000_00, payments: [{ mode: "CASH", amountPaise: 16_000_00 }] }, { today: TODAY })).rejects.toThrow(/has only/);
    const sal = await paySalary(db, { employeeId: amol.id, month: "2025-02", date: "2025-03-05", salaryPaise: 15_000_00, points: 1000, pointsPaise: 1_000_00, payments: [{ mode: "CASH", amountPaise: 16_000_00 }] }, { today: TODAY });
    expect(sal.netPaidPaise).toBe(16_000_00);
    expect(await db.select().from(s.pointPayouts).where(eq(s.pointPayouts.expenseId, sal.id))).toMatchObject([{ points: 1000, amountPaise: 1_000_00 }]);
    expect(await balance("Amol Chavan")).toBe(start - 1000);
  });

  it("a service man sees only his own points: by page, by address, and not the Excel", async () => {
    const vijay = await emp("Vijay Kale");
    const mahesh = await emp("Mahesh Kamble");
    await db.update(s.employees).set({ userId: TEST_USER_ID }).where(eq(s.employees.id, vijay.id));
    current = dealerUser("Service man", [F.B3.id], VIRAJ_MODULES);
    const { listPoints, incentivesHomeTile, payOutData } = await import("@/lib/incentives-data");
    const mine = await listPoints({ employee: mahesh.id });
    expect(mine.picked?.id).toBe(vijay.id);
    expect(mine.employees).toEqual([]);
    expect(mine.rows.every((r) => r.employeeId === vijay.id)).toBe(true);
    expect(JSON.stringify(mine)).not.toMatch(/Mahesh|₹|Paise/);
    expect(await incentivesHomeTile()).toMatchObject({ own: true });
    await expect(payOutData(mahesh.id)).rejects.toSatisfy(isForbidden);
    const { GET } = await import("@/app/api/employees/[id]/export/route");
    expect((await GET(new Request("http://localhost/x"), { params: Promise.resolve({ id: mahesh.id }) })).status).toBe(403);
    expect((await GET(new Request("http://localhost/x"), { params: Promise.resolve({ id: vijay.id }) })).status).toBe(403);
    // Accounts manages employees but sees only their own points (same privacy as pay).
    await db.update(s.employees).set({ userId: null }).where(eq(s.employees.id, vijay.id));
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    expect(await listPoints()).toMatchObject({ all: false, linked: false });
    // The Owner sees everyone, with balances.
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const all = await listPoints();
    expect(all.all).toBe(true);
    expect(all.employees.length).toBeGreaterThan(0);
    for (const e of all.employees) expect(e.balance).toBe(e.earned - e.paid);
  });

  it("old rupee incentives become points at ₹1 = 1 point, with what was paid as payouts (once)", async () => {
    const { convertIncentivesToPoints, pointBalance } = await import("@/db/incentive-writer");
    const priya = await emp("Priya Shinde");
    const startBal = await pointBalance(db, priya.id);
    const [exp] = await db.insert(s.expenses).values({ firmId: priya.firmId, expenseNo: "B2/EXP/TEST/1", expenseDate: "2025-01-05", category: "Incentive", amountPaise: 700_00, status: "APPROVED", employeeId: priya.id }).returning();
    await db.insert(s.incentives).values([
      { firmId: priya.firmId, employeeId: priya.id, kind: "MANUAL", amountPaise: 700_00, earnedOn: "2025-01-01", reason: "Old paid", status: "PAID", paidOn: "2025-01-05", paidExpenseId: exp.id },
      { firmId: priya.firmId, employeeId: priya.id, kind: "MANUAL", amountPaise: 250_49, earnedOn: "2025-01-02", reason: "Old earned" },
    ]);
    const r1 = await convertIncentivesToPoints(db);
    expect(r1).toMatchObject({ incentives: 2, payouts: 1 });
    expect(await pointBalance(db, priya.id)).toBe(startBal + 250);
    expect(await db.select().from(s.pointPayouts).where(eq(s.pointPayouts.expenseId, exp.id))).toMatchObject([{ points: 700, amountPaise: 700_00 }]);
    expect(await convertIncentivesToPoints(db)).toMatchObject({ incentives: 0, payouts: 0, rules: 0 });
  });
});
